// Arcade car handling. No drawing or input code in here.
(function (R) {
  const REVERSE_SPEED = 150;
  const FULL_STEER_SPEED = 160; // below this the car turns less, down to 0 at rest
  const HIGH_SPEED_UNDERSTEER = 0.4;

  R.NITRO_ON = false; // the one switch for nitro: its key, button, bar and speed boost
  const NITRO = { accel: 420, topSpeed: 1.25, burn: 1 / 2.8, trickle: 1 / 30, drift: 1 / 5 };
  const DRIFT_SLIP = 90; // sideways speed that counts as drifting

  const yawRate = (spec, speed) =>
    spec.turn * Math.min(Math.abs(speed) / FULL_STEER_SPEED, 1) *
    (1 - HIGH_SPEED_UNDERSTEER * Math.min(Math.abs(speed) / spec.topSpeed, 1));

  // Fastest speed at which the car can still follow a bend of this radius.
  const cornerSpeed = (spec, radius) => radius === Infinity ? Infinity :
    radius * spec.turn / (1 + radius * spec.turn * HIGH_SPEED_UNDERSTEER / spec.topSpeed);

  R.GRID = 90; // the grid is this far before the line
  // back and side: other places on the grid, for races with several cars.
  function createCar(spec, track, back = R.GRID, side = 0) {
    const p = R.pointAt(track, -back); p.x -= Math.sin(p.angle) * side; p.y += Math.cos(p.angle) * side;
    return { spec, x: p.x, y: p.y, angle: p.angle, vx: 0, vy: 0, steer: 0,
             speed: 0, slip: 0, nitro: 0.5, boosting: false, drifting: false, impact: 0, offRoad: false, near: R.nearest(track, p.x, p.y) };
  }

  // input: { throttle 0..1, brake 0..1, steer -1..1, handbrake bool, nitro bool }
  function stepCar(car, input, track, dt) {
    const spec = car.spec;
    const maxSteer = 7 * dt;
    car.steer += Math.max(-maxSteer, Math.min(maxSteer, input.steer - car.steer));

    // Drift assist: turning in eases off as the slide nears about 40 degrees,
    // so a held drift settles instead of spinning. Steering out is never limited.
    let slide = input.handbrake ? 1.25 : 1;
    const angle = Math.atan2(-car.slip, Math.abs(car.speed)) * Math.sign(car.steer);
    if (input.handbrake && angle > 0.3) slide *= Math.max(0, 1 - (angle - 0.3) / 0.5);
    car.angle += car.steer * yawRate(spec, car.speed) * slide * Math.sign(car.speed) * dt;

    // Split velocity into along-the-car and sideways parts.
    const c = Math.cos(car.angle), s = Math.sin(car.angle);
    let forward = car.vx * c + car.vy * s;
    let side = -car.vx * s + car.vy * c;

    const grip = spec.grip * (car.offRoad ? 1 - 0.45 * Math.min(spec.offroad, 1) : 1) * (input.handbrake ? 0.45 : 1);
    side *= Math.exp(-grip * dt);

    // Nitro runs until the tank is empty, and needs a little in it to light.
    car.boosting = R.NITRO_ON && !!input.nitro && car.nitro > (car.boosting ? 0 : 0.08);
    const topSpeed = spec.topSpeed * (car.boosting ? NITRO.topSpeed : 1);
    const throttle = car.boosting ? 1 : input.throttle;
    if (throttle > 0) {
      const push = spec.accel + (car.boosting ? NITRO.accel : 0);
      forward += throttle * push * (1 - (Math.max(forward, 0) / topSpeed) ** 2) * dt;
    }
    if (input.brake > 0) {
      if (forward > 0) forward = Math.max(0, forward - input.brake * spec.brake * dt);
      else forward = Math.max(-REVERSE_SPEED, forward - input.brake * spec.accel * 0.6 * dt);
    }
    if (input.handbrake) forward -= Math.sign(forward) * Math.min(Math.abs(forward), 80 * dt);
    forward *= Math.exp(-(car.offRoad ? 1.3 * spec.offroad : 0.06) * dt);
    if (!throttle && !input.brake) {
      forward -= Math.sign(forward) * Math.min(Math.abs(forward), 70 * dt);
    }

    car.vx = forward * c - side * s;
    car.vy = forward * s + side * c;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    car.impact = 0; // speed at which a barrier was hit this step
    let near = R.nearest(track, car.x, car.y, car.near.i);
    const reach = track.limit - spec.width / 2;
    if (near.dist > reach) {
      const nx = (car.x - near.x) / near.dist, ny = (car.y - near.y) / near.dist;
      car.x = near.x + nx * reach;
      car.y = near.y + ny * reach;
      const into = car.vx * nx + car.vy * ny;
      if (into > 0) {
        car.impact = into;
        car.vx -= 1.3 * into * nx; car.vy -= 1.3 * into * ny;
      }
      near = R.nearest(track, car.x, car.y);
    }
    car.near = near;
    car.offRoad = near.dist > track.halfWidth;
    car.speed = car.vx * c + car.vy * s;
    car.slip = -car.vx * s + car.vy * c;
    // Only a slide begun with the drift key counts, so ordinary cornering earns no nitro.
    car.drifting = (input.handbrake || car.drifting) && !car.offRoad && car.speed > 150 && Math.abs(car.slip) > DRIFT_SLIP;
    const gain = car.boosting ? -NITRO.burn : (car.speed > 60 ? NITRO.trickle : 0) + (car.drifting ? NITRO.drift : 0);
    car.nitro = Math.max(0, Math.min(1, car.nitro + gain * dt));
  }

  Object.assign(R, { createCar, stepCar, cornerSpeed });
})(globalThis.RushIT = globalThis.RushIT || {});
