// Small flat drawings of a circuit: the menu thumbnails and the race minimap.
(function (R) {
  const roads = new WeakMap(); // the road never changes during a race, so the minimap draws it once
  function road(ctx, track, paint) {
    let r = roads.get(ctx);
    if (!r || r.track !== track) {
      r = { track, picture: Object.assign(document.createElement('canvas'), { width: ctx.canvas.width, height: ctx.canvas.height }) };
      paint(r.picture.getContext('2d')); roads.set(ctx, r);
    }
    ctx.drawImage(r.picture, 0, 0);
  }
  function drawMap(ctx, track, { line = 12, color = '#fff', edge = null, car = null, ghost = null, others = [], marks = [] } = {}) {
    const { width: W, height: H } = ctx.canvas, b = track.bounds, m = line + 4;
    const k = Math.min((W - m * 2) / (b.x1 - b.x0), (H - m * 2) / (b.y1 - b.y0));
    const ox = (W - (b.x1 - b.x0) * k) / 2 - b.x0 * k, oy = (H - (b.y1 - b.y0) * k) / 2 - b.y0 * k;
    ctx.clearRect(0, 0, W, H);
    const paint = (c) => {
      c.lineJoin = 'round';
      c.beginPath();
      for (const p of track.points) c.lineTo(p.x * k + ox, p.y * k + oy);
      c.closePath();
      if (edge) { c.strokeStyle = edge; c.lineWidth = line * 2; c.stroke(); }
      c.strokeStyle = color; c.lineWidth = line; c.stroke();
    };
    if (car) road(ctx, track, paint); else paint(ctx);
    const dot = (x, y, r, fill) => {
      ctx.fillStyle = fill; ctx.strokeStyle = '#14213d'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x * k + ox, y * k + oy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };
    for (const o of others) dot(o.x, o.y, 11, o.color);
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
