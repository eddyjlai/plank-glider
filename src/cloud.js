// Reads and writes shared leaderboards in Firestore, over its web API.
// Documents live at groups/{code}/{mode}/{score id}.
import { BOARD_SIZE, MODES, settle } from './store.js';

const pack = (entry) => ({
  fields: Object.fromEntries(['name', 'score', 'seconds', 'phone', 'at', 'difficulty']
    .filter((k) => entry[k] !== undefined && entry[k] !== null)
    .map((k) => [k, typeof entry[k] === 'number' ? { integerValue: String(entry[k]) } : { stringValue: entry[k] }])),
});

// Anyone with the code can write, so check everything that comes back.
function unpack(doc) {
  const f = doc.fields ?? {};
  const text = (k) => f[k]?.stringValue;
  const number = (k) => { const n = Number(f[k]?.integerValue ?? NaN); return Number.isSafeInteger(n) ? n : undefined; };
  const entry = { id: doc.name.split('/').pop(), name: text('name'), score: number('score'), seconds: number('seconds'), phone: text('phone') };
  if (!entry.name || entry.score === undefined || entry.seconds === undefined) return null;
  if (number('at')) entry.at = number('at');
  if (text('difficulty')) entry.difficulty = text('difficulty');
  return entry;
}

export function connect(projectId, { host, fetch = (...a) => globalThis.fetch(...a) }) {
  const root = `${host}/v1/projects/${projectId}/databases/(default)/documents/groups`;
  async function call(path, options = {}) {
    const res = await fetch(`${root}/${path}`, { ...options, signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw Object.assign(new Error(`Firestore answered ${res.status}`), { status: res.status });
    return res.json();
  }
  const write = (path, body) => call(path, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return {
    createGroup: (code) => write(`${code}?currentDocument.exists=false`, { fields: { created: { integerValue: String(Date.now()) } } }),
    async hasGroup(code) {
      try { await call(code); return true; }
      catch (e) { if (e.status === 404) return false; throw e; }
    },
    put: (code, mode, entry) => write(`${code}/${mode}/${entry.id}`, pack(entry)),
    async top(code, mode) {
      const { documents = [] } = await call(`${code}/${mode}?pageSize=${BOARD_SIZE}&orderBy=${encodeURIComponent('score desc')}`);
      return documents.map(unpack).filter(Boolean);
    },
  };
}

// Uploads what's waiting, then fetches every board. Returns true if all of it worked;
// anything that didn't stays waiting for next time.
export async function sync(data, cloud) {
  const { group } = data;
  if (!group) return true;
  let ok = true;
  for (const item of [...group.pending]) {
    const sent = JSON.stringify(item.entry);
    try {
      await cloud.put(group.code, item.mode, item.entry);
      // Renamed again while uploading? Then it still has to go.
      if (JSON.stringify(item.entry) === sent) group.pending = group.pending.filter((p) => p !== item);
    } catch (e) {
      ok = false;
      if (!e.status || e.status === 429 || e.status >= 500) return false; // offline or over quota
    }
  }
  try {
    const boards = await Promise.all(MODES.map((mode) => cloud.top(group.code, mode)));
    settle(data, group, Object.fromEntries(MODES.map((mode, i) => [mode, boards[i]])));
  } catch { ok = false; }
  return ok;
}
