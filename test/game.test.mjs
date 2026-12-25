import test from 'node:test';
import assert from 'node:assert/strict';
import { toBody, Calibrator, Steering } from '../src/steering.js';
import { LEVELS, customLevel, endlessLevel, center, halfWidth, coinsBetween, rocksBetween } from '../src/course.js';
import { newGame, step, end, gliderDistance, GLIDER_R } from '../src/game.js';
import { load, save, record, rename, countAlike } from '../src/store.js';

const DT = 1 / 60;
const rest = { x: 0, y: 0, closeness: 1 };

// Steers like a player moving at a gentle speed.
function autopilot(g, x) {
  const { level } = g;
  const ahead = gliderDistance(g) + 0.3;
  const rock = rocksBetween(level, ahead - 0.6, ahead + 1.1)[0];
  const goal = (center(level, ahead) - (rock ? rock.side * halfWidth(level, ahead) * 0.4 : 0)) / 0.88;
  return x + Math.max(-1.1 * DT, Math.min(1.1 * DT, goal - x));
}

function settle(face) {
  const cal = new Calibrator();
  let out;
  for (let t = 0; t < 2; t += 1 / 30) out = cal.add(toBody({ t, ...face }));
  return out.neutral;
}

test('sideways position does not change when only height changes', () => {
  // Same spot, half the distance: both the offset and the face double in the picture.
  assert.equal(toBody({ t: 0, u: 0.1, v: 0, size: 0.2 }).x, toBody({ t: 0, u: 0.2, v: 0, size: 0.4 }).x);
});

test('calibration needs stillness, then becomes the resting point', () => {
  const cal = new Calibrator();
  for (let t = 0; t < 4; t += 1 / 30) {
    assert.equal(cal.add(toBody({ t, u: 0.15 * Math.sin(t * 6), v: 0, size: 0.3 })).neutral, null);
  }
  const neutral = settle({ u: 0.05, v: -0.1, size: 0.3 });
  const c = new Steering(neutral).update(toBody({ t: 3, u: 0.05, v: -0.1, size: 0.3 }));
  assert.ok(Math.abs(c.x) < 1e-6 && Math.abs(c.y) < 1e-6 && Math.abs(c.closeness - 1) < 1e-6);
});

test('steering follows direction and stays in range', () => {
  const s = new Steering(settle({ u: 0, v: 0, size: 0.3 }));
  let c;
  for (let t = 3; t < 5; t += 1 / 30) c = s.update(toBody({ t, u: 0.9, v: -0.9, size: 0.3 }));
  assert.deepEqual([c.x, c.y], [1, -1]);
});

for (const level of LEVELS) {
  test(`${level.name}: the channel fits on screen and every coin is reachable`, () => {
    const end = level.speed * level.seconds + 1;
    const rocks = rocksBetween(level, 0, end);
    for (let d = 0; d < end; d += 0.05) {
      assert.ok(Math.abs(center(level, d)) + GLIDER_R < 0.88, `centre reachable at ${d}`);
    }
    for (const c of coinsBetween(level, 0, end)) {
      assert.ok(Math.abs(c.x - center(level, c.d)) < halfWidth(level, c.d) - GLIDER_R, `coin ${c.id} in channel`);
      for (const r of rocks) assert.ok(Math.hypot(c.x - r.x, c.d - r.d) > r.r + GLIDER_R * 0.8, `coin ${c.id} clear of rock`);
    }
  });

  test(`${level.name}: a player moving at a gentle speed can finish without a bump`, () => {
    const g = newGame(level);
    let x = 0;
    while (!g.done) {
      x = autopilot(g, x);
      step(g, DT, { ...rest, x });
    }
    assert.equal(g.done, 'finished');
    assert.equal(g.bumps, 0);
    assert.ok(g.coins > 10, `${g.coins} coins`);
  });
}

test('losing the face pauses the clock, then ends the plank', () => {
  const g = newGame(LEVELS[0]);
  for (let i = 0; i < 120; i++) step(g, DT, rest);
  const { time, distance } = g;
  for (let i = 0; i < 120; i++) step(g, DT, null);
  assert.deepEqual([g.time, g.distance, g.done], [time, distance, null]);
  step(g, DT, rest);
  assert.equal(g.lostFor, 0);
  for (let i = 0; i < 300; i++) step(g, DT, null);
  assert.equal(g.done, 'dropped');
});

test('sagging warns first and ends the plank only if it lasts', () => {
  const g = newGame(LEVELS[0]);
  assert.ok(step(g, DT, { ...rest, closeness: 1.5 }).includes('low'));
  assert.equal(g.done, null);
  step(g, DT, rest);
  assert.equal(g.lowFor, 0);
  for (let i = 0; i < 300; i++) step(g, DT, { ...rest, closeness: 1.5 });
  assert.equal(g.done, 'dropped');
});

