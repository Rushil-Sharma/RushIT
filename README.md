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
| E | Finish and see your results |
| G / L / M | Ghost, fastest line, game sound on or off |
| P / N | Pause music, next song |
| R | Restart from the grid |
| Esc | Pause, options |

The lap timer starts when you cross the line. Laps that skip part of the track don't count.
The leaderboard keeps the ten best laps per track, one per driver and car, in this browser.

Your best lap on each track is saved per driver name and replayed as a see-through ghost.
The line on the road is the fastest path: green means go, yellow means lift, red means brake.

## Day, night and rain

Pick time and weather in the garage, under Track. In the rain every car has a third less grip and
braking, turns in more slowly, and the fastest line adjusts to match. Wet laps have their own records and ghosts.

## Music

Put audio files in `songs/`, then run `npm run songs` (or add the file names to `js/songs.js` by hand).
Underscores in file names are shown as spaces.

## Aerodynamics view

A small airflow simulation runs on the selected car's 3D model. It is an illustration: the grid is far
too coarse for real drag or downforce figures, and it has no effect on how the cars drive.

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
| `js/world3d.js` | Sky, hills, road, barriers and scenery |
| `js/car3d.js` | Car models |
| `js/view3d.js` | Renderer, cameras and effects |
| `js/minimap.js` | Flat track maps |
| `js/garage3d.js` | The showroom |
| `js/aero.js`, `js/aero3d.js` | Airflow simulation, and how it is drawn |
| `js/songs.js`, `js/music.js` | Song list and music player |
| `js/menu.js` | Garage screens and music controls |
| `js/main.js` | Input and game loop |
| `tests/bot.js` | Automatic driver used by the tests |
| `vendor/three.js` | Bundled Three.js. `npm install && npm run vendor` rebuilds it |
