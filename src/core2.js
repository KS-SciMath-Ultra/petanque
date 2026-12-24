// Petanque measurement core: image analysis + mathematics (no UI)
const PQ = (() => {
  // 3x3 linear system by elementary row operations (Gauss-Jordan); keeps the steps for display
  function solve3(A, b) {
    const M = A.map((r, i) => [...r, b[i]]);
    const steps = [M.map(r => r.slice())];
    for (let c = 0; c < 3; c++) {
      let p = c;
      for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      if (p !== c) [M[p], M[c]] = [M[c], M[p]];
      const piv = M[c][c];
      for (let k = c; k < 4; k++) M[c][k] /= piv;
      for (let r = 0; r < 3; r++) if (r !== c) {
        const f = M[r][c];
        for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
      }
      steps.push(M.map(r => r.slice()));
    }
    return { x: [M[0][3], M[1][3], M[2][3]], steps };
  }

  // least-squares circle x^2+y^2+Dx+Ey+F=0 through many edge points (normal equations, 3x3 system)
  function fitCircle(pts) {
    if (pts.length < 3) return null;
    let mx = 0, my = 0;
    for (const p of pts) { mx += p.x; my += p.y; }
    mx /= pts.length; my /= pts.length;
    let Sxx = 0, Sxy = 0, Syy = 0, Sx = 0, Sy = 0, Sxz = 0, Syz = 0, Sz = 0;
    for (const p of pts) {
      const x = p.x - mx, y = p.y - my, z = x * x + y * y;
      Sxx += x * x; Sxy += x * y; Syy += y * y; Sx += x; Sy += y; Sxz += x * z; Syz += y * z; Sz += z;
    }
    const n = pts.length;
    const A = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, n]], b = [-Sxz, -Syz, -Sz];
    const s = solve3(A, b);
    if (!s) return null;
    const [D, E, F] = s.x, cx = -D / 2, cy = -E / 2, r2 = cx * cx + cy * cy - F;
    if (!(r2 > 0)) return null;
    return { cx: cx + mx, cy: cy + my, r: Math.sqrt(r2), D, E, F, A, b, s, n, mx, my };
  }
  function robustFit(pts) {
    let use = pts, fit = null;
    for (let it = 0; it < 4; it++) {
      fit = fitCircle(use);
      if (!fit) return null;
      const res = use.map(p => Math.abs(Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r));
      const med = res.slice().sort((a, b) => a - b)[res.length >> 1];
      const lim = Math.max(1.2, 2.5 * med);
      const keep = use.filter((p, i) => res[i] <= lim);
      if (keep.length === use.length || keep.length < 8) break;
      use = keep;
    }
    fit.used = use.length; fit.total = pts.length;
    return fit;
  }

  // ---------- image preparation ----------
  function prepare(img) {
    const { w, h, data } = img, n = w * h;
    const g = new Float32Array(n), chr = new Float32Array(n * 2), sat = new Float32Array(n);
    const cR = new Float32Array(n), cG = new Float32Array(n), cB = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const R = data[j], G = data[j + 1], B = data[j + 2], s = R + G + B + 1;
      cR[i] = R; cG[i] = G; cB[i] = B;
      g[i] = 0.299 * R + 0.587 * G + 0.114 * B;
      chr[2 * i] = R / s; chr[2 * i + 1] = G / s;
      const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      sat[i] = mx > 20 ? (mx - mn) / mx : 0;
    }
    // light smoothing (3x3 box) keeps gravel speckle from dominating the edges
    const sm = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      sm[i] = (g[i - w - 1] + g[i - w] + g[i - w + 1] + g[i - 1] + g[i] + g[i + 1] + g[i + w - 1] + g[i + w] + g[i + w + 1]) / 9;
    }
    const gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = sm[i - w - 1], b = sm[i - w], c = sm[i - w + 1], d = sm[i - 1], f = sm[i + 1], p = sm[i + w - 1], q = sm[i + w], r = sm[i + w + 1];
      const X = (c + 2 * f + r) - (a + 2 * d + p), Y = (p + 2 * q + r) - (a + 2 * b + c);
      gx[i] = X; gy[i] = Y; mag[i] = Math.hypot(X, Y);
    }
    // second edge channel from colour saturation (grey steel against coloured ground)
    const ss = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      ss[i] = 255 * (sat[i - w - 1] + sat[i - w] + sat[i - w + 1] + sat[i - 1] + sat[i] + sat[i + 1] + sat[i + w - 1] + sat[i + w] + sat[i + w + 1]) / 9;
    }
    const sx = new Float32Array(n), sy = new Float32Array(n), smag = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = ss[i - w - 1], b = ss[i - w], c = ss[i - w + 1], d = ss[i - 1], f = ss[i + 1], p = ss[i + w - 1], q = ss[i + w], r = ss[i + w + 1];
      const X = (c + 2 * f + r) - (a + 2 * d + p), Y = (p + 2 * q + r) - (a + 2 * b + c);
      sx[i] = X; sy[i] = Y; smag[i] = Math.hypot(X, Y);
    }
    return { w, h, g, gx, gy, mag, sx, sy, smag, chr, sat, cR, cG, cB };
  }
  const bil = (A, w, h, x, y) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return A[i] * (1 - fx) * (1 - fy) + A[i + 1] * fx * (1 - fy) + A[i + w] * (1 - fx) * fy + A[i + w + 1] * fx * fy;
  };

  // three points -> circle (same algebra as the 3x3 system, written out)
  function circ3(p, q, r) {
    const s = solve3([[p.x, p.y, 1], [q.x, q.y, 1], [r.x, r.y, 1]], [-(p.x * p.x + p.y * p.y), -(q.x * q.x + q.y * q.y), -(r.x * r.x + r.y * r.y)]);
    if (!s) return null;
    const cx = -s.x[0] / 2, cy = -s.x[1] / 2, r2 = cx * cx + cy * cy - s.x[2];
    return r2 > 0 ? { cx, cy, r: Math.sqrt(r2) } : null;
  }
  // each ray from the centre gives up to two candidate edge points (the two strongest radial edges)
  function rayEdges(P, cx, cy, rmin, rmax, nRays, keep = 2) {
    const rays = [];
    for (let k = 0; k < nRays; k++) {
      const t = 2 * Math.PI * k / nRays, c = Math.cos(t), s = Math.sin(t), vals = [];
      for (let r = rmin; r <= rmax; r += 0.5) {
        const x = cx + r * c, y = cy + r * s;
        vals.push(Math.max(Math.abs(bil(P.gx, P.w, P.h, x, y) * c + bil(P.gy, P.w, P.h, x, y) * s), Math.abs(bil(P.sx, P.w, P.h, x, y) * c + bil(P.sy, P.w, P.h, x, y) * s)));
      }
      const peaks = [];
      for (let i = 1; i < vals.length - 1; i++) if (vals[i] >= vals[i - 1] && vals[i] > vals[i + 1]) {
        const a = vals[i - 1], b = vals[i], d = vals[i + 1], den = a - 2 * b + d;
        const off = den < 0 ? 0.5 * (a - d) / den : 0, r = rmin + (i + off) * 0.5;
        peaks.push({ x: cx + r * c, y: cy + r * s, s: b, k });
      }
      peaks.sort((p, q) => q.s - p.s);
      rays.push(peaks.slice(0, keep));
    }
    return rays;
  }
  // RANSAC: the circle that the most rays agree with, then least squares on those points
  function ransac(rays, rlo, rhi, tol, iters = 260) {
    const all = rays.flat(); if (all.length < 6) return null;
    let seed = 12345; const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
    let best = null;
    for (let it = 0; it < iters; it++) {
      const p = all[rnd(all.length)], q = all[rnd(all.length)], r = all[rnd(all.length)];
      if (p.k === q.k || q.k === r.k || p.k === r.k) continue;
      const c = circ3(p, q, r);
      if (!c || c.r < rlo || c.r > rhi) continue;
      let cnt = 0, str = 0;
      for (const ray of rays) for (const e of ray) if (Math.abs(Math.hypot(e.x - c.cx, e.y - c.cy) - c.r) < tol) { cnt++; str += e.s; break; }
      if (!best || cnt > best.cnt || (cnt === best.cnt && str > best.str)) best = { ...c, cnt, str };
    }
    if (!best) return null;
    const inl = [];
    for (const ray of rays) {
      let pick = null, d0 = tol;
      for (const e of ray) { const d = Math.abs(Math.hypot(e.x - best.cx, e.y - best.cy) - best.r); if (d < d0) { d0 = d; pick = e; } }
      if (pick) inl.push(pick);
    }
    const fit = fitCircle(inl);
    if (!fit) return null;
    fit.quality = inl.length / rays.length;
    fit.strength = inl.reduce((a, e) => a + e.s, 0) / Math.max(1, inl.length);
    fit.pts = inl;
    return fit;
  }
  // circle of a metal boule near a guess

  // ---- choosing the true outline of a ball ----
  // Marks, rust and reflections on a ball make circles inside it that the edge search can also fit. The true outline is
  // the circle with metal on the inside and ground on the outside, so for every candidate circle the colour just inside is
  // compared with the colour just outside, all the way round, and the circle with the clearest change wins.
  function ringContrast(P, c) {
    const { w, h, g, sat } = P, vals = [];
    const at = (A, x, y) => bil(A, w, h, x, y);
    for (let k = 0; k < 48; k++) {
      const t = 2 * Math.PI * k / 48, co = Math.cos(t), si = Math.sin(t);
      let gi = 0, go = 0, si_ = 0, so = 0;
      for (const f of [0.82, 0.88, 0.94]) { gi += at(g, c.cx + f * c.r * co, c.cy + f * c.r * si); si_ += at(sat, c.cx + f * c.r * co, c.cy + f * c.r * si); }
      for (const f of [1.06, 1.12, 1.18]) { go += at(g, c.cx + f * c.r * co, c.cy + f * c.r * si); so += at(sat, c.cx + f * c.r * co, c.cy + f * c.r * si); }
      vals.push(Math.abs(gi - go) / 3 + 120 * Math.abs(si_ - so) / 3);
    }
    vals.sort((a, b) => a - b);
    return vals[Math.floor(vals.length * 0.35)];      // most of the way round, not just a few bright spots
  }
  function fineOutline(P, x, y, R, prev) {
    const rays = rayEdges(P, x, y, Math.max(2, R * 0.7), R * 1.35, 96, 4);
    const all = rays.flat(); if (all.length < 6) return null;
    let seed = 777; const rnd = n => (seed = (seed * 16807) % 2147483647) % n;
    const tol = Math.max(0.9, R * 0.025), hyps = [];
    for (let it = 0; it < 500; it++) {
      const p = all[rnd(all.length)], q = all[rnd(all.length)], s = all[rnd(all.length)];
      if (p.k === q.k || q.k === s.k || p.k === s.k) continue;
      const c = circ3(p, q, s);
      if (!c || c.r < R * 0.78 || c.r > R * 1.28 || Math.hypot(c.cx - x, c.cy - y) > R * 0.35) continue;
      let cnt = 0; for (const ray of rays) for (const e of ray) if (Math.abs(Math.hypot(e.x - c.cx, e.y - c.cy) - c.r) < tol) { cnt++; break; }
      hyps.push({ ...c, cnt });
    }
    if (!hyps.length) return null;
    hyps.sort((a, b) => b.cnt - a.cnt);
    const top = hyps[0].cnt, cand = [];
    for (const h of hyps) {
      if (h.cnt < top * 0.55 || cand.length >= 30) break;
      if (cand.some(c => Math.abs(c.r - h.r) < tol && Math.hypot(c.cx - h.cx, c.cy - h.cy) < tol)) continue;
      cand.push(h);
    }
    for (const c of cand) c.score = ringContrast(P, c);
    cand.sort((a, b) => b.score - a.score);
    // keep the outline found before unless another circle has a clearly stronger metal-to-ground change
    let best = cand[0];
    if (prev) { const ps = ringContrast(P, prev); if (best.score < ps * 1.1) return null; }
    const inl = [];
    for (const ray of rays) { let pick = null, d0 = tol; for (const e of ray) { const d = Math.abs(Math.hypot(e.x - best.cx, e.y - best.cy) - best.r); if (d < d0) { d0 = d; pick = e; } } if (pick) inl.push(pick); }
    const fit = fitCircle(inl); if (!fit) return null;
    fit.quality = inl.length / rays.length; fit.pts = inl; fit.contrast = best.score;
    return fit;
  }

  // ---- sub-pixel edge ----
  // The strongest-gradient point along a ray is pulled outward or inward when the ball is shaded (darker or brighter
  // towards its rim), which makes the whole outline slightly too big or too small and every distance a little short or long.
  // The edge of an object is where the brightness is half-way between the inside and the outside, so each outline point is
  // moved along its ray to the place where the unsmoothed profile crosses the mean of the levels just inside and just outside
  // (brightness or colour saturation, whichever changes more there).
  function subpixEdges(P, fit) {
    if (!fit || !fit.pts || fit.pts.length < 8) return fit;
    const { w, h, cR, cG, cB } = P, cx = fit.cx, cy = fit.cy;
    if (!cR) return fit;
    const step = 0.125, half = 2.5, N = Math.round(2 * half / step) + 1, i0 = Math.round(half / step);
    const out = [];
    for (const p of fit.pts) {
      const dx = p.x - cx, dy = p.y - cy, r0 = Math.hypot(dx, dy); if (!(r0 > 3)) { out.push(p); continue; }
      const c = dx / r0, s = dy / r0, col = [];
      for (let k = 0; k < N; k++) { const r = r0 - half + k * step, x = cx + r * c, y = cy + r * s; col.push([bil(cR, w, h, x, y), bil(cG, w, h, x, y), bil(cB, w, h, x, y)]); }
      // colour just inside and just outside the edge
      const mean = (a, b) => { const m = [0, 0, 0]; let n = 0; for (let k = Math.round((a + half) / step); k <= Math.round((b + half) / step); k++) { for (let j = 0; j < 3; j++) m[j] += col[k][j]; n++; } return m.map(v => v / n); };
      const cin = mean(-2.0, -1.25), cout = mean(1.25, 2.0), d = [0, 1, 2].map(j => cout[j] - cin[j]), dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const jump = Math.sqrt(dd);
      if (jump < 12) { out.push(p); continue; }
      // a pixel on the edge is a mix of the two colours, so its position along inside->outside (0..1) is how much of it
      // lies outside; the edge is where this reaches one half
      const t = col.map(v => ((v[0] - cin[0]) * d[0] + (v[1] - cin[1]) * d[1] + (v[2] - cin[2]) * d[2]) / dd - 0.5);
      let pick = null;
      for (let q = 0; q <= Math.round(1.25 / step) && pick === null; q++) for (const i of [i0 - q, i0 + q]) {
        if (pick !== null || i < 0 || i + 1 >= N) continue;
        const a = t[i], b = t[i + 1];
        if (a === 0 || a * b < 0) pick = (i + (a === 0 ? 0 : a / (a - b))) * step - half;
      }
      if (pick === null) { out.push(p); continue; }
      const r = r0 + pick; out.push({ ...p, x: cx + r * c, y: cy + r * s, jump });
    }
    // where the ball's rim has nearly the colour of the ground the edge cannot be placed well: those points are left out
    // when enough clear ones remain
    const js = out.filter(p => p.jump).map(p => p.jump).sort((a, b) => a - b), jm = js[js.length >> 1] || 0;
    const clear = out.filter(p => !p.jump || p.jump >= 0.45 * jm);
    const use = clear.length >= 0.6 * out.length ? clear : out;
    const f2 = fitCircle(use); if (!f2) return fit;
    return { ...fit, cx: f2.cx, cy: f2.cy, r: f2.r, pts: use };
  }

  function refine(P, x, y, R, lo = 0.65, hi = 1.4) {
    let cx = x, cy = y, fit = null;
    for (let it = 0; it < 2; it++) {
      const rays = rayEdges(P, cx, cy, Math.max(2, R * lo), R * hi, 72);
      fit = ransac(rays, R * 0.72, R * 1.3, Math.max(0.9, R * 0.03));
      if (!fit) return null;
      cx = fit.cx; cy = fit.cy; lo = 0.7; hi = 1.3;
    }
    return fit;
  }
  // chromaticity at a point (bilinear)
  const chrAt = (P, x, y) => {
    const { w, h, chr } = P;
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return [0, 0];
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    const m = (o) => chr[2 * i + o] * (1 - fx) * (1 - fy) + chr[2 * (i + 1) + o] * fx * (1 - fy) + chr[2 * (i + w) + o] * (1 - fx) * fy + chr[2 * (i + w + 1) + o] * fx * fy;
    return [m(0), m(1)];
  };
  function groundChr(P) {
    const rs = [], gs = [];
    for (let i = 0; i < P.w * P.h; i += 9) { rs.push(P.chr[2 * i]); gs.push(P.chr[2 * i + 1]); }
    const med = a => a.sort((p, q) => p - q)[a.length >> 1];
    return [med(rs), med(gs)];
  }
  // the jack is found by its colour: walk out from the centre until the colour turns into ground colour
  function jackFromColour(P, x, y, rmax, ground) {
    let ref = [0, 0], n = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const c = chrAt(P, x + a, y + b); ref[0] += c[0]; ref[1] += c[1]; n++; }
    ref = [ref[0] / n, ref[1] / n];
    if (Math.hypot(ref[0] - ground[0], ref[1] - ground[1]) < 0.025) return null;
    const pts = [];
    for (let k = 0; k < 72; k++) {
      const t = 2 * Math.PI * k / 72, c = Math.cos(t), s = Math.sin(t);
      let prev = 1;
      for (let r = 1; r <= rmax; r += 0.5) {
        const q = chrAt(P, x + r * c, y + r * s);
        const dr = Math.hypot(q[0] - ref[0], q[1] - ref[1]), dg = Math.hypot(q[0] - ground[0], q[1] - ground[1]);
        const m = dg / (dg + dr + 1e-9);
        if (m < 0.5) { const rr = r - 0.5 * (0.5 - m) / Math.max(1e-6, prev - m); pts.push({ x: x + rr * c, y: y + rr * s, s: 1, k }); break; }
        prev = m;
      }
    }
    if (pts.length < 30) return null;
    const rough = ransac(pts.map(p => [p]), 2, rmax, 1.0, 200);
    if (!rough || rough.quality < 0.4) return null;
    // sharpen the outline with brightness/saturation edges close to the colour outline
    const rays = rayEdges(P, rough.cx, rough.cy, rough.r * 0.7, rough.r * 1.3, 72);
    const fine = ransac(rays, rough.r * 0.8, rough.r * 1.2, 0.8);
    return fine && fine.quality > 0.5 ? fine : rough;
  }

  // jack: a small blob whose colour differs strongly from the ground
  function findJack(P) {
    const { w, h, chr, sat } = P, n = w * h, ground = groundChr(P);
    const score = new Float32Array(n);
    for (let i = 0; i < n; i++) score[i] = Math.hypot(chr[2 * i] - ground[0], chr[2 * i + 1] - ground[1]) * sat[i];
    const sample = []; for (let i = 0; i < n; i += 13) sample.push(score[i]);
    sample.sort((a, b) => a - b);
    const thr = Math.max(0.02, sample[Math.floor(sample.length * 0.997)]);
    const lab = new Uint8Array(n), blobs = [], stack = [];
    for (let i = 0; i < n; i++) {
      if (score[i] < thr || lab[i]) continue;
      let area = 0, sx = 0, sy = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, ssum = 0;
      stack.push(i); lab[i] = 1;
      while (stack.length) {
        const j = stack.pop(), x = j % w, y = (j / w) | 0;
        area++; sx += x; sy += y; ssum += score[j];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < n && !lab[k] && score[k] >= thr * 0.7) { lab[k] = 1; stack.push(k); }
      }
      blobs.push({ area, cx: sx / area, cy: sy / area, bw: x1 - x0 + 1, bh: y1 - y0 + 1, mean: ssum / area });
    }
    const L = Math.max(w, h);
    const cand = blobs.filter(b => b.area > 25 && b.bw < L * 0.06 && b.bh < L * 0.06 && b.bw / b.bh > 0.55 && b.bw / b.bh < 1.8 && b.area / (b.bw * b.bh) > 0.4);
    cand.sort((a, b) => b.mean * Math.sqrt(b.area) - a.mean * Math.sqrt(a.area));
    for (const b of cand.slice(0, 5)) {
      const f = jackFromColour(P, b.cx, b.cy, Math.max(b.bw, b.bh) * 1.5, ground);
      if (f) return { ...f, auto: true };
    }
    return null;
  }
  // jack from a tap
  function jackAt(P, x, y) {
    const L = Math.max(P.w, P.h);
    const f = jackFromColour(P, x, y, L * 0.05, groundChr(P));
    if (f && Math.hypot(f.cx - x, f.cy - y) < f.r * 1.5) return f;
    return null;
  }

  // boules: circle Hough transform with gradient direction; the radius is known roughly from the jack
  function findBoules(P, R, jack) {
    const { w, h } = P, n = w * h;
    const pct = (A, q) => { const t = []; for (let i = 0; i < n; i += 11) t.push(A[i]); t.sort((a, b) => a - b); return t[Math.floor(t.length * q)]; };
    const edge = new Float32Array(n);
    for (let i = 0; i < n; i++) edge[i] = Math.max(P.mag[i], P.smag[i]);
    const strong = pct(edge, 0.95);
    const acc = new Float32Array(n);
    const r0 = Math.max(4, Math.floor(R * 0.78)), r1 = Math.ceil(R * 1.25);
    for (const [GX, GY, M] of [[P.gx, P.gy, P.mag], [P.sx, P.sy, P.smag]]) {
      const thr = pct(M, 0.9);
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
        const i = y * w + x, m = M[i];
        if (m < thr) continue;
        const dx = GX[i] / m, dy = GY[i] / m, wt = Math.min(m, 4 * thr) / thr;
        for (let r = r0; r <= r1; r++) for (let sg = -1; sg <= 1; sg += 2) {
          const X = (x + sg * dx * r) | 0, Y = (y + sg * dy * r) | 0;
          if (X > 0 && Y > 0 && X < w && Y < h) acc[Y * w + X] += wt;
        }
      }
    }
    const sm = new Float32Array(n), k = 2;
    for (let y = k; y < h - k; y++) for (let x = k; x < w - k; x++) {
      let s = 0; for (let b = -k; b <= k; b++) for (let a = -k; a <= k; a++) s += acc[(y + b) * w + x + a];
      sm[y * w + x] = s;
    }
    // local maxima of the accumulator, then keep the strongest one in each neighbourhood
    const cand = [], win = Math.max(3, Math.round(R * 0.6)), minV = 3 * Math.PI * R;
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
      const i = y * w + x, v = sm[i];
      if (v < minV) continue;
      if (v < sm[i - 1] || v < sm[i + 1] || v < sm[i - w] || v < sm[i + w] || v < sm[i - w - 1] || v < sm[i - w + 1] || v < sm[i + w - 1] || v < sm[i + w + 1]) continue;
      cand.push({ x, y, v });
    }
    cand.sort((a, b) => b.v - a.v);
    const peaks = [];
    for (const c of cand) { if (peaks.every(p => Math.hypot(p.x - c.x, p.y - c.y) > win)) peaks.push(c); if (peaks.length >= 400) break; }
    peaks.sort((a, b) => b.v - a.v);
    const found = [];
    for (const p of peaks.slice(0, 300)) {
      if (jack && Math.hypot(p.x - jack.cx, p.y - jack.cy) < R) continue;
      if (found.some(f => Math.hypot(f.cx - p.x, f.cy - p.y) < R * 1.4)) continue;
      const f = refine(P, p.x, p.y, R);
      if (!f || f.quality < 0.6 || f.strength < strong) continue;
      if (jack && Math.hypot(f.cx - jack.cx, f.cy - jack.cy) < f.r + jack.r * 0.5) continue;
      if (found.some(q => Math.hypot(q.cx - f.cx, q.cy - f.cy) < (q.r + f.r) * 0.85)) continue;
      found.push({ ...f, votes: p.v });
      if (found.length >= 13) break;
    }
    // second route for textured ground (gravel): a steel ball is a smooth patch among busy stones.
    // smooth patches are found at any size, so balls near and far from a tilted camera are both caught.
    const busy = pct(P.mag, 0.5) / Math.max(1, pct(P.mag, 0.95)) > 0.3;   // ground covered in small stones
    for (const c of busy ? smoothBlobs(P, R) : []) {
      if (found.length >= 13) break;
      if (jack && Math.hypot(c.x - jack.cx, c.y - jack.cy) < c.r + jack.r) continue;
      if (found.some(q => Math.hypot(q.cx - c.x, q.cy - c.y) < q.r + c.r * 0.5)) continue;
      const f = refine(P, c.x, c.y, c.r, 0.55, 1.6);
      if (!f || f.quality < 0.5 || f.strength < strong * 0.5 || Math.hypot(f.cx - c.x, f.cy - c.y) > f.r * 0.6) continue;
      if (smoothRatio(P, f.cx, f.cy, f.r) > 0.52) continue;
      if (jack && Math.hypot(f.cx - jack.cx, f.cy - jack.cy) < f.r + jack.r * 0.5) continue;
      if (found.some(q => Math.hypot(q.cx - f.cx, q.cy - f.cy) < (q.r + f.r) * 0.85)) continue;
      found.push({ ...f, votes: 0, smooth: true, ratio: smoothRatio(P, f.cx, f.cy, f.r) });
    }
    found.peaks = peaks; found.sm = sm; found.win = win;
    return found;
  }

  // integral image of the edge strength, cached on P
  function edgeInt(P) {
    if (P.EI) return P.EI;
    const { w, h, mag } = P, I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += mag[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    P.EI = I; return I;
  }
  function boxMean(P, x0, y0, x1, y1) {
    const { w, h } = P, I = edgeInt(P);
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(w, Math.round(x1)); y1 = Math.min(h, Math.round(y1));
    const A = Math.max(1, (x1 - x0) * (y1 - y0));
    return { s: I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0], A };
  }
  // edge activity inside the ball divided by the activity of the ring of ground around it
  function smoothRatio(P, x, y, r) {
    const a = r * 0.55, inn = boxMean(P, x - a, y - a, x + a, y + a);
    const big = boxMean(P, x - 2 * r, y - 2 * r, x + 2 * r, y + 2 * r), mid = boxMean(P, x - 1.1 * r, y - 1.1 * r, x + 1.1 * r, y + 1.1 * r);
    const around = (big.s - mid.s) / Math.max(1, big.A - mid.A);
    return around > 0 ? (inn.s / inn.A) / around : 9;
  }
  function smoothBlobs(P, R) {
    const { w, h } = P, n = w * h, s = Math.max(2, Math.round(R * 0.2));
    const T = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = boxMean(P, x - s, y - s, x + s + 1, y + s + 1); T[y * w + x] = b.s / b.A; }
    const smp = []; for (let i = 0; i < n; i += 13) smp.push(T[i]); smp.sort((a, b) => a - b);
    const thr = 0.45 * smp[smp.length >> 1];
    const lab = new Int32Array(n), out = [], st = [];
    let id = 0;
    for (let i = 0; i < n; i++) {
      if (lab[i] || T[i] >= thr) continue;
      id++; lab[i] = id; st.push(i);
      let A = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (st.length) {
        const j = st.pop(), x = j % w, y = (j / w) | 0;
        A++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const k of [j - 1, j + 1, j - w, j + w]) {
          if (k < 0 || k >= n || lab[k] || T[k] >= thr) continue;
          if ((k === j - 1 && x === 0) || (k === j + 1 && x === w - 1)) continue;
          lab[k] = id; st.push(k);
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, r = Math.sqrt(A / Math.PI) + s;
      if (r < R * 0.35 || r > R * 2.8 || A / (bw * bh) < 0.5 || bw / bh < 0.55 || bw / bh > 1.8) continue;
      out.push({ x: sx / A, y: sy / A, r, A });
    }
    return out.sort((a, b) => b.A - a.A).slice(0, 40);
  }

  function bouleAt(P, x, y, R) { const f = refine(P, x, y, R, 0.5, 1.5); return f && f.quality > 0.45 ? f : null; }

  // ---------- mathematics of the measurement ----------
  // camera frame: x to the right of the image, y down the image, z along the lens axis.
  // n = unit vector pointing straight down (gravity) written in the camera frame; n = (0, 0, 1) when the phone is level.
  // from the phone's tilt sensor: beta (top edge raised +) and gamma (right edge lowered +), in degrees;
  // a = screen rotation (0, 90, 180, 270) so the vector follows the picture's own x and y.
  function downFromTilt(beta, gamma, a) {
    const B = beta * Math.PI / 180, G = gamma * Math.PI / 180, A = (a || 0) * Math.PI / 180;
    const x = Math.sin(G) * Math.cos(B), y = Math.sin(B), z = Math.cos(G) * Math.cos(B);
    return [x * Math.cos(A) + y * Math.sin(A), -x * Math.sin(A) + y * Math.cos(A), z];
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = a => { const m = Math.hypot(a[0], a[1], a[2]); return [a[0] / m, a[1] / m, a[2] / m]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // small linear solver (Gaussian elimination with partial pivoting)
  function solveN(A, b) {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }

  // ground direction from the sizes of the balls (picture without sensor data).
  // every ball centre P = q·fD/d lies at height D/2 above the ground:  n·P + D/2 = H.
  // unknowns n = (nx, ny, sqrt(1 - nx² - ny²)), H and, once balls of team B are marked, the ratio s of their size to
  // the size in the settings (the two teams often play with balls of different size). Least squares, Gauss-Newton.
  function groundFromSizes(pts) {
    if (pts.length < 3) return null;
    // the centres must not lie on one line in the picture
    const mx = pts.reduce((s, p) => s + p.q[0], 0) / pts.length, my = pts.reduce((s, p) => s + p.q[1], 0) / pts.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of pts) { const dx = p.q[0] - mx, dy = p.q[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const tr = sxx + syy, det = sxx * syy - sxy * sxy, lmin = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
    if (lmin / pts.length < (pts.minSpread || 0.0012)) return null;              // spread across less than about ±2° in the short direction
    const nB = pts.filter(p => p.team === 'B').length, nOther = pts.length - nB;
    const freeB = nB >= 2 && nOther >= 3;                       // enough points to also find the size of team B
    // write w = n/H. For a ball of known size:  w·P = 1 - D/(2H).
    // For team B (size s·D, unknown s) the centre is s·P, so  w·P - c = -D/(2H)  with c = 1/s.
    // Both are linear in (w, c); H on the right is updated and the system solved again.
    // pitchOnly: the photo was taken by a person tilting the phone up or down only (no sideways tilt), so the ground's
    // direction has no left-right part: w = (0, wy, wz). One unknown fewer makes the answer much steadier.
    const po = !!pts.pitchOnly, K = (po ? 2 : 3) + (freeB ? 1 : 0);
    let H = pts.map(p => p.P[2] + p.D / 2).sort((a, b) => a - b)[pts.length >> 1], w = null, cB = 1;
    // all balls of one size: their centres lie on one plane at height D/2, so with v = n/(H - D/2) every centre gives
    // v·P = 1, a linear system solved once by least squares (normal equations); then H - D/2 = 1/|v| and n = v/|v|
    const same = !freeB && pts.every(p => p.D === pts[0].D);
    if (same) {
      const A = Array.from({ length: K }, () => new Array(K).fill(0)), b = new Array(K).fill(0);
      for (const p of pts) { const row = po ? [p.P[1], p.P[2]] : [p.P[0], p.P[1], p.P[2]]; for (let i = 0; i < K; i++) { b[i] += row[i]; for (let k = 0; k < K; k++) A[i][k] += row[i] * row[k]; } }
      const s = solveN(A, b); if (!s) return null;
      const v = po ? [0, s[0], s[1]] : s, m = Math.hypot(v[0], v[1], v[2]); if (!(m > 0)) return null;
      w = v; H = 1 / m + pts[0].D / 2;
    }
    for (let it = 0; it < (same ? 0 : 6); it++) {
      const A = Array.from({ length: K }, () => new Array(K).fill(0)), b = new Array(K).fill(0);
      for (const p of pts) {
        const isB = freeB && p.team === 'B';
        const row = po ? [p.P[1], p.P[2]] : [p.P[0], p.P[1], p.P[2]]; if (freeB) row.push(isB ? -1 : 0);
        const rhs = (isB ? 0 : 1) - p.D / (2 * H);
        for (let i = 0; i < K; i++) { b[i] += row[i] * rhs; for (let k = 0; k < K; k++) A[i][k] += row[i] * row[k]; }
      }
      const s = solveN(A, b); if (!s) return null;
      w = po ? [0, s[0], s[1]] : s.slice(0, 3); if (freeB) cB = s[K - 1];
      const m = Math.hypot(w[0], w[1], w[2]); if (!(m > 0)) return null;
      H = 1 / m;
    }
    const sB = freeB ? 1 / cB : 1;
    if (sB < 0.8 || sB > 1.25) return null;
    const n = unit(w);
    if (n[2] < 0.08) return null;
    const res = pts.map(p => { const sc = p.team === 'B' && freeB ? sB : 1; return dot(n, p.P) * sc + p.D * sc / 2 - H; });
    const rms = Math.sqrt(res.reduce((s, v) => s + v * v, 0) / pts.length);
    const deg = Math.acos(n[2]) * 180 / Math.PI;
    if (deg > 85 || rms > 0.03 * H) return null;
    return { n, H, rms, deg, sB: freeB ? sB : null };
  }

  // pinhole camera: a ball of true diameter D whose centre is at depth z along the lens axis looks d = fD/z pixels wide.
  // its centre in the camera frame is P = z·q with q = ((u - u0)/f, (v - v0)/f, 1).
  // the centre lies at height r above the ground, so along n it is H - r below the lens:  t·(n·q) = H - r.
  // ---- a ball seen by a pinhole camera ----
  // The outline of a sphere in a photo is not a circle unless the ball is in the middle of the picture: the rays from the
  // lens that touch the ball form a cone. Every outline point gives a unit ray p, and all of them make the same angle α with
  // the cone's axis a (the direction of the ball's centre):  p·a = cos α.  Writing w = a / cos α this is p·w = 1, a linear
  // system of three unknowns solved by least squares (3x3 normal equations). The centre then lies at distance R / sin α.
  function fitCone(pts, f, u0, v0) {
    let rays = pts.map(p => { const x = (p.x - u0) / f, y = (p.y - v0) / f, m = Math.hypot(x, y, 1); return [x / m, y / m, 1 / m]; });
    const solve = R => {
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      for (const r of R) for (let i = 0; i < 3; i++) { b[i] += r[i]; for (let k = 0; k < 3; k++) A[i][k] += r[i] * r[k]; }
      const s = solve3(A, b); return s ? s.x : null;
    };
    let w = solve(rays); if (!w) return null;
    // points far from the cone found (a speck of gravel, the edge of a shadow) are left out and the cone is found again
    for (let it = 0; it < 2 && rays.length > 12; it++) {
      const e = rays.map(r => r[0] * w[0] + r[1] * w[1] + r[2] * w[2] - 1), ae = e.map(Math.abs).sort((a, b) => a - b);
      const sig = 1.4826 * ae[ae.length >> 1] + 1e-12, keep = rays.filter((r, i) => Math.abs(e[i]) < 2.5 * sig);
      if (keep.length < 0.7 * rays.length || keep.length === rays.length) break;
      const w2 = solve(keep); if (!w2) break; rays = keep; w = w2;
    }
    const s = { x: w };
    const m = Math.hypot(s.x[0], s.x[1], s.x[2]), cosA = 1 / m;
    if (!(cosA < 1)) return null;
    const sinA = Math.sqrt(1 - cosA * cosA);
    // how far the outline points stray from the cone, as a fraction of the ball's angular radius (small for a real ball)
    const dev = rays.map(r => Math.abs(r[0] * w[0] + r[1] * w[1] + r[2] * w[2] - 1)).sort((a, b) => a - b);
    const rel = dev[dev.length >> 1] * cosA / sinA / Math.asin(sinA);
    return { a: s.x.map(v => v / m), cosA, sinA, rel, used: rays.length / pts.length };
  }
  function coneOutline(a, cosA, sinA, f, u0, v0, N) {
    const t = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], e1 = unit(cross(a, t)), e2 = cross(a, e1), out = [];
    for (let k = 0; k < (N || 72); k++) {
      const th = 2 * Math.PI * k / (N || 72), c = Math.cos(th), s = Math.sin(th);
      const d = [0, 1, 2].map(i => a[i] * cosA + (e1[i] * c + e2[i] * s) * sinA);
      if (d[2] > 1e-6) out.push({ x: u0 + f * d[0] / d[2], y: v0 + f * d[1] / d[2] });
    }
    return out;
  }
  // direction of the centre (unit vector a) and the ball's angular radius, from its outline points when they are known
  function sight(c, st) {
    const { f, u0, v0 } = st;
    if (c.pts && c.pts.length >= 8) { const k = fitCone(c.pts, f, u0, v0); if (k) return k; }
    const q = [(c.cx - u0) / f, (c.cy - v0) / f, 1], m = Math.hypot(q[0], q[1], 1), t = Math.atan(c.r / f);
    return { a: q.map(v => v / m), cosA: Math.cos(t), sinA: Math.sin(t) };
  }

  function measureOnce(st) {
    const { jack, balls, Dj, Db } = st;
    if (!jack) return null;
    // the team a ball is marked with is only for scoring: it must never change the geometry, so it is not passed on here
    const pts = [{ c: jack, D: Dj, team: 'J' }, ...balls.map(b => ({ c: b, D: Db }))];
    const G = st.ground;                     // ground kept from before a hand adjustment (direction n, height H)
    if (!G) balls.forEach(b => { b.outlier = false; });
    for (const p of pts) {
      p.s = p.c.sight || sight(p.c, st);
      const L = p.D / 2 / p.s.sinA;                              // lens to the ball's centre
      p.P = p.s.a.map(v => v * L); p.q = p.s.a.map(v => v / p.s.a[2]);
    }
    let n = [0, 0, 1], tiltSrc = 'level', fit = null;
    if (G) { n = G.n; tiltSrc = G.src; }
    else if (st.tilt) { n = unit(downFromTilt(st.tilt.b, st.tilt.g, st.tilt.a)); tiltSrc = 'sensor'; }
    else if (st.autoTilt !== false) {
      // the ground can be fitted reliably only with several balls spread over the picture; otherwise use the tilt-free method
      // the ground is found from the boules only (three or more): the jack is small in the picture, so its size is the least
      // reliable; it is then placed on that ground from its direction alone
      // boules cut by the picture's edge or covered by another are left out of the ground fit when enough others remain
      // a ball whose outline the user set by hand is measured on the ground found from the others, so adjusting one ball
      // changes only that ball's distance; balls cut by the picture's edge or covered by another are left out too
      let use = pts.slice(1).filter(p => !p.c.hidden && !p.c.manual);
      if (use.length < 3) use = pts.slice(1).filter(p => !p.c.manual);
      if (use.length < 3) use = pts.slice(1);
      // a "ball" whose size does not fit the ground found from the others (a stone, a shadow, another object) is left out:
      // the ground is fitted with every choice of up to two balls left out, and the fit that agrees with the most balls
      // (height within 1.2 % of H) is kept; ties go to the smaller spread. The fit is then repeated with those balls only.
      fit = null;
      if (use.length >= 3) {
        const opt = { minSpread: 0.00002, pitchOnly: !!st.pitchOnly }, N = use.length, maxDrop = Math.min(2, N - 3);
        const tryFit = list => groundFromSizes(Object.assign(list.slice(), opt));
        let best = null;
        const consider = drop => {
          const g = tryFit(use.filter((_, k) => !drop.includes(k))); if (!g) return;
          const ok = use.map(p => Math.abs(dot(g.n, p.P) + p.D / 2 - g.H) < 0.012 * g.H), cnt = ok.filter(Boolean).length;
          if (!best || cnt > best.cnt || (cnt === best.cnt && g.rms < best.g.rms)) best = { g, ok, cnt };
        };
        consider([]);
        if (maxDrop >= 1 && (!best || best.cnt < N)) for (let i = 0; i < N; i++) consider([i]);
        if (maxDrop >= 2 && (!best || best.cnt < N - 1)) for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) consider([i, j]);
        if (best && best.cnt >= 3) {
          const keep = use.filter((_, k) => best.ok[k]);
          use.forEach((p, k) => { if (!best.ok[k]) p.c.outlier = true; });
          fit = tryFit(keep) || best.g;
        }
      }
      if (fit) { n = fit.n; tiltSrc = 'size'; }
      else {
        // too few balls for a trustworthy ground: measure without the tilt, and give the tilt only as a rough figure
        const m = measureDirect(st, pts), g = pts.length >= 3 ? groundFromSizes(Object.assign(pts.slice(), { pitchOnly: !!st.pitchOnly })) : null;
        if (g) { m.tiltDeg = g.deg; m.tiltRough = true; m.cam.n = g.n; m.cam.e1 = unit([1 - g.n[0] * g.n[0], -g.n[0] * g.n[1], -g.n[0] * g.n[2]]); m.cam.e2 = cross(g.n, m.cam.e1); }
        return m;
      }
    }
    const Hs = pts.map(p => { const sc = fit && fit.sB && p.team === 'B' ? fit.sB : 1; return dot(n, p.P) * sc + p.D * sc / 2; });
    // with the tilt from the sensor every boule gives its own camera height; one far from the others is not a boule of the
    // set size (a stone, a shadow, a ball far off at the picture's edge) and is left out like the outliers above
    if (!G) {
      const idx = pts.map((p, i) => i).filter(i => i > 0 && !pts[i].c.outlier && !pts[i].c.manual);
      if (idx.length >= 3) {
        const med = idx.map(i => Hs[i]).sort((a, b) => a - b)[idx.length >> 1];
        const dev = idx.map(i => Math.abs(Hs[i] - med)), md = dev.slice().sort((a, b) => a - b)[dev.length >> 1];
        idx.forEach((i, k) => { if (dev[k] > Math.max(0.05 * med, 4 * md)) pts[i].c.outlier = true; });
      }
    }
    const Hsorted = Hs.slice().sort((a, b) => a - b);
    // balls marked as team B may be of another size: when their size is not solved, take H from the other balls only
    const useB = (fit && fit.sB) || !pts.some(p => p.team === 'B');
    // camera height from the balls measured automatically; hand-set ones only when there is no other
    let Href = pts.map((p, i) => Hs[i]).filter((v, i) => i > 0 && !pts[i].c.outlier && !pts[i].c.manual && (useB || pts[i].team !== 'B')).sort((a, b) => a - b);
    if (!Href.length) Href = pts.map((p, i) => Hs[i]).filter((v, i) => i > 0 && !pts[i].c.outlier).sort((a, b) => a - b);
    if (!Href.length) Href.push(Hs[0]);
    // median (for an even number of values, the mean of the two in the middle)
    const k2 = Href.length >> 1, H = G ? G.H : Href.length % 2 ? Href[k2] : (Href[k2 - 1] + Href[k2]) / 2;
    const e1 = unit([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]), e2 = cross(n, e1);
    // real radius: the centre is H - r below the lens along n and r / sin α from the lens, so r (n·a / sin α + 1) = H
    const place = p => {
      const na = dot(n, p.s.a), r = H * p.s.sinA / (na + p.s.sinA), t = (H - r) / na, W = p.s.a.map(v => v * t);
      return { r, X: dot(W, e1), Y: dot(W, e2) };
    };
    const J = place(pts[0]);
    // size of each object if the camera is as high as the jack says (the jack's size is known): used to drop stones and
    // other things that are not boules; it does not depend on the other balls
    const sizeAt = (p, Hc) => { const na = dot(n, p.s.a); return 2 * Hc * p.s.sinA / (na + p.s.sinA); };
    const out = balls.map((b, i) => {
      const B = place(pts[i + 1]), centre = Math.hypot(B.X - J.X, B.Y - J.Y);
      return { ...b, idx: i, ...B, centre, edge: centre - B.r - J.r, H: Hs[i + 1], outlier: !!b.outlier,
        dJack: sizeAt(pts[i + 1], Hs[0]), round: pts[i + 1].s.rel };
    });
    const spread = Hs.length > 2 ? (Hsorted[Hsorted.length - 1] - Hsorted[0]) / H : 0;
    const tiltDeg = Math.acos(Math.min(1, n[2])) * 180 / Math.PI;
    // camera model, so that a circle lying flat around the jack can be drawn into the picture (it shows as an ellipse)
    const P0 = [0, 1, 2].map(k => J.X * e1[k] + J.Y * e2[k] + (H - J.r) * n[k]);
    const cam = { n, e1, e2, P0, f: st.f, u0: st.u0, v0: st.v0 };
    return { H, Hs, J: { ...J, H: Hs[0] }, balls: out, spread, n, tiltDeg, tiltSrc, sizeB: fit && fit.sB ? fit.sB * Db : null, cam };
  }

  // tilt-free measurement: the centres P are known in 3D from the cones above. The ground is flat, so two centres differ in
  // height by exactly r - r0 whatever the camera's tilt; the distance along the ground is sqrt(|P - P0|² - (r - r0)²).
  function measureDirect(st, pts) {
    const { jack, balls, Dj, Db } = st;
    if (!pts) {
      pts = [{ c: jack, D: Dj }, ...balls.map(b => ({ c: b, D: Db }))];
      for (const p of pts) { p.s = p.c.sight || sight(p.c, st); p.P = p.s.a.map(v => v * p.D / 2 / p.s.sinA); }
    }
    const J = pts[0].P, rj = Dj / 2;
    const out = balls.map((b, i) => {
      const r = Db / 2, B = pts[i + 1].P;
      const d3 = Math.hypot(B[0] - J[0], B[1] - J[1], B[2] - J[2]), centre = Math.sqrt(Math.max(0, d3 * d3 - (r - rj) * (r - rj)));
      return { ...b, idx: i, r, X: B[0], Y: B[1], Z: B[2], centre, edge: centre - r - rj, H: null };
    });
    return { H: null, Hs: [], J: { r: rj, X: J[0], Y: J[1], Z: J[2] }, balls: out, spread: 0, n: null, tiltDeg: 0, tiltSrc: 'direct', cam: { n: null, P0: J, f: st.f, u0: st.u0, v0: st.v0 } };
  }

  // measurement with its uncertainty: the same calculation is repeated with the inputs moved by their likely errors
  // (edge points ±0.5 px, f by fSigma, sensor tilt ±0.7°); the spread of the answers is the ± shown to the user.
  // Two balls cannot overlap, so a negative edge-to-edge distance is reported as 0 (touching) and flagged.
  function measure(st) {
    // a circle cut by the picture's edge or covered by another ball is measured less well: larger error for it
    const all = [st.jack, ...st.balls];
    const hidden = c => (st.w && (c.cx - c.r < 0 || c.cy - c.r < 0 || c.cx + c.r > st.w || c.cy + c.r > st.h)) ||
      all.some(o => o !== c && Math.hypot(o.cx - c.cx, o.cy - c.cy) < (o.r + c.r) * 0.98);
    all.forEach(c => { c.hidden = hidden(c); });
    const m = measureOnce(st);
    if (!m) return null;
    // each ball has its own stream of random numbers (seeded from its place in the picture and the repetition number),
    // so changing one ball's outline does not change the random draws, and so the ±, of the other balls
    let seed = 987654321;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const reseed = (k, c) => { seed = (Math.abs(Math.round(c.cx * 7919 + c.cy * 104729) + k * 1299709) % 2147483646) + 1; for (let j = 0; j < 3; j++) rnd(); };
    const gauss = () => { let u = 0; for (let k = 0; k < 6; k++) u += rnd(); return (u - 3) / Math.SQRT1_2 * 0.5774; };
    const N = st.samples || 60, sp = 0.5, fs = st.fSigma === undefined ? 0.15 : st.fSigma;

    const sig = c => c.hidden ? Math.max(sp, 0.03 * c.r) : sp;
    // outline points known: resample them (bootstrap), which carries the real scatter of the edge into the answer
    const jig = c => {
      const s = sig(c);
      if (c.pts && c.pts.length >= 8) {
        const P = c.pts, extra = s > sp ? s : 0;
        const bias = gauss() * 0.12, cx = c.cx, cy = c.cy;         // the whole outline a little too big or too small (sub-pixel edges: about 0.1 px)
        return { ...c, pts: P.map(() => { const p = P[Math.floor(rnd() * P.length)], dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1; return { x: p.x + dx / d * bias + gauss() * extra, y: p.y + dy / d * bias + gauss() * extra }; }) };
      }
      return { ...c, cx: c.cx + gauss() * s, cy: c.cy + gauss() * s, r: Math.max(1, c.r + gauss() * s) };
    };
    const runs = m.balls.map(() => []);
    for (let k = 0; k < N; k++) {
      const one = c => { reseed(k, c); return jig(c); };
      const jack = one(st.jack), balls = st.balls.map(one);
      reseed(k, { cx: -1, cy: -1 });
      const s = { ...st, jack, balls, f: st.f * Math.exp(gauss() * fs) };
      if (st.tilt) s.tilt = { ...st.tilt, b: st.tilt.b + gauss() * 0.7, g: st.tilt.g + gauss() * 0.7 };
      const r = measureOnce(s); if (!r) continue;
      r.balls.forEach((b, i) => runs[i].push(b.edge));
    }
    m.balls.forEach((b, i) => {
      const v = runs[i]; const mean = v.reduce((a, x) => a + x, 0) / Math.max(1, v.length);
      b.unc = v.length > 5 ? Math.sqrt(v.reduce((a, x) => a + (x - mean) * (x - mean), 0) / (v.length - 1)) : 0;
      b.edgeRaw = b.edge;
      b.touch = b.edge < 0; b.hidden = st.balls[i].hidden || st.jack.hidden;
      if (b.edge < 0) b.edge = 0;
    });
    m.uncMax = Math.max(0, ...m.balls.filter(b => !b.outlier).map(b => b.unc));
    return m;
  }

  function groundRing(cam, R, z, rj, N) {
    if (!cam || !cam.n) return null;
    const { n, e1, e2, P0, f, u0, v0 } = cam, C = P0.map((v, k) => v - n[k] * (z - rj)), out = [];
    for (let i = 0; i <= (N || 96); i++) {
      const t = 2 * Math.PI * i / (N || 96), c = Math.cos(t), s = Math.sin(t), W = [0, 1, 2].map(k => C[k] + R * (c * e1[k] + s * e2[k]));
      out.push(W[2] > 1 ? { x: u0 + f * W[0] / W[2], y: v0 + f * W[1] / W[2] } : null);
    }
    return out;
  }

  function score(list) {
    const withTeam = list.filter(b => b.team).sort((a, b) => a.edge - b.edge);
    if (!withTeam.length) return null;
    const lead = withTeam[0].team, opp = withTeam.find(b => b.team !== lead);
    if (!opp) return { lead, pts: withTeam.length, opp: null };
    const pts = withTeam.filter(b => b.team === lead && b.edge < opp.edge).length;
    return { lead, pts, opp };
  }

  // synthetic photograph from a pinhole camera above a court (for testing and the demo)
  function scene(kind, tilt) {
    const w = 2000, h = 1500, f = 0.72 * w, H = 140, u0 = w / 2, v0 = h / 2;
    const cam = { X: 2, Y: -3 };
    // world: X, Y on the ground, height z; camera at height H looking down, optionally tilted (beta, gamma in degrees)
    const n = tilt ? unit(downFromTilt(tilt.b, tilt.g, 0)) : [0, 0, 1];
    const e1 = unit([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]), e2 = cross(n, e1);
    // a ground point (X, Y, z) relative to the camera is (X - cam.X)·e1 + (Y - cam.Y)·e2 + (H - z)·n in the camera frame
    // a tilted camera is moved so that the jack still appears in the middle of the picture
    if (tilt && Math.abs(e2[1]) > 0.2) cam.Y = (-cam.X * e1[1] + (H - 1.5) * n[1]) / e2[1];
    const toCam = (X, Y, z) => [0, 1, 2].map(k => (X - cam.X) * e1[k] + (Y - cam.Y) * e2[k] + (H - z) * n[k]);
    const proj = (X, Y, z) => { const P = toCam(X, Y, z); return { x: u0 + f * P[0] / P[2], y: v0 + f * P[1] / P[2], depth: P[2] }; };
    // exact outline of a sphere through the pinhole: the circle of rays that touch it, cut by the picture plane
    const outline = (C, R) => {
      const L = Math.hypot(C[0], C[1], C[2]), a = C.map(v => v / L), s = R / L, c = Math.sqrt(1 - s * s);
      const t1 = unit(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), t2 = cross(a, t1), pts = [];
      for (let k = 0; k < 96; k++) { const ph = 2 * Math.PI * k / 96, d = [0, 1, 2].map(i => c * a[i] + s * (Math.cos(ph) * t1[i] + Math.sin(ph) * t2[i])); pts.push({ x: u0 + f * d[0] / d[2], y: v0 + f * d[1] / d[2] }); }
      return pts;
    };
    const ball = (X, Y, D, team) => { const r = D / 2, c = proj(X, Y, r), sil = outline(toCam(X, Y, r), r); return { X, Y, D, r, team, px: c, pr: f * r / c.depth, sil }; };
    const jack = ball(0, 0, 3.0);
    const boules = kind === 'red'
      ? [ball(5.1, 4.0, 7.4, 'A'), ball(-6.9, 1.3, 7.4, 'B'), ball(1.5, -9.6, 7.4, 'A'), ball(-12, -10, 7.4, 'B'), ball(16, 6.5, 7.4, 'A'), ball(-3, 19, 7.4, 'B')]
      : [ball(6.0, 2.3, 7.4, 'A'), ball(-5.0, 5.0, 7.4, 'B'), ball(-2.0, -10.5, 7.4, 'A'), ball(14, -9, 7.4, 'B'), ball(-15, 12, 7.4, 'A'), ball(21, 15, 7.4, 'B')];
    boules.forEach(b => { b.edge = Math.hypot(b.X - jack.X, b.Y - jack.Y) - b.r - jack.r; });
    return { kind, w, h, f, H, u0, v0, jack, boules, tilt: tilt || null };
  }

  return { subpixEdges, fineOutline, ringContrast, groundRing, __direct: measureDirect, solve3, fitCircle, robustFit, prepare, findJack, jackAt, findBoules, bouleAt, measure, score, scene, downFromTilt, groundFromSizes, fitCone, coneOutline };
})();
if (typeof module !== 'undefined') module.exports = PQ;
