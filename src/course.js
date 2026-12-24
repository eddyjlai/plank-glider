// The channel the glider flies through. Everything is a pure function of distance,
// so a level is the same every time and scores are comparable.
// Across: -1..1 is the full screen width. Distance uses the same unit.

export const LEVELS = [
  { id: 'lagoon', name: 'Lagoon', seconds: 45, seed: 11, speed: 0.95, sway: 0.3, width: 0.56, narrow: 0.06, rocks: 0,
    note: 'Wide and gentle',
    colors: { water: '#35c9d6', shallow: '#8ceae0', beach: '#fff0b8', land: '#4cb76a', tree: '#23844d', rock: '#5b7480' } },
  { id: 'fjord', name: 'Fjord', seconds: 60, seed: 29, speed: 1.1, sway: 0.4, width: 0.49, narrow: 0.08, rocks: 9,
    note: 'Tighter bends, some rocks',
    colors: { water: '#3aa0ee', shallow: '#86d0ff', beach: '#e4eef2', land: '#4f9f83', tree: '#1f6457', rock: '#41566b' } },
  { id: 'glacier', name: 'Glacier', seconds: 90, seed: 47, speed: 1.2, sway: 0.44, width: 0.46, narrow: 0.1, rocks: 6,
    note: 'Narrow, with ice in the way',
    colors: { water: '#5cc4e8', shallow: '#b5ecfa', beach: '#d3e4fb', land: '#ffffff', tree: '#a9c3ea', rock: '#6f7fc4' } },
];

// Custom and endless planks reuse the three landscapes as difficulties.
export const DIFFICULTIES = { easy: LEVELS[0], medium: LEVELS[1], hard: LEVELS[2] };
export const CUSTOM_MIN = 15;
export const CUSTOM_MAX = 300;

export const customLevel = (seconds, difficulty) => ({
  ...DIFFICULTIES[difficulty], id: 'custom', name: 'Custom', difficulty,
  seconds: Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, Math.round(seconds))),
});

export const endlessLevel = (difficulty) => ({
  ...DIFFICULTIES[difficulty], id: 'endless', name: 'Endless', difficulty, seconds: Infinity,
});

export const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const START = 4; // straight, wide water before the bends begin
const COIN_GAP = 0.55;

const ease = (d) => { const k = Math.min(1, Math.max(0, (d - START) / 4)); return k * k * (3 - 2 * k); };

export function center(level, d) {
  const s = level.seed;
  return ease(d) * level.sway * (0.7 * Math.sin(d * 0.72 + s) + 0.3 * Math.sin(d * 1.31 + s * 2));
}

export function halfWidth(level, d) {
  const w = level.width + level.narrow * Math.sin(d * 0.5 + level.seed * 3);
  return 0.78 + (w - 0.78) * ease(d);
}

// Rock number i (from 1), or null. Rocks hug one side so the other always stays open.
export function rockAt(level, i) {
  if (!level.rocks || i < 1) return null;
  const d = START + 4 + i * level.rocks * 0.6;
  const side = hash(level.seed + i) < 0.5 ? -1 : 1;
  return { id: i, d, side, r: 0.12, x: center(level, d) + side * halfWidth(level, d) * 0.5 };
}

export function rocksBetween(level, from, to) {
  if (!level.rocks) return [];
  const gap = level.rocks * 0.6;
  const out = [];
  for (let i = Math.max(1, Math.floor((from - START - 4) / gap)); ; i++) {
    const rock = rockAt(level, i);
    if (rock.d > to) return out;
    if (rock.d >= from) out.push(rock);
  }
}

// Coins come in runs of eight with a gap of four, and swing to the open side of any rock.
export function coinsBetween(level, from, to) {
  const out = [];
  for (let i = Math.max(5, Math.ceil(from / COIN_GAP)); i * COIN_GAP <= to; i++) {
    if (i % 12 >= 8) continue;
    const d = i * COIN_GAP;
    const run = Math.floor(i / 12);
    const w = halfWidth(level, d);
    let offset = (hash(level.seed * 5 + run) - 0.5) * 0.8 * w;
    const rock = rocksBetween(level, d - 0.9, d + 0.9)[0];
    if (rock) offset = -rock.side * w * 0.4;
    out.push({ id: i, d, x: center(level, d) + offset });
  }
  return out;
}
