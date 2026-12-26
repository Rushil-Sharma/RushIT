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
| G / L / M | Ghost, fastest line, sound on or off |
| R | Restart from the grid |
| Esc | Pause, options |

The lap timer starts when you cross the line. Laps that skip part of the track don't count.
The leaderboard keeps the ten best laps per track, one per driver and car, in this browser.

Your best lap on each track is saved per driver name and replayed as a see-through ghost.
The line on the road is the fastest path: green means go, yellow means lift, red means brake.

## Code

| File | Contents |
| --- | --- |
| `js/data.js` | Car stats, colours and track layouts. Add new ones here |
| `js/track.js` | Builds the road from its corners |
| `js/physics.js` | Car handling |
| `js/lap.js` | Lap timing and shortcut detection |
| `js/leaderboard.js` | Saved best laps |
| `js/line.js` | Fastest line and how fast each car can take it |
| `js/ghost.js` | Records and replays best laps |
| `js/stats.js` | Results: averages and trickiest corners |
| `js/audio.js` | Synthesised sounds |
| `js/crowd3d.js` | Grandstands and spectators |
| `js/world3d.js` | Sky, hills, road, barriers and scenery |
| `js/car3d.js` | Car models |
| `js/view3d.js` | Renderer, cameras and effects |
| `js/minimap.js` | Flat track maps |
| `js/main.js` | Menu, input and game loop |
| `tests/bot.js` | Automatic driver used by the tests |
| `vendor/three.js` | Bundled Three.js. `npm install && npm run vendor` rebuilds it |
