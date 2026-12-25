import { LEVELS, center, customLevel, endlessLevel, CUSTOM_MIN, CUSTOM_MAX } from './course.js';
import { newGame, step, end, multiplier, gliderDistance } from './game.js';
import { toBody, Calibrator, Steering, clamp } from './steering.js';
import { Tracker } from './tracker.js';
import { draw } from './draw.js';
import { play, unlock, sound } from './sound.js';
import { load, save, record, rename, countAlike, viewBoard, joinGroup, leaveGroup, newCode, readCode, showCode } from './store.js';
import { connect, sync } from './cloud.js';
import { PROJECT_ID, HOST } from './config.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const canvas = $('world');
const ctx = canvas.getContext('2d');
const tracker = new Tracker($('video'));

const data = load();
sound.on = data.sound;
let level = LEVELS[0];
let game = newGame(level);
let byTouch = false;
let calibrator = null;
let steering = null;
let control = null;     // latest controls
let seenAt = -9;        // when the face was last seen, in seconds
let faceInView = false; // whether the latest camera picture had a face
let countdown = 0;      // seconds until take-off, 0 when not counting
let touch = { x: 0, y: 0 };
let wakeLock = null;

const seconds = () => performance.now() / 1000;
const show = (screen) => { app.dataset.screen = screen; };
const screen = () => app.dataset.screen;

const clock = (s) => (s < 60 ? String(s) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const words = (s) => {
  const [m, r] = [Math.floor(s / 60), s % 60];
  if (!m) return `${r} ${r === 1 ? 'second' : 'seconds'}`;
  return `${m} min${r ? ` ${r} sec` : ''}`;
};
const DIFFICULTY_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

// ---- Home ----

const modes = () => [...LEVELS, customLevel(data.custom.seconds, data.custom.difficulty), endlessLevel(data.endless.difficulty)];

function pick(id) {
  level = modes().find((m) => m.id === id);
  game = newGame(level);
  drawHome();
}

function buttons(parent, items, current, onPick) {
  parent.replaceChildren(...items.map(([id, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.ariaPressed = String(id === current);
    b.onclick = () => onPick(id);
    return b;
  }));
}

function drawHome() {
  $('who').textContent = data.name;
  $('levels').replaceChildren(...modes().map((l) => {
    const b = document.createElement('button');
    const add = (tag, text) => { const e = b.appendChild(document.createElement(tag)); e.textContent = text; return e; };
    add('i', '').style.background = `linear-gradient(105deg, ${l.colors.land} 32%, ${l.colors.beach} 32% 40%, ${l.colors.water} 40%)`;
    add('b', l.name);
    add('small', { custom: 'You choose', endless: 'Until you drop' }[l.id] ?? `${l.seconds} seconds`);
    b.ariaPressed = String(l.id === level.id);
    b.onclick = () => pick(l.id);
    return b;
  }));
  const settings = data[level.id]; // only custom and endless have any
  $('options').hidden = !settings;
  $('length-row').hidden = level.id !== 'custom';
  if (settings) {
    buttons($('difficulty'), Object.entries(DIFFICULTY_NAMES), settings.difficulty, (difficulty) => {
      settings.difficulty = difficulty;
      save(data);
      pick(level.id);
    });
  }
  $('length').value = data.custom.seconds;
  $('length-label').textContent = words(data.custom.seconds);
}

// ---- Leaderboard ----

// Such as "Dec 23, 9:41 PM", with the year once it's not this year.
const when = (at) => new Date(at).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
});

const cloud = PROJECT_ID ? connect(PROJECT_ID, { host: HOST }) : null;
let shownBoard = null;  // the board on screen
let syncing = null;     // the sync under way
let syncAgain = false;
let synced = true;      // whether the last one worked

// One at a time; asking during a sync runs another straight after.
function syncNow() {
  if (!cloud || !data.group) return;
  if (syncing) { syncAgain = true; return; }
  syncing = sync(data, cloud).then((ok) => { synced = ok; }).finally(() => {
    syncing = null;
    save(data);
    if (syncAgain) { syncAgain = false; syncNow(); }
    if (screen() === 'board') drawBoard();
  });
  if (screen() === 'board') drawSharing();
}

function drawSharing() {
  $('sharing').hidden = !cloud;
  $('open-group').textContent = data.group ? 'Group' : 'Share';
  const waiting = data.group?.pending.length;
  $('share-text').textContent = !data.group ? 'Only on this phone'
    : syncing ? 'Shared with your group. Updating.'
    : synced ? 'Shared with your group'
    : waiting ? `Can’t reach the group. ${waiting} ${waiting === 1 ? 'change' : 'changes'} waiting to upload.`
    : 'Can’t reach the group. Showing the last scores.';
}

let renaming = null; // the entry being renamed, and the board it is on

