function drawScene(S) {
  const c = document.createElement('canvas'); c.width = S.w; c.height = S.h;
  const g = c.getContext('2d');
  let seed = S.kind === 'red' ? 5 : 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const red = S.kind === 'red';
  g.fillStyle = red ? '#a5553a' : '#c8b28a'; g.fillRect(0, 0, S.w, S.h);
  for (let k = 0; k < 26000; k++) {
    const x = rnd() * S.w, y = rnd() * S.h, s = 1.5 + rnd() * 6, t = rnd();
    g.fillStyle = red ? `rgb(${130 + t * 80 | 0},${60 + t * 50 | 0},${40 + t * 35 | 0})` : `rgb(${140 + t * 90 | 0},${120 + t * 80 | 0},${85 + t * 70 | 0})`;
    g.beginPath(); g.ellipse(x, y, s, s * (0.5 + rnd() * 0.5), rnd() * 3, 0, 7); g.fill();
  }
  const shade = (b) => {
    g.beginPath(); g.ellipse(b.px.x + b.pr * 0.35, b.px.y + b.pr * 0.4, b.pr * 1.02, b.pr * 0.92, 0.5, 0, 7);
    g.fillStyle = 'rgba(30,20,10,.38)'; g.fill();
  };
  S.boules.forEach(shade); shade(S.jack);
  S.boules.forEach((b, i) => {
    const gr = g.createRadialGradient(b.px.x - b.pr * 0.35, b.px.y - b.pr * 0.4, b.pr * 0.05, b.px.x, b.px.y, b.pr);
    gr.addColorStop(0, '#f4f6f7'); gr.addColorStop(0.35, '#a9b0b6'); gr.addColorStop(1, '#4b5157');
    g.beginPath(); b.sil.forEach((p, k) => k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(30,34,38,.55)'; g.lineWidth = Math.max(1.5, b.pr * 0.04);
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(b.px.x, b.px.y, b.pr * (0.3 + 0.22 * k), i + k, i + k + 1.6); g.stroke(); }
  });
  const j = S.jack, gj = g.createRadialGradient(j.px.x - j.pr * 0.3, j.px.y - j.pr * 0.3, j.pr * 0.1, j.px.x, j.px.y, j.pr);
  if (red) { gj.addColorStop(0, '#fff6a8'); gj.addColorStop(1, '#d9b400'); } else { gj.addColorStop(0, '#ffb070'); gj.addColorStop(1, '#d4470f'); }
  g.beginPath(); j.sil.forEach((p, k) => k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath(); g.fillStyle = gj; g.fill();
  return c;
}
