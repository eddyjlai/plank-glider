# Plank Glider

A plank game for iPhone, as a web page. Lay the phone flat under your face with its top
edge pointing away from your feet, hold a plank, and shift your body to steer the glider.

- `npm start` serves it at http://localhost:4173 (on this Mac only); `npm test` runs the tests. Nothing to install.
- On a phone it must be served over **https**, or Safari won't allow the camera.
- Face tracking runs on the phone; camera pictures are never sent anywhere. The tracking library and
  model load from jsDelivr and Google, so it needs internet.
- Three set levels, a custom mode (15 seconds to 5 minutes, three difficulties) and an endless mode.
- The name, settings and leaderboard (top ten per mode) stay on each phone.

| File | What it does |
| --- | --- |
| `src/tracker.js` | Camera and face tracking |
| `src/steering.js` | Centre finding, smoothing, face position to controls (`REACH_X`, `REACH_Y`) |
| `src/course.js` | Levels and difficulties: length, speed, width, bends, rocks |
| `src/game.js` | Rules: coins, bumps, sagging (`LOW_AT`), when a plank ends |
| `src/draw.js`, `src/sound.js` | Looks and sounds |
| `src/store.js` | Player, settings and leaderboard |
| `src/main.js` | Screens and the game loop |

The camera sees only the face, so it notices dropping towards the phone but can't check hip position.