function openRename(entry, id) {
  renaming = { entry, id };
  const same = countAlike(data, entry);
  $('rank-name').value = entry.name;
  $('rename-all').checked = false;
  $('rename-all-row').hidden = same < 2;
  $('rename-all-text').textContent = `Change all ${same} scores by ${entry.name}`;
  $('renamer').returnValue = '';
  $('renamer').showModal();
}

function openBoard(id = level.id) {
  release();
  shownBoard = id;
  show('board');
  syncNow();
  drawBoard();
}

function drawBoard() {
  const id = shownBoard;
  buttons($('tabs'), modes().map((m) => [m.id, m.name]), id, (next) => { shownBoard = next; drawBoard(); });
  drawSharing();
  const ranks = viewBoard(data, id);
  $('no-ranks').hidden = ranks.length > 0;
  $('ranks').replaceChildren(...ranks.map((e, i) => {
    const row = document.createElement('li');
    const add = (parent, tag, text = '') => { const el = parent.appendChild(document.createElement(tag)); el.textContent = text; return el; };
    add(row, 'i', i + 1);
    const who = add(row, 'div');
    add(who, 'b', e.name);
    add(who, 'small', [`Held ${words(e.seconds)}`, DIFFICULTY_NAMES[e.difficulty]].filter(Boolean).join(', '));
    if (e.at) add(who, 'small', when(e.at)); // scores from the two-player version have no time
    add(row, 'strong', e.score);
    const edit = add(row, 'button', 'Edit');
    edit.className = 'quiet';
    edit.ariaLabel = `Edit name for ${e.name}, number ${i + 1}`;
    edit.onclick = () => openRename(e, id);
    return row;
  }));
}

function goHome() {
  release();
  game = newGame(level);
  drawHome();
  show('home');
}

function release() {
  tracker.stop();
  tracker.onReading = () => {};
  calibrator = steering = control = null;
  countdown = 0;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* the plank still works */ }
}

// ---- Getting into position ----

function say(title, text, progress = 0) {
  if ($('ready-title').textContent !== title) $('ready-title').textContent = title;
  if ($('ready-text').textContent !== text) $('ready-text').textContent = text;
  $('steady').firstElementChild.style.transform = `scaleX(${progress})`;
}

async function begin(useTouch) {
  release();
  unlock();
  byTouch = useTouch;
  game = newGame(level);
  show('ready');
  keepAwake();
  if (byTouch) {
    touch = { x: 0, y: 0 };
    control = { x: 0, y: 0, closeness: 1 };
    say('Drag to steer', 'Slide a finger, or use the arrow keys.', 1);
    countdown = 3.99;
    return;
  }
  say('One moment', 'Starting the camera');
  try {
    if (!(await tracker.start((status) => say('One moment', status)))) return;
  } catch (e) { say('Can’t start', e.message); return; }
  calibrator = new Calibrator();
  tracker.onReading = (face, t) => {
    faceInView = !!face;
    if (!face) {
      if (calibrator && t - seenAt > 0.5) say('Get into plank', 'Lay the phone flat under your face, with its top edge pointing away from your feet.');
      return;
    }
    seenAt = t;
    const body = toBody(face);
    if (calibrator) {
      const { progress, neutral } = calibrator.add(body);
      say('Hold still', 'Finding your centre', progress);
      if (!neutral) return;
      steering = new Steering(neutral, data.sensitivity);
      calibrator = null;
      countdown = 3.99;
    }
    control = steering.update(body);
  };
}

// ---- Flying ----

function finish() {
  const place = byTouch ? 0 : record(data, game); // touch practice isn't a plank
  save(data);
  if (!byTouch) syncNow();
  const held = Math.floor(game.time);
  release();
  $('result-title').textContent = game.done === 'finished' ? `${level.name} complete` : level.id === 'endless' ? `You held ${words(held)}` : 'Plank over';
  const clean = game.done === 'finished' && !game.bumps ? ' A clean run, with no hits.' : '';
  $('held').textContent = byTouch ? 'Touch practice. This score isn’t saved.' : `${data.name} held for ${words(held)}.${place ? ` That’s number ${place} on the leaderboard.` : ''}${clean}`;
  fill($('stats'), { Score: game.score, Coins: game.coins, 'Best streak': game.bestStreak, Hits: game.bumps });
  show('result');
}

function fill(list, values) {
  list.replaceChildren(...Object.entries(values).map(([k, v]) => {
    const row = document.createElement('div');
    row.append(Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v }));
    return row;
  }));
}

