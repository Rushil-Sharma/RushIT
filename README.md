# RushIT

A 3D arcade time-trial racing game in JavaScript and Three.js. No install or build step.

**Play:** open `index.html` in a browser.
**Test:** `npm test` (Node 20 or newer, no install needed).

| Key | Action |
| --- | --- |
| Up / W | Accelerate |
| Down / S | Brake, then reverse |
| Left, Right / A, D | Steer |
| X or K | Drift |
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
versions had a flying start or nitro, so they stay saved but are no longer compared.

Nitro is switched off. Set `R.NITRO_ON` to `true` in `js/physics.js` to bring it back, along with its lap times.
The leaderboard keeps the ten best laps per track, one per driver and car, in this browser.

Your best lap on each track is saved per driver name and replayed as a see-through ghost.
The line on the road is the fastest path: green means go, yellow means lift, red means brake.

## Multiplayer

Up to 6 players a room, on computers, phones and tablets together:

1. Everyone opens the same address: the game's web address if it is hosted (below), or on one Wi-Fi, run `npm start`
   on one computer and open an address it prints.
2. One player opens Multiplayer and creates a room. Public rooms are listed for everyone; private ones need the 4-letter code.
3. The host picks the track, time, weather and 1 to 5 laps, and starts the race. Anyone not ready sits that one out.

Cars pass through each other. Laps run on without stopping, and don't count towards solo records. Pausing doesn't
stop the race, and it ends 90 seconds after the first car finishes. Records are kept per address, so times set by
opening `index.html` as a file don't show when you open the game through `npm start`.

### Playing over the internet

The game itself can sit on GitHub Pages, but Pages cannot run the rooms server, so that goes elsewhere:

1. On render.com choose New, Blueprint, and pick this repository. `render.yaml` holds the settings.
2. Put the address Render gives you in `js/online.js`, then push.

Any service that runs Node and allows WebSockets works too: start with `npm start`, set `ONLINE=1`, and set `ALLOW` to
the game's website. Rooms live in memory, so run one copy only; a restart closes open rooms. `tools/rooms.mjs` holds
the room rules, apart from the network code.

## Track records

On hold: `SHARED_RECORDS` in `js/online.js` is off, so records stay on each device. Set up the server as below before
switching it on.

Each track has one record, dry and wet, shared by everyone: the fastest solo lap from a standing start, with the
driver's name. A lap set while the server is asleep or unreachable is sent later. Impossible times are refused, but
a determined cheat could still fake a plausible one; edit `records.json` to remove it.

Render's free plan wipes its disk at every restart, so records live in `records.json` in a second GitHub repository.
Set `RECORDS_REPO` (owner/name) and `RECORDS_TOKEN` on the server. Make the token fine-grained, for that one repository
only, with Contents set to read and write. Never commit it. With `npm start`, records go in `records.json` here instead.

## Play counts

`js/analytics.js` sends anonymous counts to GoatCounter: first race ever, first race of the day, a finished lap, a
multiplayer race, and the track, car and kind of device. No names, room codes or times. Localhost and home networks are
not counted. To leave out your own device, open the site once with `#toggle-goatcounter` at the end of the address.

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
| `js/online.js` | Address of the multiplayer server |
| `js/analytics.js` | Anonymous play counts |
| `js/records.js` | Shared track records, in the game |
| `tools/records.mjs` | Shared track records, on the server |
| `js/net.js` | Connection, shared clock, and where the other cars are |
| `js/multiplayer.js` | Room screen |
| `js/rivals3d.js` | Other players' cars and name tags |
| `tools/rooms.mjs` | Multiplayer rooms and the messages between players |
| `tools/serve.mjs` | Lets phones on the same Wi-Fi open the game |
| `js/main.js` | Input and game loop |
| `tests/bot.js` | Automatic driver used by the tests |
| `vendor/three.js` | Bundled Three.js. `npm install && npm run vendor` rebuilds it |
