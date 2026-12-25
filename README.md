# Plank Glider

A plank game for iPhone, as a web page. Lay the phone flat under your face with its top
edge pointing away from your feet, hold a plank, and shift your body to steer the glider.

- `npm start` serves it at http://localhost:4173 (on this Mac only); `npm test` runs the tests. Nothing to install.
- On a phone it must be served over **https**, or Safari won't allow the camera.
- Face tracking runs on the phone; camera pictures are never sent anywhere. The tracking library and
  model load from jsDelivr and Google, so it needs internet.
- Three set levels, a custom mode (15 seconds to 5 minutes, three difficulties) and an endless mode.
- The name, settings and leaderboard (top ten per mode) stay on each phone, unless the player joins a group.

| File | What it does |
| --- | --- |
| `src/tracker.js` | Camera and face tracking |
| `src/steering.js` | Centre finding, smoothing, face position to controls (`REACH_X`, `REACH_Y`) |
| `src/course.js` | Levels and difficulties: length, speed, width, bends, rocks |
| `src/game.js` | Rules: coins, bumps, sagging (`LOW_AT`), when a plank ends |
| `src/draw.js`, `src/sound.js` | Looks and sounds |
| `src/store.js` | Player, settings and leaderboard |
| `src/cloud.js`, `src/config.js` | Shared leaderboards in Firestore, and which project holds them |
| `firestore.rules` | What the database lets anyone do |
| `src/main.js` | Screens and the game loop |

The camera sees only the face, so it notices dropping towards the phone but can't check hip position.

## Shared leaderboard

Phones that enter the same group code share a leaderboard, kept in Firestore. Scores save on the phone
first and upload when they can. There are no accounts: the code is the only key, so anyone who has it can
see, add and rename scores. Nothing in the game can delete them; do that in the Firebase console.

To set it up: create a Firebase project, create a Firestore database in production mode, paste
`firestore.rules` into its Rules tab and publish, then put the project ID in `src/config.js`. Changing
`firestore.rules` here does nothing until it is published there too.

The tests use a stand-in (`test/fake-firestore.mjs`) that doesn't check the rules.
