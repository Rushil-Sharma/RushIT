# RushIT

A 3D arcade time-trial racing game in JavaScript and Three.js. No install or build step.

**Play:** open `index.html` in a browser.
**Test:** `npm test` (Node 20 or newer, no install needed).

| Key | Action |
| --- | --- |
| Up / W | Accelerate |
| Down / S | Brake, then reverse |
| Left, Right / A, D | Steer |
| Space | Nitro |
| X or K | Drift (refills nitro) |
| C | Next camera: chase, far chase, bonnet, bumper, helicopter |
| B | Look back |
| Mouse drag | Look around the car |
| Two-finger scroll or pinch, mouse wheel | Zoom in the garage |
| E | Finish and see your results |
| G / L / M | Ghost, fastest line, game sound on or off |
| P / N | Pause music, next song |
| R | Restart from the grid |
| Esc | Pause, options |

Every lap starts from rest: when a lap ends the car goes back to the grid, the lights show Ready, Set, Go,
and the clock runs from green. Laps that skip part of the track don't count. Times and ghosts from older
versions had a flying start, so they stay saved but are no longer compared.
The leaderboard keeps the ten best laps per track, one per driver and car, in this browser.

Your best lap on each track is saved per driver name and replayed as a see-through ghost.
The line on the road is the fastest path: green means go, yellow means lift, red means brake.

## Day, night and rain

Pick time and weather in the garage, under Track. In the rain every car has a third less grip and
braking, turns in more slowly, and the fastest line adjusts to match. Wet laps have their own records and ghosts.

## Aerodynamics view

An airflow simulation runs on the selected car's 3D model, with a moving road, skin friction and smooth
walls. `js/aero.js` lists the methods. Drag of a cube, a sphere and three Ahmed bodies is within about 20%
of published figures, but the wall model was tuned on those shapes. Seven others came out 7% to 42% low,
a finer grid shifts the result, and lift is unreliable. So the game compares cars with each other, quotes
no drag coefficient or downforce, and driving is not affected.

After adding a car or changing a shape, run `npm run aero`.

## Phones and slow computers

Phones and tablets get pedals, and steering by buttons, a wheel or tilting (Track, or Pause). Laptops never
show these, even with a touch screen.

To play on a phone, run `npm start` on this computer and open the address it prints. Both must be on the same
Wi-Fi. Tilt needs the `https` address: browsers only allow motion there. Its certificate is home-made, so the
browser warns first.

Phones and weak graphics chips start in a light mode with
simpler lighting, no shadows and less scenery, and resolution drops further if frames are slow.
Pause, then Graphics, overrides the choice.

## Code

| File | Contents |
| --- | --- |
| `js/data.js` | Car stats, colours and track layouts. Add new ones here |
| `js/track.js` | Builds the road from its corners |
| `js/physics.js` | Car handling |
| `js/conditions.js` | What time and weather do to the look and the handling |
| `js/lap.js` | Lap timing and shortcut detection |
| `js/leaderboard.js` | Saved best laps |
| `js/line.js` | Fastest line and how fast each car can take it |
| `js/ghost.js` | Records and replays best laps |
| `js/stats.js` | Results: averages and trickiest corners |
| `js/audio.js` | Synthesised sounds |
| `js/stands3d.js` | Empty grandstands |
| `js/roadside3d.js` | Random buildings and parked cars beside the track, new each time a track is loaded |
| `js/world3d.js` | Sky, hills, road, barriers and scenery |
| `js/car3d.js` | Car models |
| `js/view3d.js` | Renderer, cameras and effects |
| `js/minimap.js` | Flat track maps |
| `js/garage3d.js` | The showroom |
| `js/aero.js`, `js/aero3d.js` | Airflow simulation, and how it is drawn |
| `js/airdata.js` | Simulated drag of each car. Written by `npm run aero` |
| `js/songs.js`, `js/music.js` | Song list and music player |
| `js/menu.js` | Garage screens and music controls |
| `js/touch.js` | Steering wheel and tilt for phones and tablets |
| `tools/serve.mjs` | Lets phones on the same Wi-Fi open the game |
| `js/main.js` | Input and game loop |
| `tests/bot.js` | Automatic driver used by the tests |
| `vendor/three.js` | Bundled Three.js. `npm install && npm run vendor` rebuilds it |
