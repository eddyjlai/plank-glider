// The player, settings and leaderboard, kept on this phone. In a group, scores also
// wait here to be uploaded, next to a copy of the group's boards; cloud.js moves them.
const KEY = 'plank-glider-2';
const OLD_KEY = 'plank-glider-1'; // the two-player version; read once, never changed
export const BOARD_SIZE = 10;
export const MODES = ['lagoon', 'fjord', 'glacier', 'custom', 'endless'];

const fresh = () => ({
  name: 'Player',
  sensitivity: 1,
  sound: true,
  custom: { seconds: 60, difficulty: 'easy' },
  endless: { difficulty: 'easy' },
  boards: {}, // level id -> [{ name, score, seconds, difficulty?, at? }], best first
  phone: null, // random id marking this phone's scores in a group
  group: null, // { code, boards: the group's top scores, pending: [{ mode, entry }] }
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
  const place = add(data, game.level.id, entry);
  if (!data.group) return place;
  share(data, game.level.id, entry);
  return viewBoard(data, game.level.id).findIndex((e) => e.id === entry.id) + 1;
}

// ---- Groups ----

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // none that look alike
const randomId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function newCode() {
  let code = '';
  while (code.length < 10) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 248) code += LETTERS[n % 31]; // 248 is 8 x 31, so every letter is equally likely
  }
  return code;
}
export const showCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`.toUpperCase();
// What someone typed, as a code, or null if it can't be one.
export function readCode(text) {
  const code = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  return code.length === 10 && [...code].every((c) => LETTERS.includes(c)) ? code : null;
}

// Queues a score for upload, replacing an older copy of it still waiting.
function share(data, mode, entry) {
  entry.id ??= randomId();
  entry.phone ??= (data.phone ??= randomId());
  const waiting = data.group.pending.find((p) => p.entry.id === entry.id);
  if (waiting) Object.assign(waiting.entry, entry);
  else data.group.pending.push({ mode, entry: { ...entry } });
}

// Joins a group and queues this phone's scores for it.
export function joinGroup(data, code) {
  data.group = { code, boards: {}, pending: [] };
  for (const mode of MODES) for (const entry of data.boards[mode] ?? []) share(data, mode, entry);
}
export function leaveGroup(data) { data.group = null; } // this phone's own scores stay

// Takes in freshly fetched boards, including names changed on the other phone.
export function settle(data, group, boards) {
  if (data.group !== group) return; // left while fetching
  group.boards = boards;
  const waiting = new Set(group.pending.map((p) => p.entry.id));
  for (const mode of MODES) {
    for (const own of data.boards[mode] ?? []) {
      const theirs = boards[mode].find((e) => e.id === own.id);
      if (theirs && !waiting.has(own.id)) own.name = theirs.name;
    }
  }
}

// The board to show: the group's, with this phone's scores even before they upload.
export function viewBoard(data, mode) {
  if (!data.group) return data.boards[mode] ?? [];
  const byId = new Map();
  for (const e of data.group.boards[mode] ?? []) byId.set(e.id, e);
  for (const e of data.boards[mode] ?? []) if (!byId.has(e.id)) byId.set(e.id, e);
  for (const p of data.group.pending) if (p.mode === mode) byId.set(p.entry.id, p.entry);
  return [...byId.values()].sort((a, b) => b.score - a.score || (a.at ?? 0) - (b.at ?? 0)).slice(0, BOARD_SIZE);
}

// ---- Renaming ----

// In a group only scores from the same phone count as the same person,
// since two phones may both still be using "Player".
const alike = (data, entry) => MODES.flatMap((mode) => viewBoard(data, mode)
  .filter((e) => e.name === entry.name && (!data.group || e.phone === entry.phone))
  .map((e) => ({ mode, entry: e })));
export const countAlike = (data, entry) => alike(data, entry).length;

// Renames one leaderboard entry, or every shown entry by the same person on all boards.
// A blank name changes nothing.
export function rename(data, mode, entry, name, everywhere = false) {
  const wanted = name.trim();
  if (!wanted) return;
  for (const target of everywhere ? alike(data, entry) : [{ mode, entry }]) {
    if (data.group) {
      const own = data.boards[target.mode]?.find((e) => e.id === target.entry.id);
      if (own) own.name = wanted;
      share(data, target.mode, { ...target.entry, name: wanted });
    } else target.entry.name = wanted;
  }
}