test('a hit costs 10 points and the streak, never going below zero', () => {
  const g = newGame(LEVELS[0]);
  Object.assign(g, { streak: 12, score: 25 });
  step(g, DT, rest);
  assert.ok(step(g, DT, { ...rest, x: 1 }).includes('bump'));
  assert.deepEqual([g.score, g.streak, g.bumps, g.hit.loss, g.hit.streakLost], [15, 0, 1, 10, true]);
  step(g, DT, { ...rest, x: 1 });
  assert.equal(g.score, 15); // staying on the bank isn't charged every frame
  for (let i = 0; i < 60; i++) step(g, DT, { ...rest, x: 1 });
  assert.deepEqual([g.score, g.bumps, g.hit.streakLost], [5, 2, false]);
  for (let i = 0; i < 60; i++) step(g, DT, { ...rest, x: 1 });
  assert.deepEqual([g.score, g.bumps, g.hit.loss], [0, 3, 5]);
});

test('rocks cost the same as the bank', () => {
  const level = LEVELS[1];
  const rock = rocksBetween(level, 0, 60)[0];
  const g = newGame(level);
  Object.assign(g, { score: 100, distance: rock.d - 0.01 });
  assert.ok(step(g, DT, { ...rest, x: rock.x / 0.88 }).includes('bump'));
  assert.equal(g.score, 90);
});

const memory = (entries = {}) => {
  const box = new Map(Object.entries(entries));
  return { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
};

test('custom planks last the chosen time, within limits', () => {
  const g = newGame(customLevel(20, 'hard'));
  while (!g.done) step(g, DT, rest);
  assert.deepEqual([g.done, g.time, g.level.speed], ['finished', 20, LEVELS[2].speed]);
  assert.deepEqual([customLevel(1, 'easy').seconds, customLevel(9999, 'easy').seconds], [15, 300]);
});

for (const difficulty of ['easy', 'medium', 'hard']) {
  test(`endless ${difficulty}: runs until the player drops, and stays flyable`, () => {
    const g = newGame(endlessLevel(difficulty));
    let x = 0;
    for (let i = 0; i < 60 * 600; i++) {
      x = autopilot(g, x);
      step(g, DT, { ...rest, x });
    }
    assert.deepEqual([g.done, g.bumps], [null, 0]);
    const { score, time } = g;
    while (!g.done) step(g, DT, null);
    assert.deepEqual([g.done, g.score], ['dropped', score + Math.floor(time) * 5]);
    end(g, 'stopped');
    assert.equal(g.done, 'dropped');
  });
}

test('the leaderboard ranks by score, keeps ten and remembers names', () => {
  const storage = memory();
  const data = load(storage);
  const run = (score, level = LEVELS[0]) => record(data, { level, time: 30, score }, 1);
  data.name = 'Ann';
  assert.equal(run(200), 1);
  data.name = 'Bo';
  assert.equal(run(300), 1);
  assert.equal(run(200), 3); // a tie goes below the earlier score
  assert.equal(run(0), 0);
  assert.equal(run(50, endlessLevel('hard')), 1);
  save(data, storage);
  const { boards } = load(storage);
  assert.deepEqual(boards.lagoon.map((e) => e.name), ['Bo', 'Ann', 'Bo']);
  assert.equal(boards.endless[0].difficulty, 'hard');
  for (let i = 0; i < 9; i++) run(1000);
  assert.equal(data.boards.lagoon.length, 10);
  assert.equal(run(10), 0);
});

test('names can be changed on one score or on every score that shares them', () => {
  const data = load(memory());
  const run = (name, level) => { data.name = name; record(data, { level, time: 30, score: 100 }, 1); };
  run('Player', LEVELS[0]); run('Player', LEVELS[0]); run('Player', LEVELS[1]); run('Bo', LEVELS[1]);
  const names = () => [data.boards.lagoon, data.boards.fjord].map((b) => b.map((e) => e.name).join());
  rename(data, 'lagoon', data.boards.lagoon[0], ' Ann ');
  assert.deepEqual(names(), ['Ann,Player', 'Player,Bo']);
  rename(data, 'lagoon', data.boards.lagoon[1], '   ', true);
  assert.equal(countAlike(data, data.boards.lagoon[1]), 2);
  rename(data, 'lagoon', data.boards.lagoon[1], 'Cy', true);
  assert.deepEqual(names(), ['Ann,Cy', 'Cy,Bo']);
});

test('two-player saves carry over, and bad saved data starts fresh', () => {
  const old = { current: 1, sound: false, players: [
    { name: 'Ann', sensitivity: 1, best: { lagoon: { score: 90, seconds: 45 } } },
    { name: 'Bo', sensitivity: 1.5, best: { lagoon: { score: 120, seconds: 45 }, fjord: { score: 0, seconds: 9 } } },
  ] };
  const data = load(memory({ 'plank-glider-1': JSON.stringify(old) }));
  assert.deepEqual([data.name, data.sensitivity, data.sound], ['Bo', 1.5, false]);
  assert.deepEqual(data.boards, { lagoon: [{ name: 'Bo', score: 120, seconds: 45 }, { name: 'Ann', score: 90, seconds: 45 }] });
  assert.equal(load(memory({ 'plank-glider-2': '{oops' })).name, 'Player');
});
