// The player, settings and leaderboard, kept on this phone only.
const KEY = 'plank-glider-2';
const OLD_KEY = 'plank-glider-1'; // the two-player version; read once, never changed
export const BOARD_SIZE = 10;

const fresh = () => ({
  name: 'Player',
  sensitivity: 1,
  sound: true,
  custom: { seconds: 60, difficulty: 'easy' },
  endless: { difficulty: 'easy' },
  boards: {}, // level id -> [{ name, score, seconds, difficulty?, at? }], best first
});

const add = (data, id, entry) => {
  const board = (data.boards[id] ??= []);
  const place = board.findIndex((e) => entry.score > e.score);
  const at = place < 0 ? board.length : place;
  board.splice(at, 0, entry);
  board.length = Math.min(board.length, BOARD_SIZE);
  return at < BOARD_SIZE ? at + 1 : 0;
};

function fromTwoPlayers(old) {
  const data = fresh();
  const player = old.players[old.current] ?? old.players[0];
  data.name = player.name;
  data.sensitivity = player.sensitivity;
  data.sound = old.sound;
  for (const p of old.players) {
    for (const [id, best] of Object.entries(p.best)) {
      if (best.score > 0) add(data, id, { name: p.name, ...best });
    }
  }
  return data;
}

export function load(storage = globalThis.localStorage) {
  const read = (key) => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
  const saved = read(KEY);
  if (saved?.boards) return { ...fresh(), ...saved };
  try { return fromTwoPlayers(read(OLD_KEY)); } catch { return fresh(); }
}

export function save(data, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
}

// Adds a plank to its leaderboard. Returns its place from 1, or 0 if it didn't make it.
export function record(data, game, at = Date.now()) {
  const seconds = Math.floor(game.time);
  if (seconds < 3 || game.score <= 0) return 0;
  const entry = { name: data.name, score: game.score, seconds, at };
  if (game.level.difficulty) entry.difficulty = game.level.difficulty;
  return add(data, game.level.id, entry);
}

const entriesNamed = (data, name) => Object.values(data.boards).flat().filter((e) => e.name === name);
export const countNamed = (data, name) => entriesNamed(data, name).length;

// Renames one leaderboard entry, or every entry that shares its name on all boards.
// A blank name changes nothing.
export function rename(data, entry, name, everywhere = false) {
  const wanted = name.trim();
  if (!wanted) return;
  for (const e of everywhere ? entriesNamed(data, entry.name) : [entry]) e.name = wanted;
}
