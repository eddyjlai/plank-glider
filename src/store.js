// Players, settings and best results, kept on this phone only.
const KEY = 'plank-glider-1';
const fresh = () => ({
  current: 0,
  sound: true,
  players: [
    { name: 'Player 1', sensitivity: 1, best: {}, planks: 0, seconds: 0 },
    { name: 'Player 2', sensitivity: 1, best: {}, planks: 0, seconds: 0 },
  ],
});

export function load(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (saved?.players?.length === 2) return { ...fresh(), ...saved };
  } catch { /* unreadable or blocked: start fresh */ }
  return fresh();
}

export function save(data, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
}

// Adds a finished or dropped plank to a player. Returns true for a new best score.
export function record(player, game) {
  const seconds = Math.floor(game.time);
  if (seconds < 3) return false;
  player.planks++;
  player.seconds += seconds;
  const old = player.best[game.level.id];
  const isBest = game.score > (old?.score ?? 0);
  player.best[game.level.id] = {
    score: Math.max(game.score, old?.score ?? 0),
    seconds: Math.max(seconds, old?.seconds ?? 0),
  };
  return isBest;
}