function fly(dt) {
  // Ride out a blink in tracking, and wait longer when it's only the next picture that's late.
  const visible = byTouch || seconds() - seenAt < (faceInView ? 1.5 : 0.35);
  if (byTouch) {
    const ease = Math.min(1, dt * 9);
    control = { x: control.x + (touch.x - control.x) * ease, y: control.y + (touch.y - control.y) * ease, closeness: 1 };
  }
  const endless = game.level.seconds === Infinity;
  const shown = () => (endless ? Math.floor(game.time) : Math.ceil(game.level.seconds - game.time));
  const left = shown();
  const wasLost = game.lostFor > 0.4;
  // Small steps keep the clock true to the real plank even when a phone draws slowly.
  for (let rest = dt; rest > 0 && !game.done; rest -= 0.05) {
    for (const event of step(game, Math.min(0.05, rest), visible ? control : null)) {
      play(event, game.streak);
      if (event === 'bump') navigator.vibrate?.(60);
    }
  }
  if (!wasLost && game.lostFor > 0.4) play('lost');
  const now = shown();
  if (now !== left && now > 0) {
    if (!endless && now <= 5) play('tick');
    else if (now % 15 === 0) play('mark');
  }
  const set = (id, text) => { if ($(id).textContent !== String(text)) $(id).textContent = text; };
  set('time', clock(now));
  set('time-label', `${now < 60 ? 'seconds ' : ''}${endless ? 'held' : 'left'}`);
  set('score', game.score);
  set('multi', `${multiplier(game)}x coins`);
  set('warn', game.lostFor > 0.4 ? 'Can’t see your face' : game.low ? 'Lift back up' : '');
  if (game.done) finish();
}

// ---- Tracking test ----

async function openCheck() {
  release();
  unlock();
  show('check');
  $('dot').hidden = true;
  $('readings').replaceChildren();
  const tell = (text) => { if ($('check-text').textContent !== text) $('check-text').textContent = text; };
  keepAwake();
  try { if (!(await tracker.start(tell))) return; }
  catch (e) { tell(e.message); return; }
  const recent = [];
  let drawnAt = 0;
  calibrator = new Calibrator();
  tracker.onReading = (face, t) => {
    recent.push({ t, ok: !!face });
    while (recent[0].t < t - 2) recent.shift();
    let c = null;
    if (face) {
      const body = toBody(face);
      if (calibrator) {
        const { neutral } = calibrator.add(body);
        if (neutral) { steering = new Steering(neutral, data.sensitivity); calibrator = null; }
      }
      if (steering) c = steering.update(body);
    }
    $('dot').hidden = !c;
    if (c) { $('dot').style.left = `${50 + c.x * 42}%`; $('dot').style.top = `${50 - c.y * 42}%`; }
    tell(!face ? 'No face found. Try more light, or move the phone further under your face.'
      : !c ? 'Hold your plank still for a moment.'
      : 'Shift your body. The dot should follow smoothly.');
    if (t - drawnAt < 0.3) return;
    drawnAt = t;
    const span = Math.max(0.1, t - recent[0].t);
    fill($('readings'), {
      'Face found': `${Math.round((100 * recent.filter((r) => r.ok).length) / recent.length)}%`,
      'Per second': Math.round((recent.length - 1) / span),
      Closeness: c ? `${c.closeness.toFixed(2)}x` : '–',
    });
  };
}

// ---- Loop ----

function resize() {
  const scale = Math.min(2, devicePixelRatio || 1);
  const { clientWidth: w, clientHeight: h } = canvas;
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return [w, h];
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let last = seconds();
function frame() {
  const now = seconds();
  const dt = Math.min(0.5, now - last); // real time, unless the page was frozen
  last = now;
  if (screen() === 'ready' && countdown > 0) {
    const before = Math.floor(countdown);
    countdown = Math.max(0, countdown - dt);
    const n = Math.floor(countdown);
    if (n >= 1) say(String(n), byTouch ? 'Slide a finger, or use the arrow keys.' : 'Shift your body to steer', 1);
    if (n !== before && n >= 1) play('tick');
    if (n < 1) { countdown = 0; play('go'); show('fly'); }
  } else if (screen() === 'fly') {
    fly(dt);
  } else if (screen() === 'home') {
    // The glider flies itself behind the menu
    if (!calm.matches || !game.distance) game.distance += calm.matches ? 6 : dt * 0.5;
    const x = center(level, gliderDistance(game) + 0.15);
    game.bank += (clamp((x - game.x) * 60, -1, 1) - game.bank) * 0.05;
    game.x = x;
  }
  if (screen() !== 'check') {
    const [w, h] = resize();
    draw(ctx, w, h, game, now, screen() === 'home' || screen() === 'result' ? 0.33 : 0.66);
  }
  requestAnimationFrame(frame);
}

// ---- Buttons ----

$('start').onclick = () => begin(false);
$('touch').onclick = () => begin(true);
$('open-check').onclick = openCheck;
$('recenter').onclick = () => { if (tracker.running) { steering = null; calibrator = new Calibrator(); } };
$('again').onclick = () => begin(byTouch);
$('done').onclick = goHome;
$('open-board').onclick = $('see-board').onclick = () => openBoard();
$('length').min = CUSTOM_MIN;
$('length').max = CUSTOM_MAX;
$('length').oninput = () => {
  data.custom.seconds = Number($('length').value);
  save(data);
  pick('custom');
};
const stop = () => {
  if (screen() === 'fly') { end(game, 'stopped'); finish(); } else goHome();
};
document.querySelectorAll('.stop').forEach((b) => { b.onclick = stop; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ['ready', 'fly', 'check'].includes(screen())) stop();
});

