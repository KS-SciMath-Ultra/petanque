// Petanque Lens: finding the jack and the boules in photos of real ground (grass, soil, gravel, sand)
// The jack is a small ball of strong colour. A boule is a round metal ball: it is grey, reflects the sky, so it is
// brighter and bluer than soil and dry grass, and its inside is smooth compared with grass. Each pixel gets a value
// F = brightness - 2 x yellowness, which is high on metal and low on soil, grass, straw and the jack. A boule is then
// a round patch of high F with a clear step down at its edge in (almost) every direction.
const PQD = (() => {
  // ---------- per-pixel values ----------
  function box(A, w, h) {
    const T = new Float32Array(w * h), B = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1); let s = 0; for (let k = x0; k <= x1; k++) s += A[y * w + k]; T[y * w + x] = s / (x1 - x0 + 1); }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const y0 = Math.max(0, y - 1), y1 = Math.min(h - 1, y + 1); let s = 0; for (let k = y0; k <= y1; k++) s += T[k * w + x]; B[y * w + x] = s / (y1 - y0 + 1); }
    return B;
  }
  function prep(img) {
    const { w, h, data } = img, n = w * h;
    const L = new Float32Array(n), F0 = new Float32Array(n), C = new Float32Array(n), V = new Float32Array(n), H = new Float32Array(n), G = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const r = data[4 * i], g = data[4 * i + 1], b = data[4 * i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
      const Lv = 0.299 * r + 0.587 * g + 0.114 * b, Y = Math.max(-40, Math.min(80, (r + g) / 2 - b));
      L[i] = Lv; F0[i] = Lv - 2 * Y; C[i] = c; V[i] = mx;
      let hh = 0;
      if (c > 0) { hh = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4; hh *= 60; }
      H[i] = hh; G[i] = g > r + 6 && g > b + 6 && c > 22 ? 1 : 0;   // green (grass)
    }
    const F = box(box(F0, w, h), w, h);
    const smp = []; for (let i = 0; i < n; i += 7) smp.push(L[i]); smp.sort((a, b) => a - b);
    return { w, h, L, F, C, V, H, G, L95: smp[Math.floor(smp.length * 0.95)] };
  }
  // fine detail (texture): brightness minus its blur, squared, blurred again, on a log scale; and the brightness
  // gradient. The blur widths follow the expected size R of a boule in the picture.
  function texture(D, R) {
    const key = Math.round(R * 4);
    if (D.T && D.tKey === key) return D;
    const { w, h, L } = D, n = w * h, s1 = Math.max(0.8, R / 40), s2 = Math.max(1.5, R / 20), Ls = gauss(L, w, h, s1), E = new Float32Array(n);
    for (let i = 0; i < n; i++) { const d = L[i] - Ls[i]; E[i] = d * d; }
    const E2 = gauss(E, w, h, s2), T = new Float32Array(n);
    for (let i = 0; i < n; i++) T[i] = Math.log(Math.sqrt(E2[i]) + 0.5);
    const gx = new Float32Array(n), gy = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, a = Ls[i - w - 1], b = Ls[i - w], c = Ls[i - w + 1], d = Ls[i - 1], e = Ls[i + 1], f = Ls[i + w - 1], g = Ls[i + w], k = Ls[i + w + 1];
      gx[i] = (c + 2 * e + k - a - 2 * d - f) / 8; gy[i] = (f + 2 * g + k - a - 2 * b - c) / 8;
    }
    // a sharper brightness gradient for placing the edge precisely
    const s3 = Math.max(0.7, R / 70), L3 = gauss(L, w, h, s3), hx = new Float32Array(n), hy = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; hx[i] = (L3[i + 1] - L3[i - 1]) / 2; hy[i] = (L3[i + w] - L3[i - w]) / 2; }
    return Object.assign(D, { T, E: E2, gx, gy, hx, hy, s1, s2, s3, tKey: key });
  }
  function gauss(A, w, h, s) {
    const rad = Math.max(1, Math.ceil(3 * s)), K = new Float32Array(2 * rad + 1); let ks = 0;
    for (let i = -rad; i <= rad; i++) { K[i + rad] = Math.exp(-i * i / (2 * s * s)); ks += K[i + rad]; }
    for (let i = 0; i < K.length; i++) K[i] /= ks;
    const T = new Float32Array(w * h), B = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) { let v = 0; for (let k = -rad; k <= rad; k++) { const xx = x + k < 0 ? -(x + k) : x + k >= w ? 2 * w - 2 - (x + k) : x + k; v += K[k + rad] * A[o + xx]; } T[o + x] = v; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -rad; k <= rad; k++) { const yy = y + k < 0 ? -(y + k) : y + k >= h ? 2 * h - 2 - (y + k) : y + k; v += K[k + rad] * T[yy * w + x]; } B[y * w + x] = v; }
    return B;
  }
  const at = (A, D, x, y) => {   // bilinear sample
    if (!(x >= 0 && y >= 0 && x < D.w - 1 && y < D.h - 1)) return NaN;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * D.w + x0;
    return A[i] * (1 - fx) * (1 - fy) + A[i + 1] * fx * (1 - fy) + A[i + D.w] * (1 - fx) * fy + A[i + D.w + 1] * fx * fy;
  };
  // least-squares circle x² + y² + Dx + Ey + F = 0, repeated with the points far from it left out
  function circleFit(pts) {
    let P = pts.slice(), c = null;
    for (let it = 0; it < 4 && P.length >= 6; it++) {
      let mx = 0, my = 0; for (const p of P) { mx += p.x; my += p.y; } mx /= P.length; my /= P.length;
      let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
      for (const p of P) { const u = p.x - mx, v = p.y - my; suu += u * u; suv += u * v; svv += v * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
      const det = suu * svv - suv * suv; if (Math.abs(det) < 1e-9) return c;
      const b1 = (suuu + suvv) / 2, b2 = (svvv + svuu) / 2, uc = (b1 * svv - b2 * suv) / det, vc = (suu * b2 - suv * b1) / det;
      c = { cx: mx + uc, cy: my + vc, r: Math.sqrt(uc * uc + vc * vc + (suu + svv) / P.length) };
      const res = P.map(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r));
      const s = Math.max(0.4, res.slice().sort((a, b) => a - b)[res.length >> 1] * 1.4826);
      const keep = P.filter((p, i) => res[i] < 2.5 * s); if (keep.length === P.length) break; P = keep;
    }
    if (c) c.used = P;
    return c;
  }

  // ---------- jack: a small, strongly coloured, round blob ----------
  function blobs(D, test, x0w, y0w, x1w, y1w) {
    const { w } = D, lab = new Map(), out = [], st = [];
    x0w = Math.max(0, x0w | 0); y0w = Math.max(0, y0w | 0); x1w = Math.min(D.w - 1, x1w | 0); y1w = Math.min(D.h - 1, y1w | 0);
    const ok = (x, y) => x >= x0w && x <= x1w && y >= y0w && y <= y1w;
    for (let y = y0w; y <= y1w; y++) for (let x = x0w; x <= x1w; x++) {
      const i = y * w + x; if (lab.has(i) || !test(i)) continue;
      let area = 0, sx = 0, sy = 0, bx0 = 1e9, bx1 = -1, by0 = 1e9, by1 = -1, sc = 0, warm = 0;
      st.push(i); lab.set(i, 1);
      while (st.length) {
        const j = st.pop(), px = j % w, py = (j / w) | 0;
        area++; sx += px; sy += py; sc += D.C[j]; if (D.H[j] < 75 || D.H[j] > 300) warm++;
        if (px < bx0) bx0 = px; if (px > bx1) bx1 = px; if (py < by0) by0 = py; if (py > by1) by1 = py;
        for (const [qx, qy] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]]) { const q = qy * w + qx; if (ok(qx, qy) && !lab.has(q) && test(q)) { lab.set(q, 1); st.push(q); } }
      }
      out.push({ area, cx: sx / area + 0.5, cy: sy / area + 0.5, bw: bx1 - bx0 + 1, bh: by1 - by0 + 1, meanC: sc / area, warm: warm / area });
    }
    return out;
  }
  // outline of a coloured ball: from its middle, where the colour falls to half along each of 48 directions
  function colourOutline(D, cx, cy, rGuess) {
    // along each of 64 directions: where the colour first falls clearly, then the exact place half-way between the
    // colour just inside the edge and the colour of the ground just outside it (the middle of a blurred step is the edge)
    const pts = [], dt = Math.max(0.2, rGuess / 60);
    for (let k = 0; k < 64; k++) {
      const a = 2 * Math.PI * k / 64, dx = Math.cos(a), dy = Math.sin(a), p = [];
      for (let t = 0.25 * rGuess; t < 2.2 * rGuess; t += dt) { const v = at(D.C, D, cx + dx * t, cy + dy * t); if (isNaN(v)) break; p.push(v); }
      let mx = 0, jd = -1;
      for (let j = 0; j < p.length; j++) { if (p[j] > mx) mx = p[j]; else if (p[j] < 0.5 * mx && j * dt > 0.3 * rGuess) { jd = j; break; } }
      if (jd < 0 || mx < 40) continue;
      const w = Math.max(2, Math.round(0.25 * rGuess / dt)), o0 = jd + Math.round(Math.max(2, 0.12 * rGuess) / dt), o1 = Math.min(p.length, jd + Math.round(0.6 * rGuess / dt));
      let cin = 0; for (let j = Math.max(0, jd - w); j < jd; j++) cin = Math.max(cin, p[j]);
      const out = p.slice(o0, o1).sort((x, y) => x - y); if (out.length < 3) continue;
      const lev = (cin + out[out.length >> 1]) / 2;
      let j = jd; while (j > 0 && p[j - 1] < lev) j--;
      if (j <= 0 || p[j - 1] < lev || p[j] >= lev) continue;
      const t = 0.25 * rGuess + (j - 1 + (p[j - 1] - lev) / (p[j - 1] - p[j])) * dt;
      pts.push({ x: cx + dx * t, y: cy + dy * t });
    }
    if (pts.length < 24) return null;
    const c = circleFit(pts); if (!c) return null;
    c.pts = c.used.map(p => ({ x: p.x, y: p.y }));
    return c.pts.length >= 20 ? c : null;
  }
  function jackScore(b, D, cx0, cy0, sg) {
    const mn = Math.min(D.w, D.h), re = Math.sqrt(b.area / Math.PI), asp = b.bw / b.bh, fill = b.area / (b.bw * b.bh);
    if (b.area < 8 || re < 0.004 * mn || re > 0.08 * mn || asp < 0.6 || asp > 1.65) return 0;
    const round = Math.exp(-Math.pow((fill - 0.785) / 0.12, 2)), d = Math.hypot(b.cx - cx0, b.cy - cy0);
    return (b.meanC / 255) * (0.45 + 0.55 * b.warm) * round * Math.exp(-0.5 * (d / sg) * (d / sg)) * Math.min(1, b.area / 30);
  }
  function findJack(D, opt) {
    const aim = opt && opt.aim, diag = Math.hypot(D.w, D.h);
    let best = null, bs = 0;
    for (const thr of [110, 80]) {
      for (const b of blobs(D, i => D.C[i] > thr && D.V[i] > 100, 0, 0, D.w, D.h)) { const s = jackScore(b, D, D.w / 2, D.h / 2, (aim ? 0.2 : 0.5) * diag); if (s > bs) { bs = s; best = b; } }
      if (best && bs > 0.04) break;
    }
    if (!best || bs < 0.04) return null;
    const c = colourOutline(D, best.cx, best.cy, Math.sqrt(best.area / Math.PI));
    return c ? { cx: c.cx, cy: c.cy, r: c.r, pts: c.pts, auto: true } : null;
  }
  // the jack the user tapped (or aimed at): the coloured blob at or next to that point
  function jackAt(D, x, y) {
    const win = 0.08 * Math.min(D.w, D.h);
    let best = null, bs = 0;
    for (const b of blobs(D, i => D.C[i] > 70 && D.V[i] > 90, x - win, y - win, x + win, y + win)) {
      const re = Math.sqrt(b.area / Math.PI); if (Math.hypot(b.cx - x, b.cy - y) > re * 2 + 4) continue;
      const s = jackScore(b, D, x, y, re * 3 + 6); if (s > bs) { bs = s; best = b; }
    }
    if (!best || bs < 0.02) return null;
    const c = colourOutline(D, best.cx, best.cy, Math.sqrt(best.area / Math.PI));
    return c && Math.hypot(c.cx - x, c.cy - y) < c.r * 2.5 + 4 ? { cx: c.cx, cy: c.cy, r: c.r, pts: c.pts } : null;
  }

  // ---------- boules ----------
  // A boule is smooth metal lying on ground that is full of fine detail (grass blades, grains of soil, gravel). The
  // fine detail of each pixel (texture T, on a log scale) is low over a boule and high over the ground, and the outline
  // of the boule is where T rises, then exactly where the brightness changes most within a few pixels of that.
  const DISC = [], RING = [];
  for (let k = 0; k < 64; k++) { const a = 2.39996 * k, s = 0.78 * Math.sqrt((k + 0.5) / 64); DISC.push([Math.cos(a) * s, Math.sin(a) * s]); }
  for (let k = 0; k < 48; k++) { const a = 2 * Math.PI * k / 24 + (k >= 24 ? Math.PI / 24 : 0), s = k < 24 ? 1.22 : 1.48; RING.push([Math.cos(a) * s, Math.sin(a) * s]); }
  // how much smoother a disc of radius r at (x, y) is than the ring around it
  function discScore(D, x, y, r) {
    const { w, h, T } = D; let si = 0, s2i = 0, ni = 0, so = 0, s2o = 0, no = 0;
    for (const [u, v] of DISC) { const X = Math.round(x + u * r), Y = Math.round(y + v * r); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const f = T[Y * w + X]; si += f; s2i += f * f; ni++; }
    for (const [u, v] of RING) { const X = Math.round(x + u * r), Y = Math.round(y + v * r); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const f = T[Y * w + X]; so += f; s2o += f * f; no++; }
    if (ni < 48 || no < 30) return -1e9;
    const mi = si / ni, mo = so / no, vi = Math.max(0, s2i / ni - mi * mi), vo = Math.max(0, s2o / no - mo * mo);
    return (mo - mi) / (Math.sqrt((vi + vo) / 2) + 0.15);
  }
  function outline(D, cx, cy, r0, R, snap) {
    const N = 64, s2 = D.s2;
    let c = { cx, cy, r: r0 }, last = null;
    for (let it = 0; it < 3; it++) {
      const pts = [], tA = 0.35 * c.r, dt = Math.max(0.3, c.r / 60), m = Math.floor(1.3 * c.r / dt) + 1, p = new Float32Array(m), cs = new Float64Array(m + 1);
      const j0 = Math.ceil((0.62 * c.r - tA) / dt), j1 = Math.floor((1.38 * c.r - tA) / dt);
      for (let k = 0; k < N; k++) {
        const a = 2 * Math.PI * k / N, ux = Math.cos(a), uy = Math.sin(a);
        let ok = true;
        for (let j = 0; j < m; j++) { const v = at(D.T, D, c.cx + ux * (tA + j * dt), c.cy + uy * (tA + j * dt)); if (isNaN(v)) { ok = false; break; } p[j] = v; cs[j + 1] = cs[j] + v; }
        if (!ok) continue;
        let bj = -1, bs = -1e9, bd = 0;
        for (let j = Math.max(1, j0); j <= Math.min(m - 1, j1); j++) { const d = (cs[m] - cs[j]) / (m - j) - cs[j] / j, s = d * Math.sqrt(j * (m - j) / m); if (s > bs) { bs = s; bj = j; bd = d; } }
        if (bj < 0 || bd < 0.2) continue;
        let t = tA + bj * dt;
        if (snap && it === 2) {
          // The step in log texture lies inside the true edge (the log squeezes the high side). On the energy itself
          // (not its log) a blurred step crosses half-way between its two levels exactly at the edge: find that crossing.
          const E = D.E, e = q => at(E, D, c.cx + ux * q, c.cy + uy * q), med = (q0, q1) => { const a = []; for (let q = q0; q <= q1; q += dt) { const v = e(q); if (!isNaN(v)) a.push(v); } a.sort((x, y) => x - y); return a.length ? a[a.length >> 1] : NaN; };
          const Ein = med(0.45 * c.r, Math.max(0.5 * c.r, t - 2.5 * s2)), Eout = med(t + 3 * s2, Math.max(t + 4 * s2, 1.6 * c.r)), lev = (Ein + Eout) / 2;
          if (Eout > 2 * Ein) {
            let prev = e(t - 2.5 * s2), found = NaN;
            for (let q = t - 2.5 * s2 + 0.25; q <= t + 5 * s2; q += 0.25) { const v = e(q); if (prev < lev && v >= lev) { found = q - 0.25 + 0.25 * (lev - prev) / Math.max(1e-9, v - prev); break; } prev = v; }
            if (!isNaN(found)) t = found;
          }
          // where the ball's rim differs clearly in brightness from the ground, the brightness edge itself is sharper
          // (and its own fine detail pulls the energy crossing inwards): use the strongest brightness change nearby
          const gr = q => Math.abs(at(D.gx, D, c.cx + ux * q, c.cy + uy * q) * ux + at(D.gy, D, c.cx + ux * q, c.cy + uy * q) * uy);
          let gb = 0, tg = t; for (let q = t - 2 * s2; q <= t + 2 * s2; q += 0.25) { const v = gr(q); if (v > gb) { gb = v; tg = q; } }
          const go = []; for (let q = t + 3 * s2; q <= 1.6 * c.r; q += 0.5) { const v = gr(q); if (!isNaN(v)) go.push(v); }
          go.sort((a, b) => a - b);
          const gq = go.length ? go[Math.floor(go.length * 0.9)] : Infinity;
          if (gb > 3 * gq) { const a = gr(tg - 0.25), b = gr(tg + 0.25), den = a - 2 * gb + b; t = den < 0 ? tg + 0.125 * (a - b) / den : tg; }
        }
        pts.push({ x: c.cx + ux * t, y: c.cy + uy * t, d: bd });
      }
      if (pts.length < N * 0.4) return null;
      const f = circleFit(pts); if (!f) return null;
      if (Math.hypot(f.cx - cx, f.cy - cy) > 0.7 * r0 || f.r < 0.55 * R || f.r > 1.6 * R) return null;
      c = f; last = pts;
    }
    const tol = snap ? Math.max(1, 0.05 * c.r) : Math.max(1.2, 0.07 * c.r), on = last.filter(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r) < tol);
    const res = on.map(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r)).sort((a, b) => a - b);
    // support: in how many directions the ground just outside the circle has clearly more fine detail than the ball
    // just inside it
    let sup = 0; const ds = [];
    for (let k = 0; k < N; k++) {
      const a = 2 * Math.PI * (k + 0.5) / N, ux = Math.cos(a), uy = Math.sin(a); let ti = 0, to = 0, ni = 0, no = 0;
      for (let q = 0; q < 5; q++) {
        const vi = at(D.T, D, c.cx + ux * c.r * (0.74 + 0.05 * q), c.cy + uy * c.r * (0.74 + 0.05 * q)), vo = at(D.T, D, c.cx + ux * c.r * (1.06 + 0.05 * q), c.cy + uy * c.r * (1.06 + 0.05 * q));
        if (!isNaN(vi)) { ti += vi; ni++; } if (!isNaN(vo)) { to += vo; no++; }
      }
      if (!ni || !no) continue;
      const d = to / no - ti / ni; ds.push(d); if (d > 0.25) sup++;
    }
    ds.sort((a, b) => a - b);
    return { cx: c.cx, cy: c.cy, r: c.r, pts: on.map(p => ({ x: p.x, y: p.y })), support: sup / N, onFrac: on.length / N, contrast: ds.length ? ds[ds.length >> 1] : 0, resid: res.length ? res[res.length >> 1] / c.r : 1 };
  }
  // Precise outline of a boule from a rough one (c): the strongest change of brightness close to the rough outline, in
  // each of 96 directions. A ball away from the middle of the picture shows as an ellipse, longer along the line from the
  // picture's middle (u0, v0) by 1 / cos θ, where tan θ = (distance from the middle) / f; the search follows that ellipse.
  function edgeRefine(D, c, u0, v0, f) {
    if (!D.hx) return null;
    const N = 96;
    let C = { x: c.cx, y: c.cy }, b = c.r, last = null;
    const frame = () => { const dx = C.x - u0, dy = C.y - v0, d = Math.hypot(dx, dy); const u = d > 1 ? [dx / d, dy / d] : [1, 0]; return { u, v: [-u[1], u[0]], k: Math.cos(Math.atan(d / f)) }; };
    for (const band of [0.09, 0.055, 0.04]) {
      const F = frame(), pts = [];
      for (let j = 0; j < N; j++) {
        const ph = 2 * Math.PI * j / N, ca = Math.cos(ph) / F.k, sa = Math.sin(ph);   // point of the ellipse, relative to C
        const ex = ca * F.u[0] + sa * F.v[0], ey = ca * F.u[1] + sa * F.v[1], L = Math.hypot(ex, ey), dx = ex / L, dy = ey / L, R0 = b * L;
        let best = 0, bt = -1; const g = [];
        for (let t = R0 * (1 - band); t <= R0 * (1 + band) + 1e-9; t += 0.25) {
          const X = C.x + dx * t, Y = C.y + dy * t, v = Math.abs(at(D.hx, D, X, Y) * dx + at(D.hy, D, X, Y) * dy);
          if (isNaN(v)) { g.length = 0; break; }
          g.push(v); if (v > best) { best = v; bt = g.length - 1; }
        }
        if (g.length < 5 || bt <= 0 || bt >= g.length - 1) continue;
        // a shadow on the ground makes a second edge just outside the ball, never inside it: take the innermost strong peak
        for (let q = 1; q < bt; q++) if (g[q] >= 0.7 * best && g[q] >= g[q - 1] && g[q] >= g[q + 1]) { bt = q; break; }
        best = g[bt];
        const srt = g.slice().sort((x, y) => x - y); if (best < 1.4 * srt[srt.length >> 1] || best < 1.5) continue;   // a clear edge
        const den = g[bt - 1] - 2 * g[bt] + g[bt + 1], off = den < 0 ? 0.5 * (g[bt - 1] - g[bt + 1]) / den : 0, t = R0 * (1 - band) + (bt + off) * 0.25;
        pts.push({ x: C.x + dx * t, y: C.y + dy * t, g: best });
      }
      if (pts.length < 0.3 * N) return null;
      // fit: squeeze the points along u by cos θ about C, which turns the ellipse into a circle
      const sq = p => { const rx = p.x - C.x, ry = p.y - C.y, a = rx * F.u[0] + ry * F.u[1], t = rx * F.v[0] + ry * F.v[1]; return { x: C.x + a * F.k * F.u[0] + t * F.v[0], y: C.y + a * F.k * F.u[1] + t * F.v[1], o: p }; };
      const Q = pts.map(sq), cf = circleFit(Q); if (!cf) return null;
      if (Math.hypot(cf.cx - c.cx, cf.cy - c.cy) > 0.2 * c.r || Math.abs(cf.r - c.r) > 0.15 * c.r) return null;
      // the centre found is in the squeezed picture: undo the squeeze for it
      const rx = cf.cx - C.x, ry = cf.cy - C.y, a = rx * F.u[0] + ry * F.u[1], t = rx * F.v[0] + ry * F.v[1];
      C = { x: C.x + a / F.k * F.u[0] + t * F.v[0], y: C.y + a / F.k * F.u[1] + t * F.v[1] }; b = cf.r;
      last = { used: cf.used.map(q => q.o), n: pts.length };
    }
    return { cx: C.x, cy: C.y, r: b, pts: last.used.map(p => ({ x: p.x, y: p.y })), edgeFrac: last.used.length / N };
  }
  // the inside must look like metal: grey (little colour) and not green
  // and shiny: a metal ball shows a bright reflection of the sky and darker parts, so its brightness has a wide spread
  function inside(D, c) {
    let sc = 0, sg = 0, n = 0; const Ls = [];
    for (const [u, v] of DISC) { const X = Math.round(c.cx + u * c.r), Y = Math.round(c.cy + v * c.r); if (X < 0 || Y < 0 || X >= D.w || Y >= D.h) continue; const i = Y * D.w + X; sc += D.C[i]; sg += D.G[i]; Ls.push(D.L[i]); n++; }
    Ls.sort((a, b) => a - b);
    const Lo = [];
    for (const [u, v] of RING) { const X = Math.round(c.cx + u * c.r), Y = Math.round(c.cy + v * c.r); if (X < 0 || Y < 0 || X >= D.w || Y >= D.h) continue; Lo.push(D.L[Y * D.w + X]); }
    Lo.sort((a, b) => a - b);
    return { Lin: Ls.length ? Ls[Ls.length >> 1] : 0, Lout: Lo.length ? Lo[Lo.length >> 1] : 0, C: sc / Math.max(1, n), green: sg / Math.max(1, n), spread: Ls.length ? Ls[Math.floor(Ls.length * 0.95)] - Ls[Math.floor(Ls.length * 0.05)] : 0, Lmax: Ls.length ? Ls[Math.floor(Ls.length * 0.95)] : 0 };
  }
  function check(D, c, loose) {
    if (!c) return null;
    const ins = inside(D, c); c.metal = ins;
    const ok = c.support >= (loose ? 0.6 : 0.72) && c.onFrac >= (loose ? 0.35 : 0.4) && c.resid <= (loose ? 0.055 : 0.045) && c.contrast >= (loose ? 0.28 : 0.38) && ins.C <= (loose ? 60 : 55) && ins.green <= (loose ? 0.2 : 0.12) && ins.spread >= 45
      && ins.Lin - ins.Lout >= (loose ? 10 : 15) && ins.Lmax >= D.L95 + (loose ? 0 : 5);   // shiny metal: brighter than the ground around it
    if (!ok) return null;
    c.quality = c.support * Math.min(1, c.contrast / 0.8) * Math.max(0, 1 - 10 * c.resid);
    return c;
  }
  const overlapsJack = (c, jack) => jack && Math.hypot(c.cx - jack.cx, c.cy - jack.cy) < c.r * 0.85 + jack.r * 0.3;
  function findBoules(D, R, jack) {
    texture(D, R);
    const g = Math.max(2, Math.round(R / 5)), radii = [0.8, 0.92, 1.05, 1.2, 1.36].map(s => s * R), cells = [];
    for (let y = Math.round(0.7 * R); y < D.h - 0.7 * R; y += g) for (let x = Math.round(0.7 * R); x < D.w - 0.7 * R; x += g) {
      let bs = -1e9, br = R; for (const r of radii) { const s = discScore(D, x, y, r); if (s > bs) { bs = s; br = r; } }
      if (bs > 1) cells.push({ x, y, s: bs, r: br });
    }
    cells.sort((a, b) => b.s - a.s);
    const tried = [], found = [];
    for (const p of cells) {
      if (tried.length >= 70) break;
      if (tried.some(t => Math.hypot(t.x - p.x, t.y - p.y) < 0.35 * R) || found.some(f => Math.hypot(f.cx - p.x, f.cy - p.y) < f.r)) continue;
      tried.push(p);
      const c = check(D, outline(D, p.x, p.y, p.r, R), false);
      if (!c || overlapsJack(c, jack) || c.r < 0.7 * R || c.r > 1.45 * R) continue;
      if (found.some(f => Math.hypot(f.cx - c.cx, f.cy - c.cy) < 0.8 * (f.r + c.r))) continue;
      found.push(c);
      if (found.length >= 13) break;
    }
    return found;
  }
  // the boule the user tapped: a smooth, round, grey ball of about the expected size that contains the tap
  function bouleAt(D, x, y, R, jack) {
    texture(D, R);
    const g = Math.max(1, Math.round(R / 8)), cand = [];
    for (let dy = -0.6 * R; dy <= 0.6 * R; dy += g) for (let dx = -0.6 * R; dx <= 0.6 * R; dx += g) {
      if (dx * dx + dy * dy > 0.36 * R * R) continue;
      for (const s of [0.75, 0.88, 1, 1.14, 1.3]) { const sc = discScore(D, x + dx, y + dy, s * R); if (sc > 0.5) cand.push({ x: x + dx, y: y + dy, r: s * R, s: sc }); }
    }
    cand.sort((a, b) => b.s - a.s);
    let best = null; const tried = [];
    for (const p of cand) {
      if (tried.length >= 6) break;
      if (tried.some(t => Math.hypot(t.x - p.x, t.y - p.y) < 0.25 * R)) continue;
      tried.push(p);
      const c = check(D, outline(D, p.x, p.y, p.r, R), true);
      if (!c || Math.hypot(c.cx - x, c.cy - y) > c.r || c.r < 0.7 * R || c.r > 1.45 * R || overlapsJack(c, jack)) continue;
      if (!best || c.quality > best.quality) best = c;
    }
    return best;
  }
  // the ground is textured (grass, soil, gravel) when its fine detail is well above that of smooth metal
  function textured(D) {
    const t = []; for (let i = 0; i < D.T.length; i += 13) t.push(D.T[i]); t.sort((a, b) => a - b);
    return t[t.length >> 1];
  }
  return { prep, texture, edgeRefine, findJack, jackAt, findBoules, bouleAt, outline, check, textured, colourOutline, circleFit, discScore };
})();
if (typeof module !== 'undefined') module.exports = PQD;
