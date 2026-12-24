import { LEVELS, center } from './course.js';
import { newGame, step, multiplier, gliderDistance } from './game.js';
import { toBody, Calibrator, Steering, clamp } from './steering.js';
import { Tracker } from './tracker.js';
import { draw } from './draw.js';
import { play, unlock, sound } from './sound.js';
import { load, save, record } from './store.js';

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
let countdown = 0;      // seconds until take-off, 0 when not counting
let touch = { x: 0, y: 0 };
let wakeLock = null;

const player = () => data.players[data.current];
const other = () => data.players[1 - data.current];
const seconds = () => performance.now() / 1000;
const show = (screen) => { app.dataset.screen = screen; };
const screen = () => app.dataset.screen;

// ---- Home ----

function drawHome() {
  $('players').replaceChildren(...data.players.map((p, i) => {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.ariaPressed = String(i === data.current);
    b.onclick = () => { data.current = i; save(data); drawHome(); };
    return b;
  }));
  $('levels').replaceChildren(...LEVELS.map((l) => {
    const b = document.createElement('button');
    const add = (tag, text) => { const e = b.appendChild(document.createElement(tag)); e.textContent = text; return e; };
    add('i', '').style.background = `linear-gradient(105deg, ${l.colors.land} 32%, ${l.colors.beach} 32% 40%, ${l.colors.water} 40%)`;
    add('b', `${l.name}, ${l.seconds} seconds`);
    add('small', l.note);
    const best = player().best[l.id];
    add('span', best ? `Best ${best.score}` : '');
    b.ariaPressed = String(l === level);
    b.onclick = () => { level = l; game = newGame(level); drawHome(); };
    return b;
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
      steering = new Steering(neutral, player().sensitivity);
      calibrator = null;
      countdown = 3.99;
    }
    control = steering.update(body);
  };
}

// ---- Flying ----

function finish() {
  const isBest = !byTouch && record(player(), game); // touch practice isn't a plank
  save(data);
  const held = Math.floor(game.time);
  release();
  $('result-title').textContent = game.done === 'finished' ? `${level.name} complete` : 'Plank over';
  $('held').textContent = byTouch ? 'Touch practice. This score isn’t saved.' : `${player().name} held for ${held} ${held === 1 ? 'second' : 'seconds'}.${isBest ? ' That’s a new best score.' : ''}`;
  fill($('stats'), { Score: game.score, Coins: game.coins, 'Best streak': game.bestStreak });
  $('swap').textContent = `${other().name}’s turn`;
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
  const visible = byTouch || seconds() - seenAt < 0.35;
  if (byTouch) {
    const ease = Math.min(1, dt * 9);
    control = { x: control.x + (touch.x - control.x) * ease, y: control.y + (touch.y - control.y) * ease, closeness: 1 };
  }
  const left = Math.ceil(game.level.seconds - game.time);
  const wasLost = game.lostFor > 0.4;
  for (const event of step(game, dt, visible ? control : null)) {
    play(event, game.streak);
    if (event === 'bump') navigator.vibrate?.(60);
  }
  if (!wasLost && game.lostFor > 0.4) play('lost');
  const now = Math.ceil(game.level.seconds - game.time);
  if (now !== left && now > 0) {
    if (now <= 5) play('tick');
    else if (now % 15 === 0) play('mark');
  }
  const set = (id, text) => { if ($(id).textContent !== String(text)) $(id).textContent = text; };
  set('time', now);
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
        if (neutral) { steering = new Steering(neutral, player().sensitivity); calibrator = null; }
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
  const dt = Math.min(0.05, now - last);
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
$('swap').onclick = () => { data.current = 1 - data.current; save(data); goHome(); };
const stop = () => {
  if (screen() === 'fly') { game.done = 'stopped'; finish(); } else goHome();
};
document.querySelectorAll('.stop').forEach((b) => { b.onclick = stop; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ['ready', 'fly', 'check'].includes(screen())) stop();
});

const showSens = () => { $('sens-label').textContent = `${Number($('sensitivity').value).toFixed(1)}x (higher needs less movement)`; };
$('sensitivity').oninput = showSens;
$('edit').onclick = () => {
  $('name').value = player().name;
  $('sensitivity').value = player().sensitivity;
  $('sound').checked = data.sound;
  showSens();
  $('editor').returnValue = '';
  $('editor').showModal();
};
$('editor').onclose = () => {
  if ($('editor').returnValue !== 'save') return;
  player().name = $('name').value.trim() || player().name;
  player().sensitivity = Number($('sensitivity').value);
  data.sound = sound.on = $('sound').checked;
  save(data);
  drawHome();
};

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
requestAnimationFrame(frame);
