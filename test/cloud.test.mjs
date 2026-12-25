import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, sync } from '../src/cloud.js';
import { LEVELS, endlessLevel } from '../src/course.js';
import { load, record, rename, countAlike, viewBoard, joinGroup, leaveGroup, newCode, readCode, showCode, MODES } from '../src/store.js';
import { fakeFirestore } from './fake-firestore.mjs';

const phone = (name) => Object.assign(load({ getItem: () => null }), { name });
const plank = (data, score, level = LEVELS[0]) => record(data, { level, time: 45, score }, 1000 + score);
const names = (data, mode = 'lagoon') => viewBoard(data, mode).map((e) => `${e.name} ${e.score}`);

function setup() {
  const db = fakeFirestore();
  const net = { online: true, loseReplies: false };
  const cloud = connect('demo', { host: 'http://fake', fetch: async (url, o = {}) => {
    if (!net.online) throw new TypeError('Failed to fetch');
    const { status, json } = db.handle(o.method ?? 'GET', url, o.body);
    if (net.loseReplies) throw new TypeError('Connection lost');
    return new Response(JSON.stringify(json), { status });
  } });
  return { db, net, cloud };
}

test('codes are hard to guess, and forgiving to type', () => {
  const code = newCode();
  assert.match(code, /^[a-z2-9]{10}$/);
  assert.notEqual(code, newCode());
  assert.equal(readCode(` ${showCode(code)} `), code);
  assert.equal(readCode('abc'), null);
  assert.equal(readCode('abcde-fghi0'), null);
});

test('two phones see each other’s scores, old and new', async () => {
  const { cloud } = setup();
  const [ann, bo] = [phone('Ann'), phone('Bo')];
  plank(ann, 200); plank(bo, 300);
  const code = newCode();
  assert.equal(await cloud.hasGroup(code), false);
  await cloud.createGroup(code);
  assert.equal(await cloud.hasGroup(code), true);
  joinGroup(ann, code); await sync(ann, cloud);
  joinGroup(bo, code); await sync(bo, cloud);
  assert.deepEqual(names(bo), ['Bo 300', 'Ann 200']);
  assert.equal(plank(bo, 250), 2);
  assert.equal(plank(bo, 90, endlessLevel('hard')), 1);
  await sync(bo, cloud); await sync(ann, cloud);
  assert.deepEqual(names(ann), ['Bo 300', 'Bo 250', 'Ann 200']);
  assert.equal(viewBoard(ann, 'endless')[0].difficulty, 'hard');
  assert.equal(viewBoard(ann, 'lagoon')[0].at, 1300);
});

test('offline scores show at once and upload later, once each', async () => {
  const { cloud, net, db } = setup();
  const ann = phone('Ann');
  joinGroup(ann, 'aaaaaaaaaa');
  net.online = false;
  plank(ann, 200);
  assert.equal(await sync(ann, cloud), false);
  assert.deepEqual(names(ann), ['Ann 200']);
  assert.equal(ann.group.pending.length, 1);
  const saved = JSON.parse(JSON.stringify(ann)); // closing and reopening the game
  Object.assign(net, { online: true, loseReplies: true }); // arrives, but the phone never hears so
  await sync(saved, cloud);
  net.loseReplies = false;
  assert.equal(await sync(saved, cloud), true);
  assert.equal(saved.group.pending.length, 0);
  assert.equal(db.docs.size, 1);
});

test('renaming reaches the other phone, and "all" stays with one phone’s scores', async () => {
  const { cloud } = setup();
  const [a, b] = [phone('Player'), phone('Player')];
  plank(a, 200); plank(a, 100, LEVELS[1]); plank(b, 300);
  for (const p of [a, b]) { joinGroup(p, 'aaaaaaaaaa'); await sync(p, cloud); }
  await sync(a, cloud);
  const mine = viewBoard(a, 'lagoon')[1];
  assert.equal(countAlike(a, mine), 2);
  rename(a, 'lagoon', mine, 'Ann', true);
  assert.deepEqual(names(a), ['Player 300', 'Ann 200']);
  await sync(a, cloud); await sync(b, cloud);
  assert.deepEqual([names(b), names(b, 'fjord')], [['Player 300', 'Ann 200'], ['Ann 100']]);
  rename(b, 'lagoon', viewBoard(b, 'lagoon')[1], 'Annie'); // the other phone's score
  await sync(b, cloud); await sync(a, cloud);
  assert.equal(a.boards.lagoon[0].name, 'Annie');
});

test('a rename during an upload is not lost', async () => {
  const { cloud } = setup();
  const ann = phone('Ann');
  plank(ann, 200);
  joinGroup(ann, 'aaaaaaaaaa');
  const running = sync(ann, cloud);
  rename(ann, 'lagoon', viewBoard(ann, 'lagoon')[0], 'Annie');
  await running; await sync(ann, cloud);
  assert.deepEqual((await cloud.top('aaaaaaaaaa', 'lagoon')).map((e) => e.name), ['Annie']);
});

test('leaving keeps this phone’s scores, and coming back adds no copies', async () => {
  const { cloud } = setup();
  const [ann, bo] = [phone('Ann'), phone('Bo')];
  plank(ann, 200); plank(bo, 300);
  for (const p of [bo, ann]) { joinGroup(p, 'aaaaaaaaaa'); await sync(p, cloud); }
  leaveGroup(ann);
  assert.deepEqual(names(ann), ['Ann 200']);
  joinGroup(ann, 'aaaaaaaaaa'); await sync(ann, cloud);
  assert.deepEqual(names(ann), ['Bo 300', 'Ann 200']);
});

test('only ten show, and broken documents are ignored', async () => {
  const { cloud, db } = setup();
  const ann = phone('Ann');
  joinGroup(ann, 'aaaaaaaaaa');
  for (let i = 1; i <= 14; i++) plank(ann, i * 10);
  await sync(ann, cloud);
  assert.equal(viewBoard(ann, 'lagoon').length, 10);
  assert.equal(db.docs.size, 14);
  db.docs.set('groups/aaaaaaaaaa/fjord/x', { name: 'a/x', fields: { score: { stringValue: '<b>' } } });
  assert.equal(await sync(ann, cloud), true);
  assert.deepEqual(names(ann, 'fjord'), []);
  assert.equal(MODES.length, 5);
});
