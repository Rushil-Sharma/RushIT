// Simple driver: used by the tests to prove that every track is drivable.
(function (R) {
  // Follows the suggested fastest line at its suggested speed.
  R.lineBot = function (car, line, profile) {
    const v = car.speed, target = profile.limit[(car.near.i + 1) % line.length];
    return { steer: R.steerAlong(car, line), throttle: v < target ? 1 : 0, brake: v > target + 12 ? 1 : 0, handbrake: false };
  };

  // Keeps to the middle of the road.
  R.botInput = function (car, track) {
    const s = car.near.s, v = Math.max(car.speed, 0);
    const aim = R.pointAt(track, s + 70 + v * 0.28);
    const off = R.wrapAngle(Math.atan2(aim.y - car.y, aim.x - car.x) - car.angle);

    // Slow enough now to still make every bend within braking distance?
    let target = Infinity;
    for (let d = 0; d < 700; d += 25) {
      const corner = R.cornerSpeed(car.spec, R.pointAt(track, s + d).radius) * 0.86;
      target = Math.min(target, Math.sqrt(corner ** 2 + 2 * car.spec.brake * 0.7 * d));
    }
    return {
      steer: Math.max(-1, Math.min(1, off * 3.5)),
      throttle: v < target ? 1 : 0,
      brake: v > target + 15 ? 1 : 0,
      handbrake: false,
    };
  };
})(globalThis.RushIT = globalThis.RushIT || {});
