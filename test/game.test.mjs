import test from 'node:test';
import assert from 'node:assert/strict';
import { toBody, Calibrator, Steering } from '../src/steering.js';
import { LEVELS, center, halfWidth, coinsBetween, rocksBetween } from '../src/course.js';
import { newGame, step, gliderDistance, GLIDER_R } from '../src/game.js';
import { load, save, record } from '../src/store.js';

const DT = 1 / 60;
const rest = { x: 0, y: 0, closeness: 1 };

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
      const ahead = gliderDistance(g) + 0.3;
      const rock = rocksBetween(level, ahead - 0.6, ahead + 1.1)[0];
      const goal = (center(level, ahead) - (rock ? rock.side * halfWidth(level, ahead) * 0.4 : 0)) / 0.88;
      x += Math.max(-1.1 * DT, Math.min(1.1 * DT, goal - x));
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

test('flying into the bank breaks the streak', () => {
  const g = newGame(LEVELS[0]);
  g.streak = 12;
  step(g, DT, rest);
  assert.ok(step(g, DT, { ...rest, x: 1 }).includes('bump'));
  assert.equal(g.streak, 0);
});

test('results are kept per player, and bad saved data starts fresh', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  const data = load(storage);
  const game = { level: LEVELS[0], time: 30, score: 200 };
  assert.equal(record(data.players[0], game), true);
  assert.equal(record(data.players[0], { ...game, time: 40, score: 100 }), false);
  assert.equal(record(data.players[1], { ...game, level: LEVELS[1], score: 0 }), false);
  data.players[1].best = {};
  save(data, storage);
  assert.deepEqual(load(storage).players[0].best.lagoon, { score: 200, seconds: 40 });
  assert.deepEqual(load(storage).players[1].best, {});
  box.set('plank-glider-1', '{oops');
  assert.equal(load(storage).players[0].planks, 0);
});
