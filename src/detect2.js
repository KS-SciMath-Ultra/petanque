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
    return { w, h, L, F, C, V, H, G, rgb: data, L95: smp[Math.floor(smp.length * 0.95)] };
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

  // circle through the most points: circles through many spread-out triples of points are tried and the one with the
  // smallest median distance to all points wins; its close points are then fitted by least squares. Unlike the plain fit,
  // a run of wrong points along one side (the edge of a shadow, a stone touching the ball) cannot pull it.
  function lmedsCircle(pts) {
    const n = pts.length; if (n < 8) return circleFit(pts);
    let best = null, bm = Infinity;
    const through = (a, b, c) => { const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)); if (Math.abs(d) < 1e-9) return null; const A = a.x * a.x + a.y * a.y, B = b.x * b.x + b.y * b.y, C = c.x * c.x + c.y * c.y; const ux = (A * (b.y - c.y) + B * (c.y - a.y) + C * (a.y - b.y)) / d, uy = (A * (c.x - b.x) + B * (a.x - c.x) + C * (b.x - a.x)) / d; return { cx: ux, cy: uy, r: Math.hypot(a.x - ux, a.y - uy) }; };
    for (let k = 0; k < 90; k++) {
      const i = (k * 7) % n, j = (i + Math.floor(n / 3) + (k % 5)) % n, l = (i + Math.floor(2 * n / 3) + (k % 3)) % n;
      const c = through(pts[i], pts[j], pts[l]); if (!c) continue;
      const res = pts.map(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r)).sort((a, b) => a - b), m = res[n >> 1];
      if (m < bm) { bm = m; best = c; }
    }
    if (!best) return circleFit(pts);
    let c = best, tol = Math.max(0.5, 2.5 * 1.4826 * bm), keep = null;
    // then least squares on the close points, the close points found again around that circle, twice
    for (let it = 0; it < 3; it++) {
      keep = pts.filter(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r) < tol);
      const f = keep.length >= 6 ? circleFit(keep) : null; if (!f) break;
      c = f; const res = pts.map(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r)).sort((a, b) => a - b);
      tol = Math.max(0.5, 2.5 * 1.4826 * res[res.length >> 1]);
    }
    return c.used ? c : Object.assign(c, { used: keep });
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
      // holes inside the blob (a bright highlight on the ball has little colour) count as part of it
      let holes = 0;
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
      if (area >= 8 && bw * bh < 40000) {
        const seen = new Uint8Array(bw * bh), q = [];
        for (let yy = by0; yy <= by1; yy++) for (let xx = bx0; xx <= bx1; xx++) if ((yy === by0 || yy === by1 || xx === bx0 || xx === bx1) && !lab.has(yy * w + xx)) { seen[(yy - by0) * bw + xx - bx0] = 1; q.push(xx, yy); }
        while (q.length) { const yy = q.pop(), xx = q.pop(); for (const [ax, ay] of [[xx - 1, yy], [xx + 1, yy], [xx, yy - 1], [xx, yy + 1]]) { if (ax < bx0 || ax > bx1 || ay < by0 || ay > by1) continue; const k = (ay - by0) * bw + ax - bx0; if (!seen[k] && !lab.has(ay * w + ax)) { seen[k] = 1; q.push(ax, ay); } } }
        let outside = 0; for (let k = 0; k < seen.length; k++) outside += seen[k];
        holes = Math.max(0, bw * bh - outside - area);
      }
      out.push({ area: area + holes, cx: sx / area + 0.5, cy: sy / area + 0.5, bw, bh, meanC: sc / area, warm: warm / area });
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
    let best = null, bs = 0; const cands = [], rMin = 0.005 * Math.max(D.w, D.h);
    for (const thr of [110, 80, 58]) {
      const here = [];
      for (const b of blobs(D, i => D.C[i] > thr && D.V[i] > 90, 0, 0, D.w, D.h)) { const s = jackScore(b, D, D.w / 2, D.h / 2, (aim ? 0.2 : 0.32) * diag); if (s >= 0.02 && Math.sqrt(b.area / Math.PI) >= rMin) here.push({ b, s, thr }); if (s > bs) { bs = s; best = b; } }
      // the best few patches at each level of colour (a jack is painted or bright wood, a pale one shows only at the lower levels)
      here.sort((a, b) => b.s - a.s); cands.push(...here.slice(0, 4));
      if (best && bs > 0.04 && !(opt && opt.all)) break;
    }
    // every candidate, best first (the app checks each one's outline and keeps the one that is really a small ball)
    if (opt && opt.all) {
      const out = [];
      // the same patch found at a lower level of colour is fuller (its pale rim is included): keep the fuller one
      const pick = [];
      cands.forEach(x => { const o = pick.find(p => Math.hypot(p.b.cx - x.b.cx, p.b.cy - x.b.cy) < 2 * Math.sqrt(p.b.area / Math.PI)); if (!o) pick.push(x); else if (x.b.area > o.b.area && x.b.area < 3 * o.b.area && x.s > 0.6 * o.s) { o.b = x.b; o.s = Math.max(o.s, x.s); } });
      pick.forEach(({ b, s }) => { if (out.length >= 9) return;
        const c = colourOutline(D, b.cx, b.cy, Math.sqrt(b.area / Math.PI)) || { cx: b.cx, cy: b.cy, r: Math.sqrt(b.area / Math.PI), pts: null }; out.push({ cx: c.cx, cy: c.cy, r: c.r, pts: c.pts, auto: true, score: s }); });
      return out;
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
    // the outline from the colour edge; if that fails (a soft or shadowed edge), the patch itself (refined later)
    const c = colourOutline(D, best.cx, best.cy, Math.sqrt(best.area / Math.PI)) || { cx: best.cx, cy: best.cy, r: Math.sqrt(best.area / Math.PI), pts: null };
    return Math.hypot(c.cx - x, c.cy - y) < c.r * 2.5 + 4 ? { cx: c.cx, cy: c.cy, r: c.r, pts: c.pts } : null;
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
        for (let q = 1; q < bt; q++) if (g[q] >= 0.5 * best && g[q] >= g[q - 1] && g[q] >= g[q + 1]) { bt = q; break; }
        best = g[bt];
        const srt = g.slice().sort((x, y) => x - y); if (best < 1.4 * srt[srt.length >> 1] || best < 1.5) continue;   // a clear edge
        const den = g[bt - 1] - 2 * g[bt] + g[bt + 1], off = den < 0 ? 0.5 * (g[bt - 1] - g[bt + 1]) / den : 0, t = R0 * (1 - band) + (bt + off) * 0.25;
        pts.push({ x: C.x + dx * t, y: C.y + dy * t, g: best });
      }
      if (pts.length < 0.3 * N) return null;
      // fit: squeeze the points along u by cos θ about C, which turns the ellipse into a circle
      const sq = p => { const rx = p.x - C.x, ry = p.y - C.y, a = rx * F.u[0] + ry * F.u[1], t = rx * F.v[0] + ry * F.v[1]; return { x: C.x + a * F.k * F.u[0] + t * F.v[0], y: C.y + a * F.k * F.u[1] + t * F.v[1], o: p }; };
      const Q = pts.map(sq), cf = lmedsCircle(Q); if (!cf) return null;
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
    const ok = c.support >= (loose ? 0.6 : 0.72) && c.onFrac >= (loose ? 0.35 : 0.4) && c.resid <= (loose ? 0.055 : 0.045) && c.contrast >= (loose ? 0.28 : 0.38) && ins.C <= (loose ? 50 : 45) && ins.green <= (loose ? 0.2 : 0.12) && ins.spread >= 45
      && ins.Lin - ins.Lout >= (loose ? 10 : 15) && ins.Lmax >= D.L95 + (loose ? 0 : 5);   // shiny metal: brighter than the ground around it
    if (!ok) return null;
    c.quality = c.support * Math.min(1, c.contrast / 0.8) * Math.max(0, 1 - 10 * c.resid);
    return c;
  }
  const overlapsJack = (c, jack) => jack && Math.hypot(c.cx - jack.cx, c.cy - jack.cy) < c.r * 0.85 + jack.r * 0.3;
  // Outline from the coarse texture: along 48 directions, where the coarse energy (not its log) crosses half-way between
  // its level inside the ball and its level on the ground; the middle of a blurred step lies on the edge.
  function coarseOutline(D, cx, cy, r) {
    const em = (x, y) => { const X = x / 2, Y = y / 2; if (!(X >= 0 && Y >= 0 && X < D.mw - 1 && Y < D.mh - 1)) return NaN; const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, i = y0 * D.mw + x0, E = D.Em; return E[i] * (1 - fx) * (1 - fy) + E[i + 1] * fx * (1 - fy) + E[i + D.mw] * (1 - fx) * fy + E[i + D.mw + 1] * fx * fy; };
    let c = { cx, cy, r }, pts = [];
    for (let it = 0; it < 3; it++) {
      pts = [];
      const inn = []; for (const [u, v] of DISC6) { const e = em(c.cx + u * c.r * 0.8, c.cy + v * c.r * 0.8); if (!isNaN(e)) inn.push(e); }
      if (inn.length < 30) return null; inn.sort((a, b) => a - b); const Ein = inn[inn.length >> 1];
      for (let k = 0; k < 48; k++) {
        const a = 2 * Math.PI * k / 48, ux = Math.cos(a), uy = Math.sin(a), out = [];
        for (let t = 1.35 * c.r; t <= 1.85 * c.r; t += 1) { const e = em(c.cx + ux * t, c.cy + uy * t); if (!isNaN(e)) out.push(e); }
        if (out.length < 4) continue; out.sort((p, q) => p - q); const Eout = out[out.length >> 1]; if (Eout < 2.5 * Ein) continue;
        const lev = (Ein + Eout) / 2; let prev = em(c.cx + ux * 0.5 * c.r, c.cy + uy * 0.5 * c.r), hit = NaN;
        for (let t = 0.5 * c.r + 0.5; t <= 1.6 * c.r; t += 0.5) { const e = em(c.cx + ux * t, c.cy + uy * t); if (isNaN(e)) break; if (prev < lev && e >= lev) { hit = t - 0.5 + 0.5 * (lev - prev) / Math.max(1e-9, e - prev); break; } prev = e; }
        if (!isNaN(hit)) pts.push({ x: c.cx + ux * hit, y: c.cy + uy * hit });
      }
      if (pts.length < 26) return null;
      const f = circleFit(pts); if (!f || Math.hypot(f.cx - cx, f.cy - cy) > 0.6 * r || f.r < 0.5 * r || f.r > 1.6 * r) return null;
      c = f;
    }
    const res = c.used.map(p => Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r)).sort((a, b) => a - b);
    return { cx: c.cx, cy: c.cy, r: c.r, frac: c.used.length / 48, resid: res[res.length >> 1] / c.r };
  }
  // The edge of a ball is a circle of brightness changes; stones' edges do not line up on one circle. Every strong edge
  // near the candidate votes, along its gradient (both ways), for centres at each possible radius; the best centre and
  // radius (votes divided by the circumference) is the ball's outline.
  function localHough(D, cx0, cy0, r0, R) {
    const span = Math.max(3, Math.round(0.45 * r0)), rMin = 0.55 * R, rMax = 1.9 * R, dr = Math.max(0.7, R / 30), nb = Math.ceil((rMax - rMin) / dr) + 1, S = 2 * span + 1;
    const acc = new Float32Array(S * S * nb), x0 = Math.round(cx0) - span, y0 = Math.round(cy0) - span;
    const reach = Math.min(rMax, 1.6 * r0) + span, xs0 = Math.max(1, Math.floor(cx0 - reach)), xs1 = Math.min(D.w - 2, Math.ceil(cx0 + reach)), ys0 = Math.max(1, Math.floor(cy0 - reach)), ys1 = Math.min(D.h - 2, Math.ceil(cy0 + reach));
    const mags = []; for (let y = ys0; y <= ys1; y += 2) for (let x = xs0; x <= xs1; x += 2) { const i = y * D.w + x; mags.push(Math.hypot(D.gx[i], D.gy[i])); }
    mags.sort((a, b) => a - b); const thr = mags[Math.floor(mags.length * 0.8)] || 1, cap = 3 * thr;
    for (let y = ys0; y <= ys1; y++) for (let x = xs0; x <= xs1; x++) {
      const i = y * D.w + x, gx = D.gx[i], gy = D.gy[i], m = Math.hypot(gx, gy); if (m < thr) continue;
      const ux = gx / m, uy = gy / m, wt = Math.min(m, cap);
      for (let b = 0; b < nb; b++) { const r = rMin + b * dr; for (const sg of [1, -1]) { const X = Math.round(x - sg * ux * r) - x0, Y = Math.round(y - sg * uy * r) - y0; if (X >= 0 && Y >= 0 && X < S && Y < S) acc[(Y * S + X) * nb + b] += wt / r; } }
    }
    let best = 0, bx = 0, by = 0, bb = 0;
    for (let Y = 1; Y < S - 1; Y++) for (let X = 1; X < S - 1; X++) for (let b = 0; b < nb; b++) {
      let v = 0; for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) v += acc[((Y + yy) * S + X + xx) * nb + b];
      if (v > best) { best = v; bx = X; by = Y; bb = b; }
    }
    return best > 0 ? { cx: x0 + bx, cy: y0 + by, r: rMin + bb * dr } : null;
  }
  // A circle (from the fine-texture outline when it found one, otherwise the candidate itself) passes when:
  // its inside looks like shiny metal (grey, not green, with a bright reflection brighter than most of the picture) and
  // the ground around it is coarser than its inside in nearly every direction (fine or coarse texture).
  // the candidate's size is only rough: try the outline from its size, from the expected size of a boule and from
  // sizes a little smaller and larger, and keep the best that passes
  function verify(D, p, R, loose) {
    const ok = [];
    for (const r of [p.r, R, 0.8 * p.r, 1.3 * p.r, 1.3 * R]) { const c = verify1(D, { x: p.x, y: p.y, r }, R, loose); if (c) ok.push(c); if (c && c.via === 'fine' && c.quality > 0.6) break; }
    if (!ok.length) return null;
    // a ball sits in a smooth hollow or casts a shadow, so a bigger circle around it can pass too: of the circles that
    // pass nearly as well as the best, take the smallest
    const qb = Math.max(...ok.map(c => c.quality));
    return ok.filter(c => c.quality >= 0.6 * qb).sort((a, b) => a.r - b.r)[0];
  }
  function verify1(D, p, R, loose) {
    let o = outline(D, p.x, p.y, p.r, R, false);
    if (!o || Math.hypot(o.cx - p.x, o.cy - p.y) > 0.5 * p.r || Math.abs(o.r - p.r) > 0.45 * p.r) return null;
    const fine = check(D, { ...o }, loose);
    if (fine) return { ...fine, via: 'fine' };
    // a dusty or scratched ball has fine detail of its own: then the coarse texture must confirm it
    const m = coarse(D, o.cx, o.cy, o.r); if (!m) return null;
    const ins = inside(D, o); o.metal = ins;
    // one score from all the evidence (each part near 1 for a clear ball), so that no single borderline number decides
    const shine = Math.max(0, Math.min(1, (ins.Lmax - D.L95 + 20) / 30));
    const score = Math.min(1, m.d / 0.6) * m.sup * o.support * Math.max(0, 1 - 10 * o.resid) * shine * Math.max(0, 1 - 3 * m.leak);
    const ok = score >= (loose ? 0.22 : 0.25) && o.support >= 0.5 && o.onFrac >= 0.15 && o.resid <= 0.06
      && ins.C <= (loose ? 40 : 35) && ins.green <= (loose ? 0.15 : 0.12) && ins.spread >= 60;
    if (!ok) return null;
    o.quality = score; o.coarse = m; o.via = 'coarse';
    return o;
  }

  function findBoules(D, R, jack) {
    texture(D, R); midTexture(D, R);
    const g = Math.max(2, Math.round(R / 5)), radii = [0.6, 0.72, 0.86, 1, 1.16, 1.34, 1.55, 1.8].map(s => s * R), cells = [];
    for (let y = Math.round(0.6 * R); y < D.h - 0.6 * R; y += g) for (let x = Math.round(0.6 * R); x < D.w - 0.6 * R; x += g) {
      let bs = -1e9, br = R;
      for (const r of radii) { const s = Math.max(discScore(D, x, y, r), 3 * coarseFast(D, x, y, r)); if (s > bs) { bs = s; br = r; } }
      if (bs > 0.8) cells.push({ x, y, s: bs, r: br });
    }
    // keep only cells that score best within 0.4 R around them, then try them from the best down
    const byPos = new Map(); for (const c of cells) byPos.set(c.x + ',' + c.y, c);
    const peaks = cells.filter(c => { for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { if (!dx && !dy) continue; const q = byPos.get((c.x + dx * g) + ',' + (c.y + dy * g)); if (q && Math.hypot(dx, dy) * g < 0.4 * R && (q.s > c.s || (q.s === c.s && (dx < 0 || (dx === 0 && dy < 0))))) return false; } return true; });
    peaks.sort((a, b) => b.s - a.s);
    const tried = [], found = [];
    for (const p of peaks) {
      if (tried.length >= 120) break;
      if (found.some(f => Math.hypot(f.cx - p.x, f.cy - p.y) < f.r)) continue;
      tried.push(p);
      let c = verify(D, p, R, false); if (c) c = shrink(D, c, R, false);
      if (!c || overlapsJack(c, jack) || c.r < 0.55 * R || c.r > 1.9 * R) continue;
      if (found.some(f => Math.hypot(f.cx - c.cx, f.cy - c.cy) < 0.8 * (f.r + c.r))) continue;
      found.push(c);
      if (found.length >= 13) break;
    }
    return found;
  }
  // a circle that passed may be the hollow or shadow around a ball: if a clearly smaller circle at the same place passes
  // too, that one is the ball
  function shrink(D, c, R, loose) {
    let best = c;
    for (const r of [0.72 * c.r, 0.85 * c.r, R]) {
      if (r > 0.9 * c.r) continue;
      const q = verify1(D, { x: c.cx, y: c.cy, r }, R, loose);
      if (q && q.r < 0.9 * best.r && Math.hypot(q.cx - c.cx, q.cy - c.cy) < 0.35 * c.r && q.quality >= 0.5 * c.quality) best = q;
    }
    return best;
  }
  // the boule the user tapped: a round, shiny, grey ball of a size a boule can have here, that contains the tap
  function bouleAt(D, x, y, R, jack) {
    texture(D, R); midTexture(D, R);
    const g = Math.max(1, Math.round(R / 8)), cand = [];
    for (let dy = -0.7 * R; dy <= 0.7 * R; dy += g) for (let dx = -0.7 * R; dx <= 0.7 * R; dx += g) {
      if (dx * dx + dy * dy > 0.49 * R * R) continue;
      for (const k of [0.6, 0.72, 0.86, 1, 1.16, 1.34, 1.55, 1.8]) {
        const r = k * R; if (dx * dx + dy * dy > 0.64 * r * r) continue;
        const sc = Math.max(discScore(D, x + dx, y + dy, r), 3 * coarseFast(D, x + dx, y + dy, r));
        if (sc > 0.4) cand.push({ x: x + dx, y: y + dy, r, s: sc });
      }
    }
    cand.sort((a, b) => b.s - a.s);
    let best = null; const tried = [];
    for (const p of cand) {
      if (tried.length >= 10) break;
      if (tried.some(t => Math.hypot(t.x - p.x, t.y - p.y) < 0.2 * R && Math.abs(t.r - p.r) < 0.15 * R)) continue;
      tried.push(p);
      let c = verify(D, p, R, true); if (c) c = shrink(D, c, R, true);
      if (!c || Math.hypot(c.cx - x, c.cy - y) > c.r || c.r < 0.62 * R || c.r > 1.7 * R || overlapsJack(c, jack)) continue;
      if (!best || c.quality > best.quality) best = c;
    }
    return best;
  }
  // Coarse texture, at about a tenth of a boule: gravel stones, grass tufts and clods give it; a ball (even a dusty or
  // scratched one) is smooth at this scale. It is computed on a half-size copy, which is enough for its width.
  function midTexture(D, R) {
    const key = Math.round(R * 2);
    if (D.Tm && D.mKey === key) return D;
    const w2 = D.w >> 1, h2 = D.h >> 1, L2 = new Float32Array(w2 * h2), L = D.L;
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = 2 * y * D.w + 2 * x; L2[y * w2 + x] = (L[i] + L[i + 1] + L[i + D.w] + L[i + D.w + 1]) / 4; }
    const s1 = Math.max(0.8, R / 20), s2 = Math.max(1.5, R / 10), Ls = gauss(L2, w2, h2, s1), E = new Float32Array(w2 * h2);
    for (let i = 0; i < E.length; i++) { const d = L2[i] - Ls[i]; E[i] = d * d; }
    const E2 = gauss(E, w2, h2, s2), Tm = new Float32Array(w2 * h2);
    for (let i = 0; i < Tm.length; i++) Tm[i] = Math.log(Math.sqrt(E2[i]) + 0.5);
    const I = new Float64Array((w2 + 1) * (h2 + 1));
    for (let y = 0; y < h2; y++) { let row = 0; for (let x = 0; x < w2; x++) { row += Tm[y * w2 + x]; I[(y + 1) * (w2 + 1) + x + 1] = I[y * (w2 + 1) + x + 1] + row; } }
    return Object.assign(D, { Tm, Em: E2, TmI: I, mw: w2, mh: h2, mKey: key });
  }
  const tm = (D, x, y) => { const X = Math.round(x / 2), Y = Math.round(y / 2); return X < 0 || Y < 0 || X >= D.mw || Y >= D.mh ? NaN : D.Tm[Y * D.mw + X]; };
  // mean coarse texture in a square (centre x, y and half-side a, in the picture's pixels), from the integral image
  function boxMean(D, x, y, a) {
    const W = D.mw + 1, x0 = Math.max(0, Math.round((x - a) / 2)), x1 = Math.min(D.mw, Math.round((x + a) / 2)), y0 = Math.max(0, Math.round((y - a) / 2)), y1 = Math.min(D.mh, Math.round((y + a) / 2));
    const n = (x1 - x0) * (y1 - y0); if (n <= 0) return { s: 0, n: 0 };
    return { s: D.TmI[y1 * W + x1] - D.TmI[y0 * W + x1] - D.TmI[y1 * W + x0] + D.TmI[y0 * W + x0], n };
  }
  // fast candidate score: the square ring from 1.25 r to 1.7 r is coarser than the square inside 0.55 r
  function coarseFast(D, x, y, r) {
    const a = boxMean(D, x, y, 0.55 * r), b = boxMean(D, x, y, 1.7 * r), c = boxMean(D, x, y, 1.25 * r);
    if (a.n < 4 || b.n - c.n < 8 || b.n < 0.8 * (1.7 * r) * (1.7 * r)) return -1e9;
    return (b.s - c.s) / (b.n - c.n) - a.s / a.n;
  }
  const DISC6 = DISC.map(([u, v]) => [u / 0.78 * 0.6, v / 0.78 * 0.6]);
  // how much coarser the ground around a circle is than its inside: the median difference (log scale), and in how many of
  // 16 directions the ground (1.3 to 1.7 r out) is clearly coarser than the inside (out to 0.6 r)
  function coarse(D, cx, cy, r) {
    const ins = []; for (const [u, v] of DISC6) { const t = tm(D, cx + u * r, cy + v * r); if (!isNaN(t)) ins.push(t); }
    if (ins.length < 40) return null;
    ins.sort((a, b) => a - b); const mi = ins[ins.length >> 1];
    const all = []; let sup = 0, ns = 0;
    for (let k = 0; k < 16; k++) {
      const sec = [];
      for (let j = 0; j < 6; j++) { const a = 2 * Math.PI * (k + j / 6) / 16; for (const q of [1.3, 1.5, 1.7]) { const t = tm(D, cx + Math.cos(a) * q * r, cy + Math.sin(a) * q * r); if (!isNaN(t)) { sec.push(t); all.push(t); } } }
      if (sec.length < 6) continue; ns++;
      sec.sort((a, b) => a - b); if (sec[sec.length >> 1] - mi > 0.2) sup++;
    }
    if (ns < 10 || !all.length) return null;
    all.sort((a, b) => a - b);
    // leak: how much of the inside, out to 0.85 r, is as coarse as the ground (ground inside the circle: the circle is
    // bigger than the ball or not centred on it)
    const mo = all[all.length >> 1]; let lk = 0, nl = 0;
    for (const [u, v] of DISC) { const t = tm(D, cx + u / 0.78 * 0.85 * r, cy + v / 0.78 * 0.85 * r); if (isNaN(t)) continue; nl++; if (t > mo - 0.2) lk++; }
    return { d: mo - mi, sup: sup / ns, leak: nl ? lk / nl : 1, mo, mi };
  }
  // the ground is textured (grass, soil, gravel) when its fine detail is well above that of smooth metal
  function textured(D) {
    const t = []; for (let i = 0; i < D.T.length; i += 13) t.push(D.T[i]); t.sort((a, b) => a - b);
    return t[t.length >> 1];
  }

  // ---------- tilt of the ground from its texture (shape from texture) ----------
  // Gravel, sand and short grass look the same in every direction when seen from straight above. Seen at a slant, the
  // ground is squashed in the picture along the direction of the slant by cos(angle between the line of sight and the
  // ground's normal), and squashed more towards the far side. For a guessed down direction n the map from the ground to
  // the picture is known at every point (pinhole camera, the same model as the measurement). The texture of each piece of
  // ground (a tile) is measured by its power spectrum; mapped back onto the ground with the guessed n, it is round only
  // when n is right. The n that makes the tiles most round is kept. Its sign (top of the picture farther or nearer) comes
  // from how the squash changes across the picture.
  function fft2(re, im, N, P) {
    const tr = new Float64Array(N), ti = new Float64Array(N);
    const pass = (get, put) => {
      for (let l = 0; l < N; l++) {
        for (let i = 0; i < N; i++) { const j = P.rev[i], v = get(l, j); tr[i] = v[0]; ti[i] = v[1]; }
        for (let size = 2; size <= N; size <<= 1) {
          const half = size >> 1, step = N / size;
          for (let i = 0; i < N; i += size) for (let k = 0; k < half; k++) {
            const c = P.c[k * step], sn = P.s[k * step], a = i + k, b = a + half;
            const xr = tr[b] * c - ti[b] * sn, xi = tr[b] * sn + ti[b] * c;
            tr[b] = tr[a] - xr; ti[b] = ti[a] - xi; tr[a] += xr; ti[a] += xi;
          }
        }
        for (let i = 0; i < N; i++) put(l, i, tr[i], ti[i]);
      }
    };
    pass((y, x) => [re[y * N + x], im[y * N + x]], (y, x, a, b) => { re[y * N + x] = a; im[y * N + x] = b; });
    pass((x, y) => [re[y * N + x], im[y * N + x]], (x, y, a, b) => { re[y * N + x] = a; im[y * N + x] = b; });
  }
  function fftPlan(N) {
    const bits = Math.round(Math.log2(N)), rev = new Uint16Array(N), c = new Float64Array(N / 2), s = new Float64Array(N / 2);
    for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
    for (let k = 0; k < N / 2; k++) { c[k] = Math.cos(2 * Math.PI * k / N); s[k] = -Math.sin(2 * Math.PI * k / N); }
    return { rev, c, s };
  }
  function downOf(b, g) {
    const B = b * Math.PI / 180, G = g * Math.PI / 180;
    return [Math.sin(G) * Math.cos(B), Math.sin(B), Math.cos(G) * Math.cos(B)];
  }
  function groundTexture(o) {
    const { G, w, h, f, u0, v0 } = o, T = o.T || 128, sg = o.sigma || 2, sL = o.sigmaL || 6, discs = o.discs || [];
    const P = fftPlan(T), win = new Float64Array(T);
    for (let i = 0; i < T; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / T);
    const kmin = 2 * Math.PI * (o.kminC || 2.5) / T, kmax = o.kmax || 1.6;
    // tiles over the picture, away from the balls (and their shadows); the nearest to the jack first
    const cand = [];
    for (let y0 = 0; y0 + T <= h; y0 += T >> 1) for (let x0 = 0; x0 + T <= w; x0 += T >> 1) {
      const cx = x0 + T / 2, cy = y0 + T / 2;
      if (discs.some(d => { const dx = Math.max(Math.abs(d.cx - cx) - T / 2, 0), dy = Math.max(Math.abs(d.cy - cy) - T / 2, 0); return Math.hypot(dx, dy) < d.r * 1.5 + 2; })) continue;
      cand.push({ x0, y0, cx, cy, d: o.centre ? Math.hypot(cx - o.centre.x, cy - o.centre.y) : 0 });
    }
    cand.sort((a, b) => a.d - b.d);
    const tiles = [], re = new Float64Array(T * T), im = new Float64Array(T * T);
    for (const t of cand) {
      if (tiles.length >= (o.maxTiles || 120)) break;
      // brightness with its mean and slope across the tile removed, then the window
      let sm = 0, sx = 0, sy = 0, sxx = 0, syy = 0;
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = G[(t.y0 + y) * w + t.x0 + x], X = x - T / 2 + 0.5, Y = y - T / 2 + 0.5; sm += v; sx += v * X; sy += v * Y; sxx += X * X; syy += Y * Y; }
      const m = sm / (T * T), ax = sx / sxx, ay = sy / syy;
      let vr = 0;
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const X = x - T / 2 + 0.5, Y = y - T / 2 + 0.5, d = G[(t.y0 + y) * w + t.x0 + x] - m - ax * X - ay * Y; vr += d * d; re[y * T + x] = d * win[x] * win[y]; im[y * T + x] = 0; }
      if (Math.sqrt(vr / (T * T)) < 3) continue;                        // too smooth to show any texture
      fft2(re, im, T, P);
      const kx = [], ky = [], pw = [], mb = o.merge || 2;
      for (let j = 0; j <= T / 2 - mb; j += mb) for (let i = -T / 2 + 1; i < T / 2 - mb; i += mb) {
        let sp = 0, sx2 = 0, sy2 = 0, cnt = 0;
        for (let jj = j; jj < j + mb; jj++) for (let ii = i; ii < i + mb; ii++) {
          if (jj === 0 && ii <= 0) continue;
          const wx = 2 * Math.PI * ii / T, wy = 2 * Math.PI * jj / T, k = Math.hypot(wx, wy);
          if (k < kmin || k > kmax) continue;
          const idx = jj * T + ((ii + T) % T), pp = re[idx] * re[idx] + im[idx] * im[idx]; sp += pp; sx2 += wx; sy2 += wy; cnt++;
        }
        if (cnt) { kx.push(sx2 / cnt); ky.push(sy2 / cnt); pw.push(sp); }
      }
      tiles.push({ ...t, qx: (t.cx - u0) / f, qy: (t.cy - v0) / f, kx: Float32Array.from(kx), ky: Float32Array.from(ky), p: Float32Array.from(pw) });
    }
    if (tiles.length < 6) return null;
    // roundness of every tile on the ground for the down direction (b, g): 0 when round, up to 1 when a line
    const tileCost = (b, g) => {
      const n = downOf(b, g), e1n = Math.hypot(1 - n[0] * n[0], n[0] * n[1], n[0] * n[2]);
      const e1 = [(1 - n[0] * n[0]) / e1n, -n[0] * n[1] / e1n, -n[0] * n[2] / e1n], e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
      const out = new Float64Array(tiles.length);
      for (let t = 0; t < tiles.length; t++) {
        const tl = tiles[t], qx = tl.qx, qy = tl.qy, nq = n[0] * qx + n[1] * qy + n[2];
        if (nq < 0.05) { out[t] = 1; continue; }                          // beyond the horizon for this guess
        const e1q = e1[0] * qx + e1[1] * qy + e1[2], e2q = e2[0] * qx + e2[1] * qy + e2[2];
        const B11 = e1[0] * nq - e1q * n[0], B12 = e1[1] * nq - e1q * n[1], B21 = e2[0] * nq - e2q * n[0], B22 = e2[1] * nq - e2q * n[1];
        const det = B11 * B22 - B12 * B21;
        let A11 = B22 / det, A12 = -B12 / det, A21 = -B21 / det, A22 = B11 / det;   // ground to picture
        const a = A11 * A11 + A21 * A21, c = A12 * A12 + A22 * A22, bb = A11 * A12 + A21 * A22;
        const smax = Math.sqrt((a + c) / 2 + Math.sqrt((a - c) * (a - c) / 4 + bb * bb));
        A11 /= smax; A12 /= smax; A21 /= smax; A22 /= smax;
        let S11 = 0, S12 = 0, S22 = 0;
        const KX = tl.kx, KY = tl.ky, PW = tl.p, s2 = sg * sg, l2 = sL * sL;
        for (let i = 0; i < KX.length; i++) {
          const gx = A11 * KX[i] + A21 * KY[i], gy = A12 * KX[i] + A22 * KY[i], k2 = gx * gx + gy * gy;
          const wt = PW[i] * (Math.exp(-s2 * k2) - Math.exp(-l2 * k2));
          S11 += wt * gx * gx; S12 += wt * gx * gy; S22 += wt * gy * gy;
        }
        const tr = S11 + S22; out[t] = tr > 0 ? ((S11 - S22) * (S11 - S22) + 4 * S12 * S12) / (tr * tr) : 1;
      }
      return out;
    };
    if (o.debugTiles) { const res = tiles.map(t => ({ x: t.cx, y: t.cy, best: null })); for (let b = -10; b <= 60; b += 0.5) { const v = tileCost(b, 0); res.forEach((r, i) => { if (!r.best || v[i] < r.c) { r.best = b; r.c = v[i]; } }); } return { debug: res }; }
    const trimmed = (v, keep) => { const s = Array.from(v).sort((a, b) => a - b), k = Math.max(4, Math.round(s.length * keep)); let t = 0; for (let i = 0; i < k; i++) t += s[i]; return t / k; };
    const total = (b, g) => trimmed(tileCost(b, g), o.keep || 0.85);
    const bMax = o.bMax || 65, gMax = o.pitchOnly ? 0 : (o.gMax || 40);
    let best = null;
    for (let b = -bMax; b <= bMax; b += 7.5) for (let g = -gMax; g <= gMax; g += 7.5) { const c = total(b, g); if (!best || c < best.c) best = { b, g, c }; }
    const refine = (st0, span, step) => { let bst = st0; for (let b = st0.b - span; b <= st0.b + span + 1e-9; b += step) for (let g = gMax ? st0.g - span : 0; g <= (gMax ? st0.g + span : 0) + 1e-9; g += step) { const c = total(b, g); if (c < bst.c) bst = { b, g, c }; } return bst; };
    best = refine(best, 7.5, 2.5); best = refine(best, 2.5, 0.75); best = refine(best, 0.75, 0.25);
    // the best guess with the other sign of the up-down tilt (top of the picture nearer instead of farther)
    let alt = null;
    for (let b = (best.b > 0 ? -bMax : 0); b <= (best.b > 0 ? 0 : bMax); b += 7.5) for (let g = -gMax; g <= gMax; g += 7.5) { const c = total(b, g); if (!alt || c < alt.c) alt = { b, g, c }; }
    if (alt) alt = refine(alt, 7.5, 2.5);
    // how sure: the tiles resampled (bootstrap), each time the best guess near the answer again
    const keepT = (() => { const v = tileCost(best.b, best.g), s = Array.from(v).sort((a, b) => a - b), lim = s[Math.max(0, Math.round(s.length * 0.8) - 1)]; return Array.from(v).map(x => x <= lim); })();
    const grid = [];
    for (let db = -4; db <= 4; db += 1) for (let dg = gMax ? -4 : 0; dg <= (gMax ? 4 : 0); dg += 1) grid.push({ b: best.b + db, g: best.g + dg, v: tileCost(best.b + db, best.g + dg) });
    let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const idx = keepT.map((k, i) => k ? i : -1).filter(i => i >= 0), bs = [], gs = [];
    for (let r = 0; r < 40; r++) {
      const pick = idx.map(() => idx[Math.floor(rnd() * idx.length)]);
      let bb = null; for (const q of grid) { let s = 0; for (const i of pick) s += q.v[i]; if (!bb || s < bb.s) bb = { s, b: q.b, g: q.g }; }
      bs.push(bb.b); gs.push(bb.g);
    }
    const sd = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
    return { b: best.b, g: best.g, n: downOf(best.b, best.g), cost: best.c, cost0: total(0, 0), sb: Math.max(0.3, sd(bs)), sg: gMax ? Math.max(0.3, sd(gs)) : 0, alt, tiles: tiles.length, deg: Math.acos(Math.min(1, downOf(best.b, best.g)[2])) * 180 / Math.PI };
  }


  // ---------- tilt of the ground from straight lines on it (tile joints, boards, strings) ----------
  // Straight lines on the ground that are parallel in reality meet in the picture at a vanishing point when the camera
  // is tilted. For a guessed down direction n every line can be mapped back onto the ground (the ray through each end
  // point meets the plane n·P = 1). Tile joints form a square grid, so with the right n the lines on the ground run in
  // only two directions, 90° apart. The n that makes the lines most square is kept. f can be searched too.
  function groundLines(o) {
    const { G, w, h } = o, diag = Math.hypot(w, h), discs = o.discs || [];
    // gradient of the lightly smoothed picture
    const B = gauss(G, w, h, 1.0), gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = B[i - w - 1], b = B[i - w], c = B[i - w + 1], d = B[i - 1], e = B[i + 1], f = B[i + w - 1], g = B[i + w], k = B[i + w + 1];
      gx[i] = (c + 2 * e + k - a - 2 * d - f) / 8; gy[i] = (f + 2 * g + k - a - 2 * b - c) / 8; mag[i] = Math.hypot(gx[i], gy[i]);
    }
    const hist = Float32Array.from(mag.filter((v, i) => i % 7 === 0)).sort(), thr = Math.max(o.minGrad || 2, hist[Math.floor(hist.length * (o.pct || 0.75))]);
    const inDisc = (x, y) => discs.some(d => (x - d.cx) * (x - d.cx) + (y - d.cy) * (y - d.cy) < (d.r * 1.6) * (d.r * 1.6));
    // Hough transform, each edge pixel voting only near its own gradient direction
    const NT = 720, dT = Math.PI / NT, NR = Math.ceil(diag) * 2 + 3, R0 = Math.ceil(diag) + 1, acc = new Float32Array(NT * NR);
    const cs = new Float32Array(NT), sn = new Float32Array(NT); for (let t = 0; t < NT; t++) { cs[t] = Math.cos(t * dT); sn[t] = Math.sin(t * dT); }
    const ex = [], ey = [], et = [];
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, m = mag[i]; if (m < thr) continue;
      if (m < mag[i - 1] && m < mag[i + 1] && m < mag[i - w] && m < mag[i + w]) continue;
      if (discs.length && inDisc(x, y)) continue;
      let t0 = Math.atan2(gy[i], gx[i]); if (t0 < 0) t0 += Math.PI; const ti = Math.round(t0 / dT) % NT;
      ex.push(x); ey.push(y); et.push(ti);
      for (let dt = -8; dt <= 8; dt++) { const t = (ti + dt + NT) % NT, r = Math.round(x * cs[t] + y * sn[t]) + R0; acc[t * NR + r] += 1; }
    }
    // peaks, then the longest straight run of edge pixels along each
    const peaks = [];
    for (let t = 0; t < NT; t++) for (let r = 2; r < NR - 2; r++) {
      const v = acc[t * NR + r]; if (v < diag * 0.04) continue;
      let ok = true; for (let dt = -6; dt <= 6 && ok; dt++) for (let dr = -6; dr <= 6; dr++) { if (!dt && !dr) continue; const tt = (t + dt + NT) % NT, rr = r + (t + dt < 0 || t + dt >= NT ? -(r - R0) * 2 : 0) + dr; if (rr < 0 || rr >= NR) continue; if (acc[tt * NR + rr] > v) { ok = false; break; } }
      if (ok) peaks.push({ t, r: r - R0, v });
    }
    peaks.sort((a, b) => b.v - a.v);
    const segs = [];
    for (const pk of peaks.slice(0, o.maxPeaks || 150)) {
      const c = cs[pk.t], s = sn[pk.t], pts = [];
      for (let k = 0; k < ex.length; k++) {
        if (Math.abs(ex[k] * c + ey[k] * s - pk.r) > 1.5) continue;
        const dt = Math.abs(et[k] - pk.t); if (Math.min(dt, NT - dt) > 10) continue;
        pts.push([ex[k], ey[k], -ex[k] * s + ey[k] * c]);
      }
      if (pts.length < diag * 0.03) continue;
      pts.sort((a, b) => a[2] - b[2]);
      const gap = Math.max(12, diag * 0.02); let best = null, st0 = 0;
      for (let k = 1; k <= pts.length; k++) if (k === pts.length || pts[k][2] - pts[k - 1][2] > gap) {
        const len = pts[k - 1][2] - pts[st0][2], cnt = k - st0;
        if (cnt > len * 0.35 && (!best || len > best.len)) best = { a: st0, b: k, len };
        st0 = k;
      }
      if (!best || best.len < diag * (o.minLen || 0.08)) continue;
      // straight line through the run (orthogonal regression), and its two ends
      const P = pts.slice(best.a, best.b); let mx = 0, my = 0; P.forEach(p => { mx += p[0]; my += p[1]; }); mx /= P.length; my /= P.length;
      let sxx = 0, syy = 0, sxy = 0; P.forEach(p => { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
      let lo = 1e9, hi = -1e9, res = 0; P.forEach(p => { const t = (p[0] - mx) * ux + (p[1] - my) * uy; lo = Math.min(lo, t); hi = Math.max(hi, t); const d = -(p[0] - mx) * uy + (p[1] - my) * ux; res += d * d; });
      res = Math.sqrt(res / P.length); if (res > 1.2) continue;                 // not straight enough (a marble vein)
      const sg = { x1: mx + ux * lo, y1: my + uy * lo, x2: mx + ux * hi, y2: my + uy * hi, len: hi - lo, mx, my, ang };
      // the two edges of one tile joint, or the same line found twice: keep one
      if (segs.some(q => { const da = Math.abs(((q.ang - ang) % Math.PI + 1.5 * Math.PI) % Math.PI - Math.PI / 2); return da < 0.03 && Math.abs(-(sg.mx - q.mx) * Math.sin(q.ang) + (sg.my - q.my) * Math.cos(q.ang)) < 6; })) continue;
      segs.push(sg);
    }
    return segs;
  }
  // how square the lines are on the ground for down direction (b, g) and focal length f: 1 when every line runs along one
  // of two directions 90° apart (the angles on the ground, times 4, all point the same way)
  function squareness(segs, b, g, f, u0, v0, wts) {
    const n = downOf(b, g), e1n = Math.hypot(1 - n[0] * n[0], n[0] * n[1], n[0] * n[2]);
    const e1 = [(1 - n[0] * n[0]) / e1n, -n[0] * n[1] / e1n, -n[0] * n[2] / e1n], e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    const gp = (x, y) => { const q = [(x - u0) / f, (y - v0) / f, 1], nq = n[0] * q[0] + n[1] * q[1] + n[2]; if (nq < 0.03) return null; return [(e1[0] * q[0] + e1[1] * q[1] + e1[2]) / nq, (e2[0] * q[0] + e2[1] * q[1] + e2[2]) / nq]; };
    let C = 0, S = 0, W = 0, C2 = 0, S2 = 0; const ang = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i], p = gp(s.x1, s.y1), q = gp(s.x2, s.y2); if (!p || !q) { ang.push(null); continue; }
      const a = Math.atan2(q[1] - p[1], q[0] - p[0]), wt = s.len * (wts ? wts[i] : 1); ang.push(a);
      C += wt * Math.cos(4 * a); S += wt * Math.sin(4 * a); C2 += wt * Math.cos(2 * a); S2 += wt * Math.sin(2 * a); W += wt;
    }
    if (!W) return { R4: 0, R2: 0, phi: 0, ang };
    return { R4: Math.hypot(C, S) / W, R2: Math.hypot(C2, S2) / W, phi: Math.atan2(S, C) / 4, ang };
  }
  function groundFromLines(o) {
    const segs = o.segs || groundLines(o);
    if (segs.length < 4) return { segs, ok: false };
    const u0 = o.u0, v0 = o.v0, frs = o.f ? [o.f] : (o.frList || [0.55, 0.65, 0.72, 0.8, 0.9, 1.0, 1.15]).map(r => r * Math.max(o.w, o.h));
    // total length of lines that run along the grid, in each of the two directions: both must be there
    const score = (b, g, f, wts) => {
      const r = squareness(segs, b, g, f, u0, v0, wts); let S0 = 0, S1 = 0;
      r.ang.forEach((a, i) => { if (a === null) return; let d = ((a - r.phi) % Math.PI + Math.PI) % Math.PI, k = 0; if (d > Math.PI / 4 && d < 3 * Math.PI / 4) { k = 1; d -= Math.PI / 2; } else if (d >= 3 * Math.PI / 4) d -= Math.PI;
        const v = segs[i].len * Math.exp(-(d * d) / (2 * 0.03 * 0.03)); if (k) S1 += v; else S0 += v; });
      return Math.sqrt(S0 * S1);
    };
    let best = null;
    for (const f of frs) for (let b = -66; b <= 66; b += 3) for (let g = -42; g <= 42; g += 3) { const s = score(b, g, f); if (!best || s > best.s) best = { b, g, f, s }; }
    const refine = (bs, span, step, fSpan) => { let out = bs; const fl = o.f ? [bs.f] : [bs.f * (1 - fSpan), bs.f, bs.f * (1 + fSpan)];
      for (const f of fl) for (let b = bs.b - span; b <= bs.b + span + 1e-9; b += step) for (let g = bs.g - span; g <= bs.g + span + 1e-9; g += step) { const s = score(b, g, f, bs.wts); if (s > out.s) out = { ...bs, b, g, f, s }; } return out; };
    best = refine(best, 3, 0.5, 0.06); best = refine(best, 0.5, 0.1, 0.02);
    // lines that do not fit the square grid (furniture, a wall) count less, then search again
    for (let it = 0; it < 2; it++) {
      const r = squareness(segs, best.b, best.g, best.f, u0, v0);
      const wts = r.ang.map(a => { if (a === null) return 0; let d = ((a - r.phi) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2); if (d > Math.PI / 4) d -= Math.PI / 2; return Math.exp(-(d * d) / (2 * 0.035 * 0.035)); });
      best = { ...best, wts, s: score(best.b, best.g, best.f, wts) }; best = refine(best, 2, 0.25, 0.04); best = refine(best, 0.3, 0.05, 0.01);
    }
    const r = squareness(segs, best.b, best.g, best.f, u0, v0, best.wts);
    // lines in each of the two directions
    const fam = [0, 0], famLen = [0, 0];
    r.ang.forEach((a, i) => { if (a === null || best.wts[i] < 0.5) return; let d = ((a - r.phi) % Math.PI + Math.PI) % Math.PI; const k = (d > Math.PI / 4 && d < 3 * Math.PI / 4) ? 1 : 0; fam[k]++; famLen[k] += segs[i].len; });
    const used = best.wts.filter(x => x > 0.5).length;
    return { segs, b: best.b, g: best.g, f: best.f, R4: r.R4, fam, famLen, used, n: downOf(best.b, best.g), deg: Math.acos(Math.min(1, downOf(best.b, best.g)[2])) * 180 / Math.PI, wts: best.wts,
      ok: used >= 4 && fam[0] >= 2 && fam[1] >= 2, score: best.s };
  }


  // ---------- outline of a ball as the camera really sees a sphere ----------
  // The rays from the lens that just touch a sphere form a cone. Its axis points at the sphere's centre and its half-angle
  // α obeys sin α = radius / distance. Cut by the flat sensor, this cone is an ellipse, stretched away from the middle of
  // the picture by 1/cos θ (θ = angle between the axis and the lens axis): a ball near the edge of the picture looks
  // oval even when the phone is level. The outline is fitted with this exact model: three numbers (where the axis
  // meets the picture, and α), like a circle, but with the right shape everywhere in the picture.
  const v3 = { dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit: a => { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; } };
  function coneRing(ax, ay, al, cam, N) {
    const a = v3.unit([(ax - cam.u0) / cam.f, (ay - cam.v0) / cam.f, 1]);
    const t0 = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], u = v3.unit(v3.cross(a, t0)), v = v3.cross(a, u);
    const ca = Math.cos(al), sa = Math.sin(al), pts = [];
    for (let i = 0; i < N; i++) {
      const t = 2 * Math.PI * i / N, c = Math.cos(t), s = Math.sin(t);
      const d = [ca * a[0] + sa * (c * u[0] + s * v[0]), ca * a[1] + sa * (c * u[1] + s * v[1]), ca * a[2] + sa * (c * u[2] + s * v[2])];
      if (d[2] <= 1e-3) return null;
      pts.push([cam.u0 + cam.f * d[0] / d[2], cam.v0 + cam.f * d[1] / d[2]]);
    }
    // outward normal at each point, from its two neighbours
    const nrm = pts.map((p, i) => { const q = pts[(i + 1) % N], r = pts[(i + N - 1) % N]; let tx = q[0] - r[0], ty = q[1] - r[1]; const l = Math.hypot(tx, ty) || 1; return [ty / l, -tx / l]; });
    // make the normals point away from the inside
    let mx = 0, my = 0; pts.forEach(p => { mx += p[0]; my += p[1]; }); mx /= N; my /= N;
    nrm.forEach((n, i) => { if ((pts[i][0] - mx) * n[0] + (pts[i][1] - my) * n[1] < 0) { n[0] = -n[0]; n[1] = -n[1]; } });
    return { pts, nrm, a, cx: mx, cy: my };
  }
  // the axis point and α of a sphere whose outline is close to the circle (cx, cy, r)
  function coneFromCircle(cx, cy, r, cam) {
    const q = [(cx - cam.u0) / cam.f, (cy - cam.v0) / cam.f, 1], th = Math.atan(Math.hypot(q[0], q[1]));
    // the outline's width across (perpendicular to the direction to the middle) is f·tan α / cos θ
    const al = Math.atan(r * Math.cos(th) / cam.f);
    // the outline's middle lies a little farther out than the axis point; start from the circle's middle
    return { ax: cx, ay: cy, al };
  }
  // img: { w, h, ch: [Float32Array R, G, B] } (a crop), cam: { f, u0, v0 } in the crop's pixels, start: { cx, cy, r }
  function sphereFit(img, cam, start, o = {}) {
    const { w, h } = img, N = o.N || 120, sm = o.smooth || Math.max(0.7, start.r / 110);
    const chs = img.ch.map(c => gauss(c, w, h, sm));
    const G = chs.map(c => { const gx = new Float32Array(w * h), gy = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; gx[i] = (c[i + 1] - c[i - 1]) / 2; gy[i] = (c[i + w] - c[i - w]) / 2; } return [gx, gy]; });
    const samp = (A, x, y) => { const x0 = Math.floor(x), y0 = Math.floor(y); if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return 0; const fx = x - x0, fy = y - y0, i = y0 * w + x0; return A[i] * (1 - fx) * (1 - fy) + A[i + 1] * fx * (1 - fy) + A[i + w] * (1 - fx) * fy + A[i + w + 1] * fx * fy; };
    const lum = (x, y) => 0.3 * samp(chs[0], x, y) + 0.59 * samp(chs[1], x, y) + 0.11 * samp(chs[2], x, y);
    // edge strength across the outline at (x, y) along n: how much the colour changes, in any channel
    const across = (x, y, nx, ny) => { let s = 0; for (let c = 0; c < 3; c++) { const d = samp(G[c][0], x, y) * nx + samp(G[c][1], x, y) * ny; s += d * d; } return Math.sqrt(s); };
    let P = coneFromCircle(start.cx, start.cy, start.r, cam);
    // 1. rough place: of all outlines of a sphere near the start, the one along which the colour changes most between
    //    just inside and just outside. The change is averaged over a strip (6 % of the radius) on each side, so the
    //    scratches and dark patches inside a ball add little, and an outline must hold all round the ball to win: the
    //    edge of a shadow, or a light patch inside the ball, only holds over part of it.
    if (o.hough !== false) {
      const NA = 72, r0 = start.r, rLo = Math.min(0.62, (o.kLo || 0.75) - 0.13) * r0, rHi = Math.max(1.42, (o.kHi || 1.3) + 0.12 + (o.kHi > 1.4 ? 0.3 : 0)) * r0, dr = Math.max(0.5, r0 / 160), NRr = Math.ceil((rHi - rLo) / dr) + 1;
      const wd = Math.max(2, 0.06 * r0), ns = Math.max(3, Math.round(wd / 0.75)), prof = new Float32Array(NA * NRr);
      for (let a = 0; a < NA; a++) {
        const t = 2 * Math.PI * a / NA, ux = Math.cos(t), uy = Math.sin(t);
        for (let j = 0; j < NRr; j++) {
          const rr = rLo + j * dr; let d0 = 0, d1 = 0, d2 = 0;
          for (let k = 1; k <= ns; k++) { const ri = rr - k * wd / ns, ro = rr + k * wd / ns, xi = start.cx + ux * ri, yi = start.cy + uy * ri, xo = start.cx + ux * ro, yo = start.cy + uy * ro;
            d0 += samp(chs[0], xo, yo) - samp(chs[0], xi, yi); d1 += samp(chs[1], xo, yo) - samp(chs[1], xi, yi); d2 += samp(chs[2], xo, yo) - samp(chs[2], xi, yi); }
          prof[a * NRr + j] = Math.hypot(d0, d1, d2) / ns;
        }
      }
      // where a candidate outline crosses each ray from the start point
      const support = Q => {
        const rg = coneRing(Q.ax, Q.ay, Q.al, cam, 144); if (!rg) return -1;
        const pol = new Float32Array(NA).fill(-1);
        for (const p of rg.pts) { const dx = p[0] - start.cx, dy = p[1] - start.cy, a = Math.round(((Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1) * NA) % NA; pol[a] = Math.hypot(dx, dy); }
        let S = 0; for (let a = 0; a < NA; a++) { if (pol[a] < 0) continue; const j = (pol[a] - rLo) / dr; if (j < 1 || j > NRr - 2) continue; const j0 = Math.floor(j), fr = j - j0; S += prof[a * NRr + j0] * (1 - fr) + prof[a * NRr + j0 + 1] * fr; }
        return S;
      };
      let best = { ...P, S: support(P) };
      const kLo = o.kLo || 0.75, kHi = o.kHi || 1.3, dd = kHi > 1.4 ? 0.3 : 0.16;
      for (let dx = -dd; dx <= dd + 1e-4; dx += 0.04) for (let dy = -dd; dy <= dd + 1e-4; dy += 0.04) for (let ks = kLo; ks <= kHi + 1e-4; ks *= 1.04) {
        const Q = { ax: P.ax + dx * r0, ay: P.ay + dy * r0, al: Math.atan(Math.tan(P.al) * ks) }, S = support(Q); if (S > best.S) best = { ...Q, S };
      }
      for (let rep = 0; rep < 2; rep++) { const st = rep ? 0.006 : 0.015, B0 = best;
        for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) for (let dk = -3; dk <= 3; dk++) {
          const Q = { ax: B0.ax + dx * st * r0, ay: B0.ay + dy * st * r0, al: Math.atan(Math.tan(B0.al) * (1 + dk * st)) }, S = support(Q); if (S > best.S) best = { ...Q, S }; } }
      P = { ax: best.ax, ay: best.ay, al: best.al };
    }
    const bands = o.bands || (o.hough === false ? [0.25, 0.14, 0.05, 0.03] : [0.05, 0.03]), step = 0.25;
    let edges = null, ring = null, quality = 0, resid = 0;
    for (let it = 0; it < bands.length; it++) {
      ring = coneRing(P.ax, P.ay, P.al, cam, N); if (!ring) return null;
      const rr = Math.hypot(ring.pts[0][0] - ring.cx, ring.pts[0][1] - ring.cy), band = Math.max(2, bands[it] * start.r);
      edges = [];
      for (let i = 0; i < N; i++) {
        const [px, py] = ring.pts[i], [nx, ny] = ring.nrm[i]; const prof = [], coarse = bands[it] >= 0.1;
        // wide band: how different the colour is just inside and just outside (averaged over 6 % of the radius, so the
        // scratches and dark patches on a ball do not count); narrow band: the sharpest change, for the exact edge
        if (coarse) {
          const wd = Math.max(2, 0.06 * start.r), ns = Math.max(3, Math.round(wd / 0.75));
          for (let s = -band; s <= band + 1e-9; s += step) {
            let d0 = 0, d1 = 0, d2 = 0;
            for (let k = 1; k <= ns; k++) { const si = s - k * wd / ns, so = s + k * wd / ns, xi = px + nx * si, yi = py + ny * si, xo = px + nx * so, yo = py + ny * so;
              d0 += samp(chs[0], xo, yo) - samp(chs[0], xi, yi); d1 += samp(chs[1], xo, yo) - samp(chs[1], xi, yi); d2 += samp(chs[2], xo, yo) - samp(chs[2], xi, yi); }
            prof.push(Math.hypot(d0, d1, d2) / ns);
          }
        } else for (let s = -band; s <= band + 1e-9; s += step) prof.push(across(px + nx * s, py + ny * s, nx, ny));
        let mx = 0, k = -1; prof.forEach((v, j) => { if (v > mx) { mx = v; k = j; } });
        if (mx < (o.minEdge || 2) || k < 1 || k >= prof.length - 1) { edges.push(null); continue; }
        const a = prof[k - 1], b = prof[k], c = prof[k + 1], den = a - 2 * b + c, d = den < 0 ? 0.5 * (a - c) / den : 0;
        const s = -band + (k + d) * step;
        // which side is darker (the inside of a dark ball, or of a bright one)
        const Lin = lum(px + nx * (s - 3 * sm - 1.5), py + ny * (s - 3 * sm - 1.5)), Lout = lum(px + nx * (s + 3 * sm + 1.5), py + ny * (s + 3 * sm + 1.5));
        edges.push({ i, s, x: px + nx * s, y: py + ny * s, wgt: b, Lin, Lout });
      }
      const good = edges.filter(Boolean); if (good.length < N * 0.3) return null;
      // robust fit of the three numbers (Gauss-Newton, Tukey weights)
      for (let gn = 0; gn < 6; gn++) {
        const base = coneRing(P.ax, P.ay, P.al, cam, N); if (!base) return null;
        const res = good.map(e => (e.x - base.pts[e.i][0]) * base.nrm[e.i][0] + (e.y - base.pts[e.i][1]) * base.nrm[e.i][1]);
        const abs = res.map(Math.abs).sort((a, b) => a - b), mad = abs[abs.length >> 1] * 1.4826, cT = Math.max(0.6, 3 * mad);
        const wts = res.map((r, k) => { const u = r / cT; return Math.abs(u) < 1 ? (1 - u * u) * (1 - u * u) : 0; });
        const dP = [0.25, 0.25, 0.25 / cam.f * Math.cos(P.al)], J = [];
        for (let k = 0; k < 3; k++) {
          const Q = { ...P }; if (k === 0) Q.ax += dP[0]; else if (k === 1) Q.ay += dP[1]; else Q.al += dP[2];
          const rg = coneRing(Q.ax, Q.ay, Q.al, cam, N); if (!rg) return null;
          J.push(good.map((e, m) => (((e.x - rg.pts[e.i][0]) * rg.nrm[e.i][0] + (e.y - rg.pts[e.i][1]) * rg.nrm[e.i][1]) - res[m]) / dP[k]));
        }
        const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bb = [0, 0, 0];
        good.forEach((e, m) => { const wt = wts[m]; for (let a = 0; a < 3; a++) { bb[a] -= wt * J[a][m] * res[m]; for (let b = 0; b < 3; b++) A[a][b] += wt * J[a][m] * J[b][m]; } });
        const x = solve3(A, bb); if (!x) break;
        P = { ax: P.ax + x[0], ay: P.ay + x[1], al: Math.max(1e-4, P.al + x[2]) };
        if (Math.abs(x[0]) + Math.abs(x[1]) < 0.01 && Math.abs(x[2]) * cam.f < 0.01) break;
      }
      const fin = coneRing(P.ax, P.ay, P.al, cam, N);
      const res = good.map(e => (e.x - fin.pts[e.i][0]) * fin.nrm[e.i][0] + (e.y - fin.pts[e.i][1]) * fin.nrm[e.i][1]);
      const inl = res.filter(r => Math.abs(r) < Math.max(1, 0.012 * start.r)).length;
      quality = inl / N; resid = Math.sqrt(res.reduce((s, r) => s + (Math.abs(r) < 3 ? r * r : 9), 0) / res.length);
    }
    const fin = coneRing(P.ax, P.ay, P.al, cam, N);
    const rad = fin.pts.map(p => Math.hypot(p[0] - fin.cx, p[1] - fin.cy)), rMin = Math.min(...rad), rMax = Math.max(...rad);
    return { ax: P.ax, ay: P.ay, al: P.al, a: fin.a, sinA: Math.sin(P.al), cx: fin.cx, cy: fin.cy, r: Math.sqrt(rMin * rMax), rMin, rMax, pts: fin.pts.map(p => ({ x: p[0], y: p[1] })), edges, quality, resid };
  }
  function solve3(A, b) {
    const M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < 3; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let k2 = c; k2 < 4; k2++) M[r][k2] -= k * M[c][k2]; } }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  }


  // ---- the exact outline of a ball, as the camera saw it (blur-proof) ----
  // Along N rays from the middle of the ball the colour is projected onto the line from the ball's own colour B to the
  // ground's colour G:  p = (c - B)·(G - B) / |G - B|²,  so p = 0 on the ball and p = 1 on the ground. The outline is the
  // steepest point of the rise of p from the ball to the ground. Blur spreads the rise over a few pixels but does not move
  // its steepest point (for a symmetric blur, the steepest point is the half-way point), so the outline is found to a
  // fraction of a pixel even in a blurred picture. The rise is taken, not a fall: a steel ball's dark rim makes a fall
  // from its bright middle that is not the edge. Of the clear rises along a ray, the outermost sharp one is the ball's
  // edge; rays that end in a shadow give points outside the ball, which the robust fit below leaves out.
  function samp3(img) {
    const { w, h, ch } = img;
    return (x, y, out) => {
      if (!(x >= 0 && y >= 0 && x < w - 1.001 && y < h - 1.001)) return false;
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
      for (let k = 0; k < 3; k++) { const C = ch[k]; out[k] = C[i] * a + C[i + 1] * b + C[i + w] * c + C[i + w + 1] * d; }
      return true;
    };
  }
  function medianOf(A) { if (!A.length) return NaN; const B = A.slice().sort((a, b) => a - b); return B[B.length >> 1]; }
  function refColours(img, cx, cy, r) {
    const at = samp3(img), c = [0, 0, 0], g = [[], [], []], b = [[], [], []];
    for (let k = 0; k < 96; k++) { const t = 2 * Math.PI * k / 96, cs = Math.cos(t), sn = Math.sin(t);
      for (const f of [1.6, 1.75, 1.9]) if (at(cx + f * r * cs, cy + f * r * sn, c)) for (let j = 0; j < 3; j++) g[j].push(c[j]);
      // the ball's colour is taken from its rim, just inside the edge: that is what the edge separates from the ground (the
      // middle of a steel ball can be as bright as grey gravel, while its rim is darker)
      for (const f of [0.72, 0.8, 0.88]) if (at(cx + f * r * cs, cy + f * r * sn, c)) for (let j = 0; j < 3; j++) b[j].push(c[j]); }
    if (g[0].length < 40 || b[0].length < 40) return null;
    return { G: g.map(medianOf), B: b.map(medianOf) };
  }
  // one ray: where p rises from the ball's level to the ground's. win: [s0, s1] along the ray (pixels from cx, cy)
  function rayEdge(at, cx, cy, t, s0, s1, ref, r, strict, all) {
    const cs = Math.cos(t), sn = Math.sin(t), ds = Math.max(0.2, r / 260), n = Math.floor((s1 - s0) / ds) + 1;
    if (n < 8) return null;
    const off = Math.min(2, Math.max(0.6, r / 60)), c = [0, 0, 0], u = ref.u, nu2 = ref.nu2, B = ref.B, p = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const s = s0 + j * ds; let v = 0, m = 0;
      for (const o of [-off, 0, off]) if (at(cx + s * cs - o * sn, cy + s * sn + o * cs, c)) { v += ((c[0] - B[0]) * u[0] + (c[1] - B[1]) * u[1] + (c[2] - B[2]) * u[2]) / nu2; m++; }
      p[j] = m ? v / m : NaN;
    }
    for (let j = 0; j < n; j++) if (Number.isNaN(p[j])) p[j] = j ? p[j - 1] : 0;
    // smooth a little (Gaussian) and differentiate
    const sg = Math.max(0.7, 0.01 * r) / ds, R = Math.ceil(2.5 * sg), ker = []; let ks = 0;
    for (let i = -R; i <= R; i++) { const v = Math.exp(-i * i / (2 * sg * sg)); ker.push(v); ks += v; }
    const q = new Float32Array(n);
    for (let j = 0; j < n; j++) { let v = 0; for (let i = -R; i <= R; i++) v += ker[i + R] * p[Math.min(n - 1, Math.max(0, j + i))]; q[j] = v / ks; }
    const d = new Float32Array(n); for (let j = 1; j < n - 1; j++) d[j] = (q[j + 1] - q[j - 1]) / 2;
    const wv = Math.max(1.5, 0.03 * r) / ds, inA = Math.round(0.2 * r / ds), outB = Math.round(0.12 * r / ds);
    const mean = (a, b) => { a = Math.max(0, Math.round(a)); b = Math.min(n - 1, Math.round(b)); let v = 0, m = 0; for (let j = a; j <= b; j++) { v += q[j]; m++; } return m ? v / m : NaN; };
    const cand = [];
    for (let j = 2; j < n - 2; j++) {
      if (!(d[j] > 0 && d[j] >= d[j - 1] && d[j] > d[j + 1])) continue;
      const pin = mean(j - inA, j - wv), pout = mean(j + wv, j + Math.max(wv + 2, outB));
      if (Number.isNaN(pin) || Number.isNaN(pout)) continue;
      const jump = pout - pin;
      if (jump < (strict ? 0.3 : 0.2) || pout < (strict ? 0.45 : 0.35) || pin > (strict ? 0.5 : 0.6)) continue;
      cand.push({ j, d: d[j], pin, pout, jump });
    }
    if (!cand.length) return null;
    const dm = Math.max(...cand.map(c => c.d));
    const mk = pick => {
      const j = pick.j, den = d[j - 1] - 2 * d[j] + d[j + 1], dl = den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (d[j - 1] - d[j + 1]) / den)) : 0, s = s0 + (j + dl) * ds;
      // how much like the ground the outside is, close to the edge (a shadow or the dark gap under the ball is not)
      const near = mean(j + wv, j + wv + Math.max(2, 0.06 * r / ds));
      return { x: cx + s * cs, y: cy + s * sn, s, t, w: pick.d * ds * pick.jump, pin: pick.pin, pout: pick.pout, near, sharp: pick.d * ds * r };
    };
    const strong = cand.filter(c => c.d >= 0.25 * dm).sort((a, b) => b.j - a.j);
    // all clear rises (outermost first) when asked; otherwise the outermost sharp one
    if (all) return strong.map(mk);
    return mk(cand.filter(c => c.d >= 0.5 * dm).sort((a, b) => b.j - a.j)[0]);
  }
  // ellipse through points, robust (Tukey weights): centre, mean radius R, and the stretch e along angle phi
  // (semi-axes R(1 + e), R(1 - e)); the residual is the distance from the ellipse along the line to its centre
  function solveN(A, b) {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let k2 = c; k2 <= n; k2++) M[r][k2] -= k * M[c][k2]; } }
    return M.map((r, i) => r[n] / r[i]);
  }
  function ellRad(P, x, y) {
    const dx = x - P[0], dy = y - P[1], rho = Math.hypot(dx, dy), ex = P[3], ey = P[4], e = Math.hypot(ex, ey), ph = 0.5 * Math.atan2(ey, ex);
    const a = P[2] * (1 + e), b = P[2] * (1 - e), t = Math.atan2(dy, dx) - ph, ct = Math.cos(t), st = Math.sin(t);
    return rho - a * b / Math.sqrt(b * b * ct * ct + a * a * st * st);
  }
  function fitEll(pts, P0, free) {
    let P = P0.slice(), sig = null;
    const np = free ? 5 : 3;
    for (let it = 0; it < 14; it++) {
      const e = pts.map(p => ellRad(P, p.x, p.y)), ae = e.map(Math.abs).sort((a, b) => a - b);
      const s = Math.max(0.12, 1.4826 * ae[ae.length >> 1]); sig = s;
      const c = 4.685 * s, W = e.map((v, i) => { const u = v / c; return Math.abs(u) < 1 ? (1 - u * u) ** 2 * (pts[i].w || 1) : 0; });
      const A = Array.from({ length: np }, () => new Array(np).fill(0)), g = new Array(np).fill(0), hstep = [0.01, 0.01, 0.01, 1e-4, 1e-4];
      for (let i = 0; i < pts.length; i++) {
        if (!W[i]) continue;
        const J = [];
        for (let k = 0; k < np; k++) { const Q = P.slice(); Q[k] += hstep[k]; J.push((ellRad(Q, pts[i].x, pts[i].y) - e[i]) / hstep[k]); }
        for (let a = 0; a < np; a++) { g[a] += W[i] * J[a] * e[i]; for (let b = 0; b < np; b++) A[a][b] += W[i] * J[a] * J[b]; }
      }
      for (let k = 0; k < np; k++) A[k][k] *= 1.0001;
      const dP = solveN(A, g.map(v => -v)); if (!dP) break;
      let mv = 0; for (let k = 0; k < np; k++) { P[k] += dP[k]; mv = Math.max(mv, Math.abs(dP[k]) / (k < 3 ? 1 : 0.01)); }
      if (Math.hypot(P[3], P[4]) > 0.35) { const k = 0.35 / Math.hypot(P[3], P[4]); P[3] *= k; P[4] *= k; }
      if (mv < 0.002 && it > 3) break;
    }
    const e = pts.map(p => ellRad(P, p.x, p.y));
    return { P, e, sig };
  }
  // The ellipse that most edge points lie on, to a fraction of a pixel (RANSAC): ellipses through five points from
  // different parts of the outline are tried, and the one with the most points within tol of it wins. A run of points
  // along a shadow touching the ball, or along a tile joint, lies off every ellipse of the ball and loses.
  function conic5(Q) {   // x² + Bxy + Cy² + Dx + Ey + F = 0 through five points
    const A = Q.map(p => [p.x * p.y, p.y * p.y, p.x, p.y, 1]), b = Q.map(p => -p.x * p.x), s = solveN(A, b);
    return s && s[1] - s[0] * s[0] / 4 > 0 ? s : null;
  }
  function conicParams(c, x0, y0, sc) {  // conic in normalised coordinates -> [cx, cy, R, ex, ey] in pixels
    const [B, C, D, E, F] = c, det = C - B * B / 4, ux = (B * E / 2 - C * D) / (2 * det), uy = (B * D / 2 - E) / (2 * det);
    const Q0 = ux * ux + B * ux * uy + C * uy * uy + D * ux + E * uy + F; if (!(Q0 < 0)) return null;
    const tr = 1 + C, dd = Math.sqrt(Math.max(0, (1 - C) * (1 - C) + B * B)), l1 = (tr - dd) / 2, l2 = (tr + dd) / 2;
    if (!(l1 > 0)) return null;
    const a = Math.sqrt(-Q0 / l1), bq = Math.sqrt(-Q0 / l2), ph = 0.5 * Math.atan2(B, 1 - C) + Math.PI / 2;
    const R = (a + bq) / 2 * sc, e = (a - bq) / (a + bq);
    return [x0 + ux * sc, y0 + uy * sc, R, e * Math.cos(2 * ph), e * Math.sin(2 * ph)];
  }
  // rays: [[candidate points of ray 0], [of ray 1], ...]; one candidate per ray at most is on the ball's outline
  function ransacEll(rays, P0, tol, iters) {
    rays = rays.filter(L => L.length); const n = rays.length; if (n < 12) return null;
    const x0 = P0[0], y0 = P0[1], sc = P0[2]; let seed = 12345;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let best = null, bestS = -1;
    for (let it = 0; it < (iters || 400); it++) {
      const off = rnd(), pick = [];
      for (let k = 0; k < 5; k++) { const L = rays[Math.min(n - 1, Math.floor(((k + off + 0.6 * (rnd() - 0.5)) / 5 % 1 + 1) % 1 * n))]; pick.push(L[Math.floor(rnd() * L.length)]); }
      const c = conic5(pick.map(p => ({ x: (p.x - x0) / sc, y: (p.y - y0) / sc }))); if (!c) continue;
      const P = conicParams(c, x0, y0, sc); if (!P || P[2] < 0.6 * sc || P[2] > 1.5 * sc || Math.hypot(P[3], P[4]) > 0.3) continue;
      let S = 0; for (const L of rays) { for (const p of L) if (Math.abs(ellRad(P, p.x, p.y)) < tol) { S++; break; } }
      if (S > bestS) { bestS = S; best = P; }
    }
    return best && { P: best, count: bestS, n };
  }
  // img: crop { w, h, ch }, start { cx, cy, r } in the crop. Returns the outline as a free ellipse plus its points.
  function silhouette(img, start, o = {}) {
    const N = o.N || 256, r = start.r, at = samp3(img);
    let cx = start.cx, cy = start.cy;
    const ref = refColours(img, cx, cy, r); if (!ref) return null;
    const u = ref.G.map((g, k) => g - ref.B[k]), nu2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    if (Math.sqrt(nu2) < (o.minContrast || 14)) return null;
    Object.assign(ref, { u, nu2 });
    const lo = o.lo || 0.62, hi = o.hi || 1.42;
    let pts = [];
    for (let k = 0; k < N; k++) { const e = rayEdge(at, cx, cy, 2 * Math.PI * k / N, lo * r, hi * r, ref, r, true); if (e) pts.push(e); }
    if (pts.length < 0.3 * N) return null;
    // first a circle (robust: a shadow touching one side gives a run of points well outside the ball, which a circle,
    // unlike a free ellipse, cannot bend to follow), then passes close to the curve found
    let F = fitEll(pts, [cx, cy, medianOf(pts.map(p => p.s)), 0, 0], false);
    // the ball's and the ground's colours again, from the circle found (a better middle and size than the start)
    { const r2 = refColours(img, F.P[0], F.P[1], F.P[2]); if (r2) { const u2 = r2.G.map((g, k) => g - r2.B[k]), n2 = u2[0] * u2[0] + u2[1] * u2[1] + u2[2] * u2[2]; if (Math.sqrt(n2) >= (o.minContrast || 14)) Object.assign(ref, r2, { u: u2, nu2: n2 }); } }
    const clean = p => p.near >= 0.8 && p.pin <= 0.3, fair = p => p.near >= 0.65 && p.pin <= 0.45;
    let lastRays = null;
    for (let pass = 0; pass < 3; pass++) {
      // the band around the curve: wide enough for a ball stretched by a wide lens (up to 1.25 : 1) around the circle
      // of the first pass, then close. Every clear rise in the band is kept: one of them is the ball's edge.
      const P = F.P, band = pass === 0 ? Math.max(3, 0.12 * P[2]) : Math.max(2.5, 0.05 * P[2]), rays = [];
      for (let k = 0; k < N; k++) {
        const t = 2 * Math.PI * k / N, Re = P[2] - ellRad(P, P[0] + P[2] * Math.cos(t), P[1] + P[2] * Math.sin(t));
        const L = rayEdge(at, P[0], P[1], t, Math.max(0.3 * r, Re - band), Re + band, ref, r, false, true); rays.push(L || []);
      }
      if (rays.filter(L => L.length).length < 0.3 * N) break;
      // the clean part of the outline: where the outside right next to the edge is the ground itself (not a shadow, not
      // the dark gap under the ball on the side facing the middle of the picture) and the inside is the ball (not a
      // bright reflection of the ground on its rim). Those parts give edges a pixel or two off.
      const angCov = R2 => R2.filter(L => L.length).length / N;
      let use = rays.map(L => L.filter(clean));
      if (angCov(use) < 0.45) use = rays.map(L => L.filter(fair));
      if (angCov(use) < 0.45) use = rays;
      const rs = ransacEll(use, F.P, Math.max(0.6, 0.009 * F.P[2]), 400);
      const P2 = rs && rs.count >= 0.35 * rs.n ? rs.P : F.P, tol2 = rs ? Math.max(1.2, 0.02 * F.P[2]) : band;
      // on each ray the rise closest to that ellipse
      const keep = [];
      use.forEach(L => { let b = null, bd = tol2; L.forEach(p => { const e = Math.abs(ellRad(P2, p.x, p.y)); if (e < bd) { bd = e; b = p; } }); if (b) keep.push(b); });
      if (keep.length < 24) break;
      F = fitEll(keep, P2, true); pts = keep; lastRays = use;
    }
    // points kept: the clean ones, less those far from the ellipse (the ellipse itself is only a guide where the clean part
    // of the outline is short: the cone of the sphere, fitted later with the camera's focal length, is the real shape)
    const P = F.P, sig = F.sig, inl = pts.filter((p, i) => Math.abs(F.e[i]) < Math.max(4 * sig, 2.5));
    const bins = new Array(36).fill(0); inl.forEach(p => { bins[Math.floor(((Math.atan2(p.y - P[1], p.x - P[0]) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 36) % 36] = 1; });
    const cov = bins.reduce((a, b) => a + b, 0) / 36, rms = Math.sqrt(inl.reduce((s, p) => s + ellRad(P, p.x, p.y) ** 2, 0) / Math.max(1, inl.length));
    const e = Math.hypot(P[3], P[4]), phi = 0.5 * Math.atan2(P[4], P[3]);
    return { cx: P[0], cy: P[1], R: P[2], a: P[2] * (1 + e), b: P[2] * (1 - e), phi, e, r: P[2] * Math.sqrt(1 - e * e), pts: inl.map(p => ({ x: p.x, y: p.y, w: p.w, near: p.near, pin: p.pin })), all: o.debug ? pts.map((p, i) => ({ x: p.x, y: p.y, near: p.near, pin: p.pin, pout: p.pout, e: F.e[i] })) : undefined, rays: lastRays && lastRays.map(L => L.map(p => ({ x: p.x, y: p.y }))), n: pts.length, inl: inl.length / N, cov, rms, sig,
      contrast: Math.sqrt(nu2), G: ref.G, B: ref.B, sharp: medianOf(inl.map(p => p.sharp)) };
  }
  // ---- the camera's focal length from the balls themselves ----
  // A sphere's outline is the cut of a cone (its tip at the lens) by the picture: the farther the ball is from the middle
  // of the picture, the more it is stretched along the line to the middle, by 1 / cos θ. How much it is stretched, for its
  // place in the picture, depends on f: a short lens stretches more. So f is the value for which cones fit the outlines of
  // all balls best. For one value of f each ball's cone (direction and angle) is fitted to its points by Gauss-Newton on
  // the distance of each point from the cone's outline (a conic: (q·a)² = cos²α |q|², q the ray of the point).
  function coneDist(ax, ay, al, f, u0, v0, x, y) {
    const a0 = (ax - u0) / f, a1 = (ay - v0) / f, m = Math.hypot(a0, a1, 1), A = [a0 / m, a1 / m, 1 / m], c2 = Math.cos(al) ** 2;
    const q = [(x - u0) / f, (y - v0) / f, 1], qa = q[0] * A[0] + q[1] * A[1] + q[2] * A[2], qq = q[0] * q[0] + q[1] * q[1] + 1;
    const Q = qa * qa - c2 * qq, gx = (2 * qa * A[0] - 2 * c2 * q[0]) / f, gy = (2 * qa * A[1] - 2 * c2 * q[1]) / f;
    return -Q / (Math.hypot(gx, gy) || 1e-12);   // positive outside
  }
  function coneFitPts(pts, f, u0, v0, start) {
    // start: the axis point at the outline's middle, α from the outline's width across (f·tan α / cos θ)
    const th = Math.atan(Math.hypot(start.cx - u0, start.cy - v0) / f), rb = start.b || start.r;
    let P = [start.cx, start.cy, Math.atan(rb * Math.cos(th) / f)], sig = 1, lam = 1e-3;
    const evalE = Q => pts.map(p => coneDist(Q[0], Q[1], Q[2], f, u0, v0, p.x, p.y));
    let e = evalE(P);
    const robCost = (E, c) => E.reduce((t, v) => { const u = v / c; return t + (Math.abs(u) < 1 ? 1 - (1 - u * u) ** 3 : 1); }, 0);
    for (let it = 0; it < 20; it++) {
      const ae = e.map(Math.abs).sort((a, b) => a - b);
      sig = Math.max(0.1, 1.4826 * ae[ae.length >> 1]);
      const c = it < 4 ? Math.max(8, 4.685 * sig) : Math.max(1.2, 4.685 * sig);
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], g = [0, 0, 0], hs = [0.01, 0.01, 1e-6];
      for (let i = 0; i < pts.length; i++) {
        const uu = e[i] / c; if (Math.abs(uu) >= 1) continue; const W = (1 - uu * uu) ** 2;
        const J = [0, 1, 2].map(k => { const Q = P.slice(); Q[k] += hs[k]; return (coneDist(Q[0], Q[1], Q[2], f, u0, v0, pts[i].x, pts[i].y) - e[i]) / hs[k]; });
        for (let a = 0; a < 3; a++) { g[a] += W * J[a] * e[i]; for (let b = 0; b < 3; b++) A[a][b] += W * J[a] * J[b]; }
      }
      let done = false;
      for (let tries = 0; tries < 6; tries++) {
        const Al = A.map((r, a) => r.map((v, b) => a === b ? v * (1 + lam) : v)), d = solveN(Al, g.map(v => -v));
        if (!d) { lam *= 10; continue; }
        const Q = P.map((v, k) => v + d[k]), e2 = evalE(Q);
        if (robCost(e2, c) <= robCost(e, c)) { P = Q; e = e2; lam = Math.max(1e-6, lam / 5); done = Math.abs(d[0]) + Math.abs(d[1]) < 0.002 && Math.abs(d[2]) < 1e-7; break; }
        lam *= 10;
      }
      if (done && it > 5) break;
    }
    // robust cost with a fixed scale (2 pixels) so that costs at different f compare
    return { P, e, cost: e.reduce((t, v) => t + Math.min(v * v, 4), 0), sig };
  }
  // With the focal length known, the outline of each ball is chosen again: of the rises found along each ray, the ones
  // that lie on one sphere's cone (RANSAC: cones through three rays at a time, the cone with the most rays within tol
  // wins). A sphere's outline has only three free numbers once f is known (direction and size), so it cannot bend to
  // take in a shadow or a joint touching the ball, as a free ellipse (five numbers) can.
  function coneRansac(rays, f, u0, v0, o = {}) {
    const R = rays.map((L, k) => L.map(p => { const x = (p.x - u0) / f, y = (p.y - v0) / f, m = Math.hypot(x, y, 1); return { p, q: [x / m, y / m, 1 / m], k }; })).filter(L => L.length);
    const n = R.length; if (n < 20) return null;
    const tol = o.tol || 0.8; let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const toP = w => { const m = Math.hypot(w[0], w[1], w[2]), cosA = 1 / m; if (!(cosA < 1) || !(w[2] > 0)) return null; const a = w.map(v => v / m); return [u0 + f * a[0] / a[2], v0 + f * a[1] / a[2], Math.acos(cosA)]; };
    let best = null, bestS = -1;
    for (let it = 0; it < (o.iters || 300); it++) {
      const off = rnd(), sm = [];
      for (let k = 0; k < 3; k++) { const L = R[Math.min(n - 1, Math.floor(((k + off + 0.5 * (rnd() - 0.5)) / 3 % 1 + 1) % 1 * n))]; sm.push(L[Math.floor(rnd() * L.length)].q); }
      const w = solve3(sm, [1, 1, 1]); if (!w) continue;
      const P = toP(w); if (!P || P[2] <= 0 || P[2] > 0.6 || (o.r && (Math.hypot(P[0] - o.cx, P[1] - o.cy) > 0.4 * o.r))) continue;
      let S = 0; for (const L of R) { for (const c of L) if (Math.abs(coneDist(P[0], P[1], P[2], f, u0, v0, c.p.x, c.p.y)) < tol) { S++; break; } }
      if (S > bestS) { bestS = S; best = P; }
    }
    if (!best || bestS < 0.3 * n) return null;
    let pts = [];
    R.forEach(L => { let b = null, bd = 2.5 * tol; L.forEach(c => { const e = Math.abs(coneDist(best[0], best[1], best[2], f, u0, v0, c.p.x, c.p.y)); if (e < bd) { bd = e; b = c.p; } }); if (b) pts.push(b); });
    const fit = coneFitPts(pts, f, u0, v0, { cx: best[0], cy: best[1], r: f * Math.tan(best[2]) });
    const keep = pts.filter((p, i) => Math.abs(fit.e[i]) < Math.max(3 * fit.sig, 0.5 * tol));
    const rms = Math.sqrt(keep.reduce((t, p) => t + coneDist(fit.P[0], fit.P[1], fit.P[2], f, u0, v0, p.x, p.y) ** 2, 0) / Math.max(1, keep.length));
    return { pts: keep, P: fit.P, count: bestS, n, cov: keep.length / rays.length, rms };
  }
  // objs: [{ pts (image pixels), cx, cy, r }], W, H: picture size; returns { fr, sd, n } (f = fr · max(W, H)) or null
  function focalFromSpheres(objs, W, H, o = {}) {
    // only outlines that are clean (their points lie on a smooth curve to a fraction of a pixel): a ball half in shadow
    // gives points off the true edge, which would pull f
    const u0 = W / 2, v0 = H / 2, L = Math.max(W, H), use = objs.filter(b => b.pts && b.pts.length >= 40 && !(b.rms > 0.0065 * b.r));
    if (use.length < 2) return null;
    // only balls well away from the middle carry information about f
    const lever = use.reduce((s, b) => s + (Math.hypot(b.cx - u0, b.cy - v0) / L) ** 2, 0);
    if (lever < 0.02) return null;
    // per object too: the f each outline alone prefers. Outlines that agree on f make a trustworthy answer; outlines
    // that disagree (a shadow or the light bending one of them) do not, however small the spread found from all together.
    const per = use.map(() => ({ c: Infinity, fr: 0 }));
    const cost = fr => use.reduce((s, b, i) => { const c = coneFitPts(b.pts, fr * L, u0, v0, b).cost; if (c < per[i].c) per[i] = { c, fr }; return s + c * (b.wt || 1); }, 0);
    const grid = []; for (let fr = o.lo || 0.3; fr <= (o.hi || 1.4) + 1e-9; fr *= 1.06) grid.push([fr, cost(fr)]);
    // spread of the objects' own answers (log f), from those well away from the middle of the picture
    const far = use.map((b, i) => ({ fr: per[i].fr, lev: Math.hypot(b.cx - u0, b.cy - v0) / L })).filter(x => x.lev > 0.12 && x.fr > (o.lo || 0.3) * 1.01 && x.fr < (o.hi || 1.4) * 0.99);
    const lg = far.map(x => Math.log(x.fr)), lm = lg.reduce((a, v) => a + v, 0) / Math.max(1, lg.length);
    const spread = lg.length >= 2 ? Math.sqrt(lg.reduce((a, v) => a + (v - lm) ** 2, 0) / (lg.length - 1)) : Infinity;
    let k = 0; grid.forEach((g, i) => { if (g[1] < grid[k][1]) k = i; });
    if (k === 0 || k === grid.length - 1) return { fr: grid[k][0], sd: Infinity, edge: true, grid, per: per.map(x => x.fr), spread };
    // parabola through the three values around the least cost (in log f)
    const [x0, y0] = [Math.log(grid[k - 1][0]), grid[k - 1][1]], [x1, y1] = [Math.log(grid[k][0]), grid[k][1]], [x2, y2] = [Math.log(grid[k + 1][0]), grid[k + 1][1]];
    const h = x1 - x0, A = (y0 - 2 * y1 + y2) / (2 * h * h), Bc = (y2 - y0) / (2 * h), xm = A > 0 ? x1 - Bc / (2 * A) : x1, fr = Math.exp(xm);
    const n = use.reduce((s, b) => s + b.pts.length, 0), cmin = cost(fr), s2 = cmin / Math.max(1, n - 3 * use.length - 1);
    // χ² rises by 1 at one standard deviation: A (Δ ln f)² = s2
    const sd = A > 0 ? Math.sqrt(s2 / A) : Infinity;
    return { fr, sd, n, s2, grid, per: per.map(x => x.fr), spread, nFar: far.length };
  }
  // ---------- boules by their round edge (sand, gravel, grass, tiles; sun or shade) ----------
  // A boule seen from above is a circle of the size the jack gives (Db / Dj times the jack); stones are smaller, shoes and
  // shadows bigger and not round. Edges are taken from brightness and from two colour differences (red - green and
  // yellow - blue: a steel ball reflects the sky, so it is bluer than sand even where it is as bright), so a ball is seen
  // when its brightness is close to the ground's. Every edge votes for the centres of circles of the expected size along
  // its direction; each strong vote is then checked ray by ray around it.
  const EW = [1, 0.8, 0.8];
  function edgePrep(D, R) {
    const key = Math.round(R * 4);
    if (D.EG && D.egKey === key) return D;
    const { w, h } = D, n = w * h, d = D.rgb, s = Math.max(0.7, R / 22);
    const C0 = new Float32Array(n), C1 = new Float32Array(n), C2 = new Float32Array(n);
    for (let i = 0; i < n; i++) { const r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2]; C0[i] = 0.299 * r + 0.587 * g + 0.114 * b; C1[i] = r - g; C2[i] = (r + g) / 2 - b; }
    const gx = [], gy = [];
    for (const C of [C0, C1, C2]) {
      const S = gauss(C, w, h, s), X = new Float32Array(n), Y = new Float32Array(n);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; X[i] = (S[i + 1] - S[i - 1]) / 2; Y[i] = (S[i + w] - S[i - w]) / 2; }
      gx.push(X); gy.push(Y);
    }
    const M = new Float32Array(n), UX = new Float32Array(n), UY = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let a = 0, b = 0, c = 0;
      for (let k = 0; k < 3; k++) { const p = EW[k] * gx[k][i], q = EW[k] * gy[k][i]; a += p * p; b += p * q; c += q * q; }
      const m = (a + c) / 2, e = Math.sqrt(((a - c) / 2) ** 2 + b * b), l1 = m + e;
      M[i] = Math.sqrt(l1);
      // direction of the strongest change: the eigenvector of the structure tensor for its larger eigenvalue
      let ex = b, ey = l1 - a; if (Math.abs(ex) + Math.abs(ey) < 1e-9) { ex = l1 - c; ey = b; } if (Math.abs(ex) + Math.abs(ey) < 1e-9) { ex = 1; ey = 0; }
      const nn = Math.sqrt(ex * ex + ey * ey); UX[i] = ex / nn; UY[i] = ey / nn;
    }
    D.EG = { gx, gy, M, UX, UY, s }; D.egKey = key;
    return D;
  }
  // the edge strength along direction (dx, dy) at (x, y): how much the colour changes in that direction
  function edgeAlong(D, x, y, dx, dy) {
    const E = D.EG; let v = 0;
    for (let k = 0; k < 3; k++) { const p = at(E.gx[k], D, x, y), q = at(E.gy[k], D, x, y); if (isNaN(p)) return NaN; const t = EW[k] * (p * dx + q * dy); v += t * t; }
    return Math.sqrt(v);
  }
  // votes for circle centres; returns the strongest places (x, y, s)
  function circleVotes(D, R, kLo, kHi, maxN) {
    const { w, h } = D, { M, UX, UY } = D.EG, n = w * h, kept = [];
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x, m = M[i]; if (m < 1.5) continue;
      const ox = Math.round(UX[i]), oy = Math.round(UY[i]);
      if (m >= M[i + oy * w + ox] && m > M[i - oy * w - ox]) kept.push(i);
    }
    if (!kept.length) return [];
    const smp = []; for (let j = 0; j < kept.length; j += 7) smp.push(M[kept[j]]); smp.sort((a, b) => a - b);
    const lo = smp[Math.floor(smp.length * 0.35)], cap = smp[Math.floor(smp.length * 0.85)];
    const acc = new Float32Array(n), r0 = kLo * R, r1 = kHi * R;
    for (const i of kept) {
      const m = M[i]; if (m < lo) continue;
      const x = i % w, y = (i - x) / w, ux = UX[i], uy = UY[i], wt = Math.min(1, m / cap);
      for (let r = r0; r <= r1; r += 1) {
        const vw = wt * R / r;
        let X = Math.round(x + ux * r), Y = Math.round(y + uy * r); if (X >= 0 && Y >= 0 && X < w && Y < h) acc[Y * w + X] += vw;
        X = Math.round(x - ux * r); Y = Math.round(y - uy * r); if (X >= 0 && Y >= 0 && X < w && Y < h) acc[Y * w + X] += vw;
      }
    }
    const A = gauss(acc, w, h, Math.max(1, R / 14)), cand = [];
    const vs = []; for (let i = 0; i < n; i += 13) vs.push(A[i]); vs.sort((a, b) => a - b);
    const thr = vs[Math.floor(vs.length * 0.8)]; D.EG.acc = A; D.EG.thr = thr;
    // on coarse ground (gravel, soil, grass) a boule is also a smooth patch: places whose inside is smoother than the ring
    // around them get up to three times their votes (on smooth ground this changes nothing)
    const smooth = D.Tm ? (x, y) => { const c = coarseFast(D, x, y, R); return c > -1e8 ? 1 + 2 * Math.max(0, Math.min(1, c / 0.6)) : 1; } : () => 1;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, v = A[i]; if (v <= thr) continue;
      if (v >= A[i - 1] && v >= A[i + 1] && v >= A[i - w] && v >= A[i + w] && v > A[i - w - 1] && v > A[i + w + 1]) cand.push({ x, y, s: v * smooth(x, y), v });
    }
    cand.sort((a, b) => b.s - a.s);
    const out = [];
    for (const c of cand) { if (out.some(o => Math.hypot(o.x - c.x, o.y - c.y) < 0.35 * R)) continue; out.push(c); if (out.length >= (maxN || 80)) break; }
    return out;
  }
  // Ray check of a circle (or of the ellipse a sphere makes away from the picture's middle, when the camera is given):
  // along N rays the edge strength is sampled; the peaks near the expected edge are collected and a circle (in the
  // picture squeezed by cos θ) is fitted to them by random samples (RANSAC), so stones and shadows touching the ball, and
  // the side where the ball meets its own shadow, do not pull it. Returns how much of the outline is found (frac), the
  // largest gap without an edge (gap, degrees), how strong the edge is against the ray's usual detail (strength),
  // and the spread of the edge points about the fitted outline (rms, as a fraction of r).
  function rayCheck(D, cx, cy, r0, o = {}) {
    const N = o.N || 72, lo = o.lo || 0.8, hi = o.hi || 1.22;
    let u = [1, 0], k = 1;
    if (o.f) { const dx = cx - o.u0, dy = cy - o.v0, dd = Math.hypot(dx, dy); if (dd > 1) u = [dx / dd, dy / dd]; k = Math.cos(Math.atan(dd / o.f)); }
    const v = [-u[1], u[0]], rays = [];
    const sq = (x, y) => { const rx = x - cx, ry = y - cy, a = rx * u[0] + ry * u[1], t = rx * v[0] + ry * v[1]; return [cx + a * k * u[0] + t * v[0], cy + a * k * u[1] + t * v[1]]; };
    for (let j = 0; j < N; j++) {
      const ph = 2 * Math.PI * j / N, ex = Math.cos(ph) / k * u[0] + Math.sin(ph) * v[0], ey = Math.cos(ph) / k * u[1] + Math.sin(ph) * v[1], L = Math.hypot(ex, ey), dx = ex / L, dy = ey / L, R0 = r0 * L;
      const t0 = 0.45 * R0, t1 = 1.6 * R0, st = Math.max(o.step || 0.35, R0 / (o.spr || 80)), g = [];
      for (let t = t0; t <= t1; t += st) g.push(edgeAlong(D, cx + dx * t, cy + dy * t, dx, dy));
      if (g.some(isNaN)) { rays.push(null); continue; }
      const srt = g.slice().sort((a, b) => a - b), noise = Math.max(0.5, srt[srt.length >> 1]), pk = [];
      for (let q = 1; q < g.length - 1; q++) {
        const t = t0 + q * st; if (t < lo * R0 || t > hi * R0) continue;
        if (g[q] >= g[q - 1] && g[q] > g[q + 1]) { const den = g[q - 1] - 2 * g[q] + g[q + 1], off = den < 0 ? 0.5 * (g[q - 1] - g[q + 1]) / den : 0, tt = t + off * st; const P = sq(cx + dx * tt, cy + dy * tt); pk.push({ x: P[0], y: P[1], X: cx + dx * tt, Y: cy + dy * tt, v: g[q] / noise, raw: g[q] }); }
      }
      pk.sort((a, b) => b.v - a.v);
      // in sunshine the side of the ball facing its own shadow has no clear edge (dark ball, dark shadow) and the shadow's
      // far edge looks like one: that side counts less
      const sw = o.sun ? 1 - 0.75 * Math.max(0, Math.min(1, (-(dx * o.sun.x + dy * o.sun.y) - 0.15) / 0.5)) : 1;
      rays.push({ ph, pk: pk.slice(0, 3), noise, sw });
    }
    const use = rays.map((r, j) => r && r.pk.length ? j : -1).filter(j => j >= 0);
    if (use.length < 0.35 * N) return null;
    const tol = Math.max(0.9, (o.tol || 0.03) * r0);
    const score = c => { let s = 0; const inl = []; for (const j of use) { let b = null; for (const p of rays[j].pk) { const e = Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r); if (e < tol && (!b || p.v > b.v)) b = p; } if (b) { s += rays[j].sw * Math.min(4, b.v); inl.push({ j, p: b }); } } return { s, inl }; };
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const da = (p, q) => { const d = Math.abs(p - q) % N; return Math.min(d, N - d); };
    const ransac = rMin => {
      let best = null;
      for (let it = 0; it < (o.iters || 220); it++) {
        const a = use[Math.floor(rnd() * use.length)], b = use[Math.floor(rnd() * use.length)], c = use[Math.floor(rnd() * use.length)];
        if (da(a, b) < N / 10 || da(b, c) < N / 10 || da(a, c) < N / 10) continue;
        const pick = j => { const P = rays[j].pk; return P[rnd() < 0.6 ? 0 : Math.floor(rnd() * P.length)]; };
        const c3 = circle3(pick(a), pick(b), pick(c)); if (!c3) continue;
        if (c3.r < Math.max(rMin, lo * r0) || c3.r > hi * r0 || Math.hypot(c3.cx - cx, c3.cy - cy) > 0.4 * r0) continue;
        const sc = score(c3); if (!best || sc.s > best.s) best = { ...sc, c: c3 };
      }
      return best;
    };
    let best = ransac(0);
    if (!best || best.inl.length < 5) return null;

    // least squares on the inliers, then collect inliers again (twice)
    let c = best.c, inl = best.inl;
    for (let rep = 0; rep < 2; rep++) {
      const f = circleFit(inl.map(q => ({ x: q.p.x, y: q.p.y }))); if (!f || !(f.r > 0)) break;
      const sc = score(f); if (sc.inl.length < 0.8 * inl.length) break; c = f; inl = sc.inl;
    }
    const ang = inl.map(q => q.j).sort((a, b) => a - b); let gap = 0;
    for (let q = 0; q < ang.length; q++) { const d = (q ? ang[q] - ang[q - 1] : ang[0] + N - ang[ang.length - 1]); gap = Math.max(gap, d); }
    const res = inl.map(q => Math.hypot(q.p.x - c.cx, q.p.y - c.cy) - c.r), rms = Math.sqrt(res.reduce((s, e) => s + e * e, 0) / res.length);
    const sv = inl.map(q => q.p.v).sort((a, b) => a - b);
    // how many rays have their strongest edge on the outline, and how much of the outline comes in unbroken runs
    const top1 = inl.filter(q => rays[q.j].pk[0] === q.p).length / N, on = new Set(inl.map(q => q.j));
    let runs = 0; for (const j of on) if (on.has((j + 1) % N) || on.has((j + N - 1) % N)) runs++;
    // the centre found is in the squeezed picture: undo the squeeze
    const rx = c.cx - cx, ry = c.cy - cy, aa = rx * u[0] + ry * u[1], tt = rx * v[0] + ry * v[1];
    return { cx: cx + aa / k * u[0] + tt * v[0], cy: cy + aa / k * u[1] + tt * v[1], r: c.r, k, frac: inl.length / N, gap: gap * 360 / N, strength: sv[sv.length >> 1], rms: rms / c.r,
      pts: inl.map(q => ({ x: q.p.X, y: q.p.Y })), rays: inl.length, top1, cont: runs / N,
      // how much of the outline found lies on the sides away from the shadow (in sunshine; 1 without the sun)
      sunFrac: inl.reduce((a, q) => a + rays[q.j].sw * Math.min(4, q.p.v), 0) / Math.max(1e-9, inl.reduce((a, q) => a + Math.min(4, q.p.v), 0)) };
  }
  function circle3(p, q, s) {
    const ax = p.x, ay = p.y, bx = q.x, by = q.y, cx = s.x, cy = s.y, d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { cx: ux, cy: uy, r: Math.hypot(ax - ux, ay - uy) };
  }
  // what the inside of a circle looks like next to the ground around it (from the picture's own pixels)
  function lookAround(D, cx, cy, r) {
    const d = D.rgb, Lin = [], Sin = [], Lout = [], Cin = [], Cout = [], Bin = [], Bout = [];
    const step = Math.max(1, Math.round(r / 14));
    for (let y = Math.round(cy - 1.7 * r); y <= cy + 1.7 * r; y += step) for (let x = Math.round(cx - 1.7 * r); x <= cx + 1.7 * r; x += step) {
      if (x < 0 || y < 0 || x >= D.w || y >= D.h) continue;
      const q = Math.hypot(x - cx, y - cy) / r; if (q > 1.7 || (q > 0.8 && q < 1.3)) continue;
      const i = 4 * (y * D.w + x), R = d[i], G = d[i + 1], B = d[i + 2], mx = Math.max(R, G, B), mn = Math.min(R, G, B), L = 0.299 * R + 0.587 * G + 0.114 * B;
      if (q <= 0.8) { Lin.push(L); Sin.push(mx ? (mx - mn) / mx : 0); Cin.push(R - G); Bin.push((R + G) / 2 - B); } else { Lout.push(L); Cout.push(R - G); Bout.push((R + G) / 2 - B); }
    }
    if (Lin.length < 20 || Lout.length < 20) return null;
    const p = (A, f) => { const S = A.slice().sort((a, b) => a - b); return S[Math.min(S.length - 1, Math.floor(S.length * f))]; };
    return { p5: p(Lin, 0.05), p50: p(Lin, 0.5), p95: p(Lin, 0.95), p99: p(Lin, 0.99), sat: p(Sin, 0.5), rg: p(Cin, 0.5), yb: p(Bin, 0.5), out50: p(Lout, 0.5), out95: p(Lout, 0.95), rgOut: p(Cout, 0.5), ybOut: p(Bout, 0.5), green: Cin.filter(c => c < -8).length / Cin.length };
  }
  // all boules in the picture: R is the expected radius (pixels of D), kLo..kHi the range of sizes allowed (a level photo:
  // all balls are within a few per cent of the same size; a tilted photo: from far to near), cam = {f, u0, v0} or null
  function findBoulesEdge(D, R, jack, o = {}) {
    edgePrep(D, R);
    midTexture(D, R);
    const kLo = o.kLo || 0.82, kHi = o.kHi || 1.2, cand = circleVotes(D, R, kLo, kHi, o.maxN || 130), ok = [], done = [];
    const cam = { f: o.f, u0: o.u0, v0: o.v0, sun: o.sun };
    for (const c of cand) {
      if (jack && Math.hypot(c.x - jack.cx, c.y - jack.cy) < 0.7 * R + 0.5 * jack.r) continue;
      // a quick look on 36 rays, then the full check on 72 rays around what it found
      const q0 = rayCheck(D, c.x, c.y, R, { N: 36, iters: 120, lo: kLo, hi: kHi, ...cam });
      if (!q0 || q0.frac < 0.4) continue;
      if (q0.top1 < 0.38 || q0.frac < 0.45) {
        // a faint edge passes on to the full check only on coarse ground where the inside is clearly smooth
        const c0 = coarse(D, c.x, c.y, R); if (!(c0 && c0.mo > 1.2 && c0.d >= 0.35 && c0.leak <= 0.2)) continue;
      }
      if (done.some(d => Math.hypot(d.cx - q0.cx, d.cy - q0.cy) < 0.15 * R)) continue;
      const q = rayCheck(D, q0.cx, q0.cy, q0.r, { lo: kLo * R / q0.r, hi: kHi * R / q0.r, ...cam });
      if (!q) continue;
      done.push(q);
      const L = lookAround(D, q.cx, q.cy, q.r), cs = coarse(D, q.cx, q.cy, q.r);
      q.look = L; q.votes = c.s; q.tex = cs;
      const why = edgeWhy(q, L, R, kLo, kHi, jack);
      q.why = why;
      q.quality = (q.top1 + 0.5 * (q.texScore || 0)) * Math.min(1, q.strength / 3) * Math.max(0, 1 - 8 * q.rms) * (o.sun ? Math.min(1.2, q.sunFrac / 0.7) : 1);
      if (o.debug) o.debug.push({ x: c.x, y: c.y, s: +c.s.toFixed(2), cx: +q.cx.toFixed(1), cy: +q.cy.toFixed(1), r: +q.r.toFixed(1), frac: +q.frac.toFixed(2), top1: +q.top1.toFixed(2), cont: +q.cont.toFixed(2), gap: Math.round(q.gap), str: +q.strength.toFixed(2), rms: +q.rms.toFixed(3), tex: cs && [+cs.d.toFixed(2), +cs.sup.toFixed(2), +(cs.leak || 0).toFixed(2), +cs.mo.toFixed(2)], why, L: L && { p5: Math.round(L.p5), p50: Math.round(L.p50), p95: Math.round(L.p95), out: Math.round(L.out50), sat: +L.sat.toFixed(2), yb: Math.round(L.yb), ybOut: Math.round(L.ybOut), g: +L.green.toFixed(2) } });
      if (!why) ok.push(q);
    }
    ok.sort((a, b) => b.quality - a.quality);
    const out = [];
    for (const q of ok) { if (out.some(f => Math.hypot(f.cx - q.cx, f.cy - q.cy) < 0.8 * (f.r + q.r))) continue; out.push(q); if (out.length >= 13) break; }
    return out;
  }
  // the same checks for one object found some other way: { why, quality, ... } ('' why: it may be a boule)
  function edgeVerdict(D, c, R, jack, o = {}) {
    edgePrep(D, R); midTexture(D, R);   // at the scale of the expected boule (shared with the edge search), whatever c's size
    const q = rayCheck(D, c.cx, c.cy, c.r, { lo: 0.8, hi: 1.22, f: o.f, u0: o.u0, v0: o.v0, sun: o.sun });
    if (!q) return { why: 'no edge', quality: 0 };
    const L = lookAround(D, q.cx, q.cy, q.r); q.tex = coarse(D, q.cx, q.cy, q.r);
    q.why = edgeWhy(q, L, R, 0.7, 1.35, jack);
    q.quality = (q.top1 + 0.5 * (q.texScore || 0)) * Math.min(1, q.strength / 3) * Math.max(0, 1 - 8 * q.rms);
    return q;
  }
  // why a checked circle is not a boule ('' when it may be one)
  function edgeWhy(q, L, R, kLo, kHi, jack) {
    if (q.r < kLo * R * 0.97 || q.r > kHi * R * 1.03) return 'size';
    if (q.frac < 0.44) return 'outline ' + q.frac.toFixed(2);
    if (q.gap > 125) return 'gap ' + Math.round(q.gap);
    if (q.strength < 5 && q.frac < 0.5 && !(q.tex && q.tex.mo > 1.2)) return 'outline ' + q.frac.toFixed(2);
    if (q.rms > 0.045) return 'ragged';
    if (jack && Math.hypot(q.cx - jack.cx, q.cy - jack.cy) < q.r + 0.3 * jack.r) return 'jack';
    // a clear outline on plain ground (tiles, concrete): a boule's edge is much stronger than anything else on the rays
    const clean = q.strength >= 5, coarseGround = q.tex && q.tex.mo > 1.2;
    if (clean) { if (q.top1 < 0.5) return 'top1 ' + q.top1.toFixed(2); }
    else if (coarseGround) {
      // on gravel, soil or grass the inside of a boule is clearly smoother than the ground around it; that and the round
      // edge together decide (a shiny ball's edge can be faint where it mirrors the ground next to it)
      const t = q.tex, ts = Math.max(0, Math.min(1, (t.d - 0.15) / 0.4)) * (1 - Math.max(0, Math.min(1, t.leak / 0.5))) * t.sup;
      q.texScore = ts;
      if (q.strength < 1.6) return 'weak ' + q.strength.toFixed(2);
      const strongEdge = q.top1 >= 0.7 && q.strength >= 2.3 && q.frac >= 0.7;   // a round edge this complete is not gravel
      if (strongEdge) { if (L && L.p95 - L.p5 < 25) return 'flat'; }
      else if (q.frac < (ts >= 0.8 ? 0.44 : 0.5) || q.top1 < (ts >= 0.8 ? 0.28 : 0.38) || ts < 0.3 || q.top1 + 0.5 * ts < (q.strength >= 3 ? 0.75 : 0.8)) return 'coarse ' + q.top1.toFixed(2) + '/' + ts.toFixed(2);
      else if (L && L.p95 - L.p5 < 60) return 'flat';   // a bare patch of sand among stones is smooth too, but has no bright and dark sides
    } else if (q.frac < 0.5 || q.top1 < 0.6 || q.strength < 2.5) return 'faint';
    if (!L) return 'look';
    if (L.sat > 0.45 && !(L.rg > 10 && L.yb > 10)) return 'paint';   // strong colour that is not the brown of rust or bronze
    if (L.p95 - L.p5 < 30) return 'flat';
    return '';
  }
  // The exact outline from colour edges (for a ball in sunshine or shade whose rim mirrors the ground, so that the rim and
  // the ground have about the same colour and the colour-step outline above finds nothing clear). On N rays from the
  // start, every peak of the colour change (brightness and the two colour differences) near the start's circle is a
  // possible edge; the sphere's outline (a circle in the picture squeezed by cos θ toward its middle, θ from the camera:
  // the same shape the measurement uses) through the most peaks is found by random samples and fitted by least squares.
  // A cast shadow or a stone touching the ball adds peaks off that outline, and is left out. img = { w, h, ch: [R, G, B] },
  // cam = { f, u0, v0 } in the same pixels (or null: no squeeze).
  function edgeOutline(img, start, cam, o = {}) {
    const { w, h, ch } = img, n = w * h, r0 = start.r, s = Math.max(0.6, r0 / 45);
    const C = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { const R = ch[0][i], G = ch[1][i], B = ch[2][i]; C[0][i] = 0.299 * R + 0.587 * G + 0.114 * B; C[1][i] = R - G; C[2][i] = (R + G) / 2 - B; }
    const S = C.map(A => gauss(A, w, h, s)), Dd = { w, h };
    const prof = (x, y, dx, dy) => { let v = 0; for (let k = 0; k < 3; k++) { const a = at(S[k], Dd, x + 0.5 * dx, y + 0.5 * dy), b = at(S[k], Dd, x - 0.5 * dx, y - 0.5 * dy); if (isNaN(a) || isNaN(b)) return NaN; const t = EW[k] * (a - b); v += t * t; } return Math.sqrt(v); };
    const lumAt = (x, y) => at(S[0], Dd, x, y);
    let cx = start.cx, cy = start.cy, u = [1, 0], k = 1;
    if (cam && cam.f) { const dx = cx - cam.u0, dy = cy - cam.v0, dd = Math.hypot(dx, dy); if (dd > 1) u = [dx / dd, dy / dd]; k = Math.cos(Math.atan(dd / cam.f)); }
    const v = [-u[1], u[0]], N = o.N || 180, lo = o.lo || 0.84, hi = o.hi || 1.16, rays = [];
    const sq = (x, y) => { const rx = x - cx, ry = y - cy, a = rx * u[0] + ry * u[1], t = rx * v[0] + ry * v[1]; return [cx + a * k * u[0] + t * v[0], cy + a * k * u[1] + t * v[1]]; };
    // the ground's brightness around the ball (for telling the side in its own shadow)
    const ring = []; for (let j = 0; j < 72; j++) { const a = 2 * Math.PI * j / 72; for (const q of [1.5, 1.8]) { const L = lumAt(cx + Math.cos(a) * q * r0 / k, cy + Math.sin(a) * q * r0); if (!isNaN(L)) ring.push(L); } }
    ring.sort((a, b) => a - b); const Lg = ring.length ? ring[ring.length >> 1] : 128;
    for (let j = 0; j < N; j++) {
      const ph = 2 * Math.PI * j / N, ex = Math.cos(ph) / k * u[0] + Math.sin(ph) * v[0], ey = Math.cos(ph) / k * u[1] + Math.sin(ph) * v[1], L = Math.hypot(ex, ey), dx = ex / L, dy = ey / L, R0 = r0 * L;
      const t0 = 0.5 * R0, t1 = 1.5 * R0, st = 0.25, g = [];
      for (let t = t0; t <= t1; t += st) g.push(prof(cx + dx * t, cy + dy * t, dx, dy));
      if (g.some(isNaN)) { rays.push(null); continue; }
      const srt = g.slice().sort((a, b) => a - b), noise = Math.max(0.6, srt[srt.length >> 1]), pk = [];
      for (let q = 1; q < g.length - 1; q++) {
        const t = t0 + q * st; if (t < lo * R0 || t > hi * R0) continue;
        if (g[q] >= g[q - 1] && g[q] > g[q + 1] && g[q] >= 1.3 * noise) { const den = g[q - 1] - 2 * g[q] + g[q + 1], off = den < 0 ? 0.5 * (g[q - 1] - g[q + 1]) / den : 0, tt = t + off * st, X = cx + dx * tt, Y = cy + dy * tt, P = sq(X, Y); pk.push({ x: P[0], y: P[1], X, Y, v: g[q] / noise }); }
      }
      // outside in shadow: the ground just outside is much darker than the ground around the ball
      const Lo = lumAt(cx + dx * 1.2 * R0, cy + dy * 1.2 * R0), shade = !isNaN(Lo) && Lo < 0.62 * Lg;
      const sw = o.sun ? 1 - 0.75 * Math.max(0, Math.min(1, (-(dx * o.sun.x + dy * o.sun.y) - 0.15) / 0.5)) : 1;
      pk.sort((a, b) => b.v - a.v); rays.push({ pk: pk.slice(0, 4), wt: Math.min(sw, shade ? 0.35 : 1) });
    }
    const use = rays.map((r, j) => r && r.pk.length ? j : -1).filter(j => j >= 0);
    if (use.length < 0.3 * N) return null;
    const tol = Math.max(0.5, (o.tol || 0.012) * r0);
    const score = (c, tl) => { let sc = 0; const inl = []; for (const j of use) { let b = null, be = tl; for (const p of rays[j].pk) { const e = Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r); if (e < be) { be = e; b = p; } } if (b) { sc += rays[j].wt * Math.min(3, b.v) * (1 - 0.5 * be / tl); inl.push({ j, p: b }); } } return { sc, inl }; };
    let seed = 777; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let best = null;
    for (let it = 0; it < (o.iters || 500); it++) {
      const a = use[Math.floor(rnd() * use.length)], b = use[Math.floor(rnd() * use.length)], c = use[Math.floor(rnd() * use.length)];
      const da = (p, q) => { const d = Math.abs(p - q) % N; return Math.min(d, N - d); };
      if (da(a, b) < N / 8 || da(b, c) < N / 8 || da(a, c) < N / 8) continue;
      const pick = j => { const P = rays[j].pk; return P[rnd() < 0.5 ? 0 : Math.floor(rnd() * P.length)]; };
      const c3 = circle3(pick(a), pick(b), pick(c)); if (!c3) continue;
      if (c3.r < lo * r0 || c3.r > hi * r0 || Math.hypot(c3.cx - cx, c3.cy - cy) > 0.3 * r0) continue;
      const sc = score(c3, tol); if (!best || sc.sc > best.sc) best = { ...sc, c: c3 };
    }
    if (!best || best.inl.length < 0.25 * N) return null;
    let c = best.c, inl = best.inl;
    for (let rep = 0; rep < 3; rep++) {
      const f = circleFit(inl.map(q => ({ x: q.p.x, y: q.p.y }))); if (!f) break;
      const sc = score(f, tol); if (sc.inl.length < 0.85 * inl.length) break; c = f; inl = sc.inl;
    }
    const res = inl.map(q => Math.hypot(q.p.x - c.cx, q.p.y - c.cy) - c.r), rms = Math.sqrt(res.reduce((a, e) => a + e * e, 0) / res.length);
    const bins = new Array(36).fill(0); inl.forEach(q => { bins[Math.floor(q.j * 36 / N) % 36] = 1; });
    const rx = c.cx - cx, ry = c.cy - cy, aa = rx * u[0] + ry * u[1], tt = rx * v[0] + ry * v[1];
    const CX = cx + aa / k * u[0] + tt * v[0], CY = cy + aa / k * u[1] + tt * v[1];
    const sunFrac = inl.reduce((a, q) => a + rays[q.j].wt * Math.min(3, q.p.v), 0) / Math.max(1e-9, inl.reduce((a, q) => a + Math.min(3, q.p.v), 0));
    return { cx: CX, cy: CY, r: c.r, a: c.r / k, b: c.r, phi: Math.atan2(u[1], u[0]), k, pts: inl.map(q => ({ x: q.p.X, y: q.p.Y })), inl: inl.length / N, cov: bins.reduce((a, b) => a + b, 0) / 36, rms, shade: rays.filter(r => r && r.wt < 1).length / N, sunFrac };
  }

  // ---- the ball's limb, found again at full size for measuring ----
  // On gravel the ball's edge has little contrast and the stones just outside give stronger edges; a shadow next to the
  // ball adds a dark band that looks like part of the ball. Each ray from the middle gives every clear step in a band
  // around the expected outline; a step counts less when the inside next to it is as textured as the ground (a stone or
  // shadowed gravel, not the smooth ball) or when the outside next to it is in shadow. A circle in the camera-squeezed
  // picture (the outline of a sphere) is fitted through the best steps, arcs that sit outside it all together (a shadow)
  // are left out, and the steps closest to the circle are the outline.
  function limbOutline(img, start, cam, o = {}) {
    const { w, h, ch } = img, n = w * h, r0 = o.rKnown || start.r;
    const C = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { const R = ch[0][i], G = ch[1][i], B = ch[2][i]; C[0][i] = 0.299 * R + 0.587 * G + 0.114 * B; C[1][i] = R - G; C[2][i] = (R + G) / 2 - B; }
    const S = C.map(A => gauss(A, w, h, o.sig || 0.8)), Dd = { w, h }, sb = Math.max(2, r0 / 25), Lb = gauss(C[0], w, h, sb);
    const prof = (x, y, dx, dy) => { let v = 0; for (let k = 0; k < 3; k++) { const a = at(S[k], Dd, x + 0.5 * dx, y + 0.5 * dy), b = at(S[k], Dd, x - 0.5 * dx, y - 0.5 * dy); if (isNaN(a) || isNaN(b)) return NaN; const t = EW[k] * (a - b); v += t * t; } return Math.sqrt(v); };
    // fine detail relative to the local brightness (gravel in shadow is as detailed as gravel in the sun)
    const texAt = (x, y) => { const a = at(S[0], Dd, x, y), b = at(Lb, Dd, x, y); return isNaN(a) || isNaN(b) ? NaN : 100 * Math.abs(a - b) / (b + 25); };
    const lumAt = (x, y) => at(S[0], Dd, x, y);
    let cx = start.cx, cy = start.cy, u = [1, 0], k = 1;
    if (cam && cam.f) { const dx = cx - cam.u0, dy = cy - cam.v0, dd = Math.hypot(dx, dy); if (dd > 1) u = [dx / dd, dy / dd]; k = Math.cos(Math.atan(dd / cam.f)); }
    const v = [-u[1], u[0]], N = o.N || 240;
    const sq = (x, y) => { const rx = x - cx, ry = y - cy, a = rx * u[0] + ry * u[1], t = rx * v[0] + ry * v[1]; return [cx + a * k * u[0] + t * v[0], cy + a * k * u[1] + t * v[1]]; };
    const dirOf = ph => { const ex = Math.cos(ph) / k * u[0] + Math.sin(ph) * v[0], ey = Math.cos(ph) / k * u[1] + Math.sin(ph) * v[1], L = Math.hypot(ex, ey); return [ex / L, ey / L, L]; };
    // the ball's own texture (inside) and the ground's (outside), as references
    const tin = [], tout = [], lout = [];
    for (let j = 0; j < 72; j++) { const [dx, dy, L] = dirOf(2 * Math.PI * j / 72);
      for (const q of [0.35, 0.5, 0.65]) { const t = texAt(cx + dx * q * r0 * L, cy + dy * q * r0 * L); if (!isNaN(t)) tin.push(t); }
      for (const q of [1.3, 1.45, 1.6]) { const x = cx + dx * q * r0 * L, y = cy + dy * q * r0 * L, t = texAt(x, y), l = lumAt(x, y); if (!isNaN(t)) tout.push(t); if (!isNaN(l)) lout.push(l); } }
    const med = A => { const B = A.slice().sort((a, b) => a - b); return B.length ? B[B.length >> 1] : NaN; };
    let ballTex = med(tin), groundTex = med(tout); const Lg = med(lout);
    let textured = groundTex > 2.2 * ballTex + 1.5, lo = o.lo || 0.88, hi = o.hi || 1.14, moved = 0;
    // on textured ground the ball is the smooth disc: its middle, from the smooth region around the start (a start pulled
    // towards a shadow or a stone is put back in the middle of the ball)
    if (o.recentre !== false) {
      const T = new Float32Array(n); for (let i = 0; i < n; i++) T[i] = 100 * Math.abs(S[0][i] - Lb[i]) / (Lb[i] + 25);
      const Ts = gauss(T, w, h, Math.max(2, r0 / 12));
      const tIn = [], tOut = [];
      for (let j = 0; j < 72; j++) { const [dx, dy, L] = dirOf(2 * Math.PI * j / 72);
        for (const q of [0.2, 0.4]) { const t = at(Ts, Dd, cx + dx * q * r0 * L, cy + dy * q * r0 * L); if (!isNaN(t)) tIn.push(t); }
        for (const q of [1.4, 1.6]) { const t = at(Ts, Dd, cx + dx * q * r0 * L, cy + dy * q * r0 * L); if (!isNaN(t)) tOut.push(t); } }
      const bi = med(tIn), go = med(tOut);
      if (go > 2 * bi + 1) {
        const thr = bi + 0.35 * (go - bi), step = Math.max(1, Math.round(r0 / 30)), R2 = (1.7 * r0) * (1.7 * r0);
        const gw = Math.ceil(w / step), gh = Math.ceil(h / step), seen = new Uint8Array(gw * gh), q = [];
        let best = -1, bd = 1e9;
        for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { const x = gx * step, y = gy * step, d = Math.hypot(x - cx, y - cy); if (d < 0.5 * r0 && Ts[y * w + x] < thr && d < bd) { bd = d; best = gy * gw + gx; } }
        if (best >= 0) {
          q.push(best); seen[best] = 1; let sx = 0, sy = 0, cnt = 0;
          while (q.length) { const id = q.pop(), gx = id % gw, gy = (id - gx) / gw, x = gx * step, y = gy * step; sx += x; sy += y; cnt++;
            for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = gx + ax, ny = gy + ay; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue; const nid = ny * gw + nx; if (seen[nid]) continue; seen[nid] = 1;
              const X = nx * step, Y = ny * step; if ((X - cx) * (X - cx) + (Y - cy) * (Y - cy) > R2) continue; if (Ts[Y * w + X] < thr) q.push(nid); } }
          const area = cnt * step * step, rb = Math.sqrt(area / Math.PI), mx = sx / cnt, my = sy / cnt;
          // the smooth disc is the ball shrunk by the smoothing; a disc of about the ball's size moves the start
          if (rb > 0.55 * r0 && rb < 1.15 * r0 && Math.hypot(mx - cx, my - cy) > 0.04 * r0) { moved = Math.hypot(mx - cx, my - cy) / r0; cx = mx; cy = my; lo = Math.min(lo, 0.8); hi = Math.max(hi, 1.2); }
        }
      }
    }
    // the size is known (a level photo: the other balls): the middle from votes of the strong edges, each pointing a ball's
    // radius along its gradient (both ways); the votes of the ball's whole outline meet in its middle, a shadow's do not
    if (o.rKnown) {
      const rk = o.rKnown, G = new Float32Array(n), GX = new Float32Array(n), GY = new Float32Array(n), vals = [];
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; let gx = 0, gy = 0, m = 0;
        for (let c = 0; c < 3; c++) { const A = S[c], ax = EW[c] * (A[i + 1] - A[i - 1]) / 2, ay = EW[c] * (A[i + w] - A[i - w]) / 2; if (ax * ax + ay * ay > m) { m = ax * ax + ay * ay; gx = ax; gy = ay; } }
        G[i] = Math.sqrt(m); GX[i] = gx; GY[i] = gy; if ((x + y) % 3 === 0) vals.push(G[i]); }
      vals.sort((a, b) => a - b); const thr = vals[Math.floor(0.85 * vals.length)] || 1;
      const acc = new Float32Array(n);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, g = G[i]; if (g < thr) continue;
        const ux = GX[i] / g, uy = GY[i] / g, wv = Math.min(3, g / thr);
        for (const sg of [-1, 1]) { const X = Math.round(x + sg * ux * rk), Y = Math.round(y + sg * uy * rk); if (X >= 0 && Y >= 0 && X < w && Y < h) acc[Y * w + X] += wv; } }
      const As = gauss(acc, w, h, Math.max(1, rk / 25));
      let bx = -1, by = -1, bv = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > (0.6 * rk) * (0.6 * rk)) continue; const v = As[y * w + x]; if (v > bv) { bv = v; bx = x; by = y; } }
      if (bx >= 0 && Math.hypot(bx - cx, by - cy) > 0.04 * rk) { moved = Math.hypot(bx - cx, by - cy) / rk; cx = bx; cy = by; }
    }
    if (o.rKnown) { lo = Math.min(lo, 0.55); hi = Math.max(hi, 1.5); }
    const st = 0.2, rays = [];
    for (let j = 0; j < N; j++) {
      const ph = 2 * Math.PI * j / N, [dx, dy, L] = dirOf(ph), R0 = r0 * L, t0 = (lo - 0.04) * R0, t1 = (hi + 0.04) * R0, g = [];
      for (let t = t0; t <= t1; t += st) g.push(prof(cx + dx * t, cy + dy * t, dx, dy));
      if (g.some(isNaN)) { rays.push([]); continue; }
      const srt = g.slice().sort((a, b) => a - b), noise = Math.max(0.6, srt[srt.length >> 1]), pk = [];
      for (let q = 1; q < g.length - 1; q++) {
        const t = t0 + q * st; if (t < lo * R0 || t > hi * R0) continue;
        if (!(g[q] >= g[q - 1] && g[q] > g[q + 1] && g[q] >= 1.5 * noise)) continue;
        const den = g[q - 1] - 2 * g[q] + g[q + 1], off = den < 0 ? 0.5 * (g[q - 1] - g[q + 1]) / den : 0, tt = t + off * st;
        // the inside next to the step: smooth like the ball, or textured like the ground (a stone, shadowed gravel)?
        let ti = 0, to = 0, ni = 0, no = 0;
        for (const f of [0.05, 0.08, 0.11, 0.14]) for (const sd of [-1, 0, 1]) {
          const ox = -dy * sd * 0.04 * R0, oy = dx * sd * 0.04 * R0;
          const a = texAt(cx + dx * (tt - f * R0) + ox, cy + dy * (tt - f * R0) + oy), b = texAt(cx + dx * (tt + f * R0) + ox, cy + dy * (tt + f * R0) + oy);
          if (!isNaN(a)) { ti += a; ni++; } if (!isNaN(b)) { to += b; no++; } }
        ti = ni ? ti / ni : 0; to = no ? to / no : 0;
        let wt = 1;
        if (textured) { const lim = ballTex + 0.4 * (groundTex - ballTex); wt = ti <= lim ? 1 : Math.max(0.1, 1 - (ti - lim) / (groundTex - lim + 1e-6)); }
        const Lo = lumAt(cx + dx * (tt + 0.1 * R0), cy + dy * (tt + 0.1 * R0)); if (!isNaN(Lo) && Lo < 0.72 * Lg) wt *= 0.4;
        if (o.sun && dx * o.sun.x + dy * o.sun.y < -0.3) wt *= 0.15;   // the side towards the ball's own shadow (in sunshine)
        const X = cx + dx * tt, Y = cy + dy * tt, P = sq(X, Y);
        pk.push({ x: P[0], y: P[1], X, Y, v: g[q] / noise, wt, t: tt / R0 });
      }
      pk.sort((a, b) => b.v * b.wt - a.v * a.wt); rays.push(pk.slice(0, 4));
    }
    const use = rays.map((r, j) => r.length ? j : -1).filter(j => j >= 0);
    if (o.debug) o.debug.rays = rays.map(r => r.map(p => [p.X, p.Y, p.v, p.wt])), o.debug.c = [cx, cy], o.debug.tex = [ballTex, groundTex, textured];
    if (use.length < 0.35 * N) return null;
    const tol = Math.max(0.45, 0.008 * r0);
    const score = (c, tl) => { let sc = 0; const inl = []; for (const j of use) { let b = null, be = tl; for (const p of rays[j]) { const e = Math.abs(Math.hypot(p.x - c.cx, p.y - c.cy) - c.r); if (e < be) { be = e; b = p; } } if (b) { sc += b.wt * Math.min(3, b.v) * (1 - be / tl); inl.push({ j, p: b }); } } return { sc, inl }; };
    let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const da = (p, q) => { const d = Math.abs(p - q) % N; return Math.min(d, N - d); };
    let best = null;
    const rk = o.rKnown, cLim = rk ? 0.5 * r0 : (moved ? 0.15 : 0.25) * r0, rkT = o.rkTol || 0.12, rLo = rk ? (1 - rkT) * rk : lo * r0, rHi = rk ? (1 + rkT) * rk : hi * r0;
    for (let it = 0; it < (o.iters || (rk ? 1400 : 700)); it++) {
      const pick = j => { const P = rays[j]; return P[rnd() < 0.6 ? 0 : Math.floor(rnd() * P.length)]; };
      let c3 = null;
      if (rk && it % 2 === 0) {
        // the size is known: two points on the outline and the radius give the middle (either side of the chord)
        const a = use[Math.floor(rnd() * use.length)], b = use[Math.floor(rnd() * use.length)]; if (da(a, b) < N / 6) continue;
        const p1 = pick(a), p2 = pick(b), mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2, dx = p2.x - p1.x, dy = p2.y - p1.y, dd = Math.hypot(dx, dy), rr = rk * (0.97 + 0.06 * rnd());
        if (dd < 1e-6 || dd >= 2 * rr) continue;
        const hgt = Math.sqrt(rr * rr - dd * dd / 4), ux = -dy / dd, uy = dx / dd, sgn = rnd() < 0.5 ? 1 : -1;
        c3 = { cx: mx + sgn * hgt * ux, cy: my + sgn * hgt * uy, r: rr };
      } else {
        const a = use[Math.floor(rnd() * use.length)], b = use[Math.floor(rnd() * use.length)], c = use[Math.floor(rnd() * use.length)];
        if (da(a, b) < N / 8 || da(b, c) < N / 8 || da(a, c) < N / 8) continue;
        c3 = circle3(pick(a), pick(b), pick(c)); if (!c3) continue;
      }
      if (c3.r < rLo || c3.r > rHi || Math.hypot(c3.cx - cx, c3.cy - cy) > cLim) continue;
      const sc = score(c3, tol); if (!best || sc.sc > best.sc) best = { ...sc, c: c3 };
    }
    const minIn = (o.sun && o.sun.k > 0.5 ? 0.2 : 0.3) * N;   // in clear sunshine one side of a ball is often lost in its shadow
    if (o.debug) o.debug.best = best && { c: best.c, n: best.inl.length, sc: best.sc };
    if (!best || best.inl.length < minIn) return null;
    let c = best.c, inl = best.inl;
    // a run of the outline outside the circle on one side (a shadow joined to the ball) is left out
    for (let rep = 0; rep < 4; rep++) {
      const f = circleFit(inl.map(q => ({ x: q.p.x, y: q.p.y }))); if (!f) break;
      const res = inl.map(q => Math.hypot(q.p.x - f.cx, q.p.y - f.cy) - f.r), sg = 1.4826 * med(res.map(Math.abs)) + 0.05;
      const sect = new Array(12).fill(null).map(() => []); inl.forEach((q, i) => sect[Math.floor(q.j * 12 / N) % 12].push(res[i]));
      const bad = sect.map(A => A.length >= 4 && med(A) > Math.max(0.35, 1.5 * sg));
      const keep = inl.filter((q, i) => !bad[Math.floor(q.j * 12 / N) % 12] && Math.abs(res[i]) < 3 * sg);
      if (keep.length < minIn || keep.length === inl.length) { c = f; break; }
      inl = keep; c = f;
    }
    // final: on every ray the step closest to the circle
    const fin = score(c, Math.max(0.6, tol)).inl;
    const res = fin.map(q => Math.hypot(q.p.x - c.cx, q.p.y - c.cy) - c.r), rms = Math.sqrt(res.reduce((a, e) => a + e * e, 0) / Math.max(1, res.length));
    const bins = new Array(36).fill(0); fin.forEach(q => { bins[Math.floor(q.j * 36 / N) % 36] = 1; });
    const rx = c.cx - cx, ry = c.cy - cy, aa = rx * u[0] + ry * u[1], tt = rx * v[0] + ry * v[1];
    return { cx: cx + aa / k * u[0] + tt * v[0], cy: cy + aa / k * u[1] + tt * v[1], r: c.r, pts: fin.map(q => ({ x: q.p.X, y: q.p.Y })), inl: fin.length / N,
      cov: bins.reduce((a, b) => a + b, 0) / 36, rms, textured, ballTex, groundTex, moved };
  }
  return { gauss, limbOutline, prep, texture, midTexture, coarse, coarseOutline, verify, localHough, inside, edgeRefine, findJack, jackAt, findBoules, bouleAt, outline, check, textured, colourOutline, circleFit, discScore, groundTexture, downOf, groundLines, groundFromLines, squareness, sphereFit, coneRing, silhouette, focalFromSpheres, coneFitPts, coneRansac, ellRad, edgePrep, circleVotes, rayCheck, findBoulesEdge, lookAround, edgeOutline, edgeVerdict };
})();
if (typeof module !== 'undefined') module.exports = PQD;
