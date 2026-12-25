// Game rules. step() is the only thing that changes a game; it knows nothing about drawing.
import { center, halfWidth, coinsBetween, rocksBetween } from './course.js';
import { clamp } from './steering.js';

export const GLIDER_R = 0.085;
export const COIN_R = 0.06;
export const MAX_MULTIPLIER = 5;
export const HIT_PENALTY = 10; // points
const ACROSS = 0.88;  // screen reach at full steering
const FORWARD = 0.5;  // how far ahead or back the glider can move
const LOW_AT = 1.3;   // face this much closer than at rest counts as sagging
const LOW_LIMIT = 4;  // seconds
const LOST_LIMIT = 4;
const BUMP_REST = 0.9;

export function newGame(level) {
  return {
    level, time: 0, distance: 0, x: 0, y: 0, bank: 0,
    score: 0, coins: 0, streak: 0, bestStreak: 0, bumps: 0,
    taken: new Set(), lastBump: -9, hit: null, low: false, lowFor: 0, lostFor: 0,
    done: null, // 'finished' | 'dropped' | 'stopped'
  };
}

export const multiplier = (g) => Math.min(MAX_MULTIPLIER, 1 + Math.floor(g.streak / 10));
export const gliderDistance = (g) => g.distance + g.y * FORWARD;

// Ends the plank and adds 5 points a second for the hold: a timed plank earns it by
// finishing, an endless one for however long it lasted.
export function end(g, reason) {
  if (g.done) return;
  g.done = reason;
  if (reason === 'finished') g.score += g.level.seconds * 5;
  else if (g.level.seconds === Infinity) g.score += Math.floor(g.time) * 5;
}

// control is { x, y, closeness }, or null when the face can't be seen.
// Returns what happened this step: 'coin', 'bump', 'levelup', 'low', 'finished', 'dropped'.
export function step(g, dt, control) {
  if (g.done) return [];
  const events = [];

  if (!control) {
    // The clock and the course wait, so a tracking glitch costs nothing.
    g.lostFor += dt;
    if (g.lostFor >= LOST_LIMIT) { end(g, 'dropped'); events.push('dropped'); }
    return events;
  }
  g.lostFor = 0;

  const wasLow = g.low;
  g.low = control.closeness > (wasLow ? LOW_AT - 0.08 : LOW_AT);
  g.lowFor = g.low ? g.lowFor + dt : 0;
  if (g.low && !wasLow) events.push('low');
  if (g.lowFor >= LOW_LIMIT) { end(g, 'dropped'); events.push('dropped'); return events; }

  g.time += dt;
  const before = gliderDistance(g);
  g.distance += g.level.speed * dt;
  g.y = control.y;
  const at = gliderDistance(g);

  const mid = center(g.level, at);
  const room = halfWidth(g.level, at) - GLIDER_R;
  const wanted = control.x * ACROSS;
  const x = clamp(wanted, mid - room, mid + room);
  g.bank += (clamp((x - g.x) / Math.max(dt, 0.001) / 1.5, -1, 1) - g.bank) * Math.min(1, dt * 8);
  g.x = x;

  const near = (thing, r) => {
    const nearest = clamp(thing.d, Math.min(before, at), Math.max(before, at));
    return Math.hypot(thing.x - g.x, thing.d - nearest) < r;
  };
  const lo = Math.min(before, at) - 0.3;
  const hi = Math.max(before, at) + 0.3;
  const hitWall = Math.abs(wanted - x) > 0.03;
  const hitRock = rocksBetween(g.level, lo, hi).some((r) => near(r, r.r + GLIDER_R * 0.8));
  if ((hitWall || hitRock) && g.time - g.lastBump > BUMP_REST) {
    g.lastBump = g.time;
    g.bumps++;
    const loss = Math.min(HIT_PENALTY, g.score); // the score never goes below zero
    g.score -= loss;
    g.hit = { x: g.x, d: at, loss, streakLost: multiplier(g) > 1 }; // for drawing
    g.streak = 0;
    events.push('bump');
  }

  for (const coin of coinsBetween(g.level, lo, hi)) {
    if (g.taken.has(coin.id) || !near(coin, COIN_R + GLIDER_R)) continue;
    g.taken.add(coin.id);
    const was = multiplier(g);
    g.coins++;
    g.streak++;
    g.bestStreak = Math.max(g.bestStreak, g.streak);
    g.score += 10 * multiplier(g);
    events.push(multiplier(g) > was ? 'levelup' : 'coin');
  }

  if (g.time >= g.level.seconds) {
    g.time = g.level.seconds;
    end(g, 'finished');
    events.push('finished');
  }
  return events;
}