const showSens = () => { $('sens-label').textContent = `${Number($('sensitivity').value).toFixed(1)}x (higher needs less movement)`; };
$('sensitivity').oninput = showSens;
$('edit').onclick = () => {
  $('name').value = data.name;
  $('sensitivity').value = data.sensitivity;
  $('sound').checked = data.sound;
  showSens();
  $('editor').returnValue = '';
  $('editor').showModal();
};
$('editor').onclose = () => {
  if ($('editor').returnValue !== 'save') return;
  data.name = $('name').value.trim() || data.name;
  data.sensitivity = Number($('sensitivity').value);
  data.sound = sound.on = $('sound').checked;
  save(data);
  drawHome();
};

$('renamer').onclose = () => {
  if ($('renamer').returnValue !== 'save') return;
  rename(data, renaming.id, renaming.entry, $('rank-name').value, $('rename-all').checked);
  save(data);
  syncNow();
  drawBoard();
};

function drawGroup(error = '') {
  $('no-group').hidden = !!data.group;
  $('in-group').hidden = !data.group;
  $('grouper-title').textContent = data.group ? 'Your group' : 'Share leaderboard';
  $('group-code').textContent = data.group ? showCode(data.group.code) : '';
  $('send-code').textContent = navigator.share ? 'Send code' : 'Copy code';
  $('group-error').textContent = error;
}
// Runs a step that needs the internet, with the buttons off until it's done.
async function groupStep(work) {
  const parts = [$('start-group'), $('join-group')];
  parts.forEach((b) => { b.disabled = true; });
  let error = '';
  try { error = (await work()) ?? ''; }
  catch (e) { error = e.status ? 'The leaderboard service refused that. Try again later.' : 'Couldn’t connect. Check the internet, then try again.'; }
  parts.forEach((b) => { b.disabled = false; });
  drawGroup(error);
}
function enterGroup(code) {
  joinGroup(data, code);
  save(data);
  syncNow();
  drawBoard();
}
$('open-group').onclick = () => { $('code').value = ''; drawGroup(); $('grouper').showModal(); };
$('close-group').onclick = () => $('grouper').close();
$('start-group').onclick = () => groupStep(async () => {
  const code = newCode();
  await cloud.createGroup(code);
  enterGroup(code);
});
$('join-form').onsubmit = (e) => {
  e.preventDefault();
  if (data.group) return;
  groupStep(async () => {
    const code = readCode($('code').value);
    if (!code) return 'That isn’t a full code. It has 10 letters and numbers.';
    if (!(await cloud.hasGroup(code))) return 'No group has that code. Check it and try again.';
    enterGroup(code);
  });
};
$('send-code').onclick = async () => {
  const code = showCode(data.group.code);
  try {
    if (navigator.share) await navigator.share({ text: `Plank Glider group code: ${code}` });
    else { await navigator.clipboard.writeText(code); $('send-code').textContent = 'Copied'; }
  } catch { /* closed the share sheet; the code is on screen to copy */ }
};
$('leave-group').onclick = () => {
  if (!confirm(`Leave this group? You’ll need the code ${showCode(data.group.code)} to come back. Scores you’ve shared stay in the group.`)) return;
  leaveGroup(data);
  save(data);
  drawGroup();
  drawBoard();
};
addEventListener('online', syncNow);

const point = (e) => {
  const box = canvas.getBoundingClientRect();
  touch.x = clamp((((e.clientX - box.left) / box.width) * 2 - 1) / 0.88, -1, 1);
  touch.y = clamp((0.62 - (e.clientY - box.top) / box.height) * 4, -1, 1);
};
$('fly').addEventListener('pointerdown', point);
$('fly').addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'mouse') point(e); });
$('fly').style.touchAction = 'none';
addEventListener('keydown', (e) => {
  const move = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.25], ArrowDown: [0, -0.25] }[e.key];
  if (!move || screen() !== 'fly') return;
  e.preventDefault();
  touch.x = clamp(touch.x + move[0], -1, 1);
  touch.y = clamp(touch.y + move[1], -1, 1);
});

drawHome();
syncNow();
requestAnimationFrame(frame);
