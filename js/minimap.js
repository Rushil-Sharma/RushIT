// Small flat drawings of a circuit: the menu thumbnails and the race minimap.
(function (R) {
  function drawMap(ctx, track, { line = 12, color = '#fff', edge = null, car = null, ghost = null, marks = [] } = {}) {
    const { width: W, height: H } = ctx.canvas, b = track.bounds, m = line + 4;
    const k = Math.min((W - m * 2) / (b.x1 - b.x0), (H - m * 2) / (b.y1 - b.y0));
    const ox = (W - (b.x1 - b.x0) * k) / 2 - b.x0 * k, oy = (H - (b.y1 - b.y0) * k) / 2 - b.y0 * k;
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const p of track.points) ctx.lineTo(p.x * k + ox, p.y * k + oy);
    ctx.closePath();
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = line * 2; ctx.stroke(); }
    ctx.strokeStyle = color; ctx.lineWidth = line; ctx.stroke();
    const dot = (x, y, r, fill) => {
      ctx.fillStyle = fill; ctx.strokeStyle = '#14213d'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x * k + ox, y * k + oy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };
    if (ghost) dot(ghost.x, ghost.y, 10, '#9fd8ff');
    for (const p of marks) { // numbered corners
      dot(p.x, p.y, 20, '#ffcb1f');
      ctx.fillStyle = '#14213d'; ctx.font = '700 24px Bahnschrift, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p.number, p.x * k + ox, p.y * k + oy + 1);
    }
    if (car) {
      dot(car.x, car.y, 13, car.color);
    }
  }
  R.drawMap = drawMap;
})(globalThis.RushIT = globalThis.RushIT || {});
