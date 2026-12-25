// Draws the world from straight above. The player is looking down at the floor,
// so the phone becomes a window onto the water below.
import { center, halfWidth, coinsBetween, rocksBetween, hash } from './course.js';
import { gliderDistance, GLIDER_R, COIN_R } from './game.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');

export function draw(ctx, W, H, g, clock, horizon = 0.66) {
  const { level } = g;
  const c = level.colors;
  const U = W / 2;
  const base = H * horizon;
  const X = (x) => (x + 1) * U;
  const Y = (d) => base - (d - g.distance) * U;
  const top = g.distance + base / U + 0.3;
  const bottom = g.distance - (H - base) / U - 0.3;

  const hitAge = g.hit && !g.done ? g.time - g.lastBump : 9; // seconds since the last hit
  ctx.save();
  if (hitAge < 0.4 && !still.matches) {
    // Shake, zoomed in slightly so the edges stay covered
    const push = U * 0.045 * (1 - hitAge / 0.4);
    ctx.translate(W / 2 + push * Math.sin(hitAge * 70), H / 2 + push * Math.cos(hitAge * 55));
    ctx.scale(1.06, 1.06);
    ctx.translate(-W / 2, -H / 2);
  }

  ctx.fillStyle = c.water;
  ctx.fillRect(0, 0, W, H);

  // Ripples, fixed to the water
  ctx.strokeStyle = 'rgba(255,255,255,.4)';
  ctx.lineWidth = U * 0.012;
  ctx.lineCap = 'round';
  for (let i = Math.floor(bottom / 0.34); i * 0.34 < top; i++) {
    const x = X((hash(i + 3) - 0.5) * 1.5);
    const y = Y(i * 0.34);
    const len = U * (0.05 + hash(i + 9) * 0.08);
    ctx.beginPath();
    ctx.moveTo(x - len, y);
    ctx.quadraticCurveTo(x, y - U * 0.03, x + len, y);
    ctx.stroke();
  }

  const bank = (side, inset, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(side < 0 ? -9 : W + 9, H + 9);
    for (let d = bottom; d <= top; d += 0.06) {
      const wobble = 0.018 * Math.sin(d * 9 + side) + 0.012 * Math.sin(d * 17);
      ctx.lineTo(X(center(level, d) + side * (halfWidth(level, d) + inset + Math.abs(wobble))), Y(d));
    }
    ctx.lineTo(side < 0 ? -9 : W + 9, -9);
    ctx.fill();
  };
  for (const side of [-1, 1]) {
    bank(side, -0.05, c.shallow);
    bank(side, 0, c.beach);
    bank(side, 0.07, c.land);
  }

  // Trees on the banks, lit from the top left
  for (let i = Math.floor(bottom / 0.13); i * 0.13 < top; i++) {
    const d = i * 0.13;
    const side = i % 2 ? 1 : -1;
    const r = 0.045 + hash(i) * 0.05;
    const x = center(level, d) + side * (halfWidth(level, d) + 0.19 + hash(i + 50) * 0.5);
    if (Math.abs(x) > 1.15) continue;
    dot(ctx, X(x) + U * 0.025, Y(d) + U * 0.03, U * r, 'rgba(0,40,60,.18)');
    dot(ctx, X(x), Y(d), U * r, c.tree);
    dot(ctx, X(x) - U * r * 0.28, Y(d) - U * r * 0.3, U * r * 0.5, 'rgba(255,255,255,.18)');
  }

  for (const rock of rocksBetween(level, bottom, top)) {
    const [x, y, r] = [X(rock.x), Y(rock.d), rock.r * U];
    dot(ctx, x, y, r * 1.3, c.shallow);
    const corners = [...Array(8).keys()].map((k) => {
      const a = (k / 8) * Math.PI * 2 + rock.id;
      const len = r * (0.85 + hash(rock.id * 8 + k) * 0.22);
      return [x + Math.cos(a) * len, y + Math.sin(a) * len];
    });
    shape(ctx, corners, c.rock);
    shape(ctx, corners.map(([a, b]) => [x - r * 0.18 + (a - x) * 0.55, y - r * 0.2 + (b - y) * 0.55]), 'rgba(255,255,255,.28)');
  }

  for (const coin of coinsBetween(level, bottom, top)) {
    if (g.taken.has(coin.id)) continue;
    const [x, y, r] = [X(coin.x), Y(coin.d), COIN_R * U];
    const turn = still.matches ? 1 : 0.55 + 0.45 * Math.abs(Math.cos(clock * 2.4 + coin.id * 0.4));
    oval(ctx, x + r * 0.35, y + r * 0.5, r * turn, r, 'rgba(0,40,60,.2)');
    oval(ctx, x, y, r * turn, r, '#e08a00');
    oval(ctx, x, y, r * turn * 0.8, r * 0.8, '#ffd21f');
    oval(ctx, x - r * turn * 0.2, y - r * 0.25, r * turn * 0.25, r * 0.3, '#fff3b0');
  }

  if (hitAge < 0.7) splash(ctx, X(g.hit.x), Y(g.hit.d), U, hitAge / 0.7);
  glider(ctx, X(g.x), Y(gliderDistance(g)), U * GLIDER_R * 1.75, g, clock);
  ctx.restore();
  if (hitAge < 1.3) hitLabel(ctx, W, X(g.x), Y(gliderDistance(g)), U, g.hit, hitAge / 1.3);
}

function splash(ctx, x, y, U, k) {
  ctx.globalAlpha = 1 - k;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = U * 0.03 * (1 - k * 0.6);
  ctx.beginPath();
  ctx.arc(x, y, U * (0.1 + 0.3 * k), 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + hash(i) * 0.5;
    const far = U * (0.12 + (0.25 + hash(i + 20) * 0.2) * k);
    dot(ctx, x + Math.cos(a) * far, y + Math.sin(a) * far, U * 0.032 * (1 - k * 0.5), '#fff');
  }
  ctx.globalAlpha = 1;
}

// What the hit cost, floating up from the glider
function hitLabel(ctx, W, x, y, U, hit, k) {
  const lines = [hit.loss && `\u2212${hit.loss}`, hit.streakLost && 'Streak lost'].filter(Boolean);
  ctx.save();
  ctx.globalAlpha = Math.min(1, (1 - k) * 3);
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#07364a';
  ctx.fillStyle = '#fff';
  const rise = still.matches ? 0 : k * U * 0.15;
  lines.reverse().forEach((text, i) => {
    const size = U * (text === 'Streak lost' ? 0.15 : 0.24);
    ctx.font = `900 ${size}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
    ctx.lineWidth = size * 0.22;
    const half = ctx.measureText(text).width / 2 + size * 0.2;
    const at = [Math.min(W - half, Math.max(half, x)), y - U * 0.26 - rise - i * U * 0.18];
    ctx.strokeText(text, ...at);
    ctx.fillText(text, ...at);
  });
  ctx.restore();
}

function glider(ctx, x, y, s, g, clock) {
  const blink = !g.done && g.time - g.lastBump < 0.9 && Math.floor(clock * 10) % 2 === 0;
  const height = g.low ? 0.25 : 1; // the shadow closes in as the glider sinks
  const wing = (dx, dy, k, left, right, body) => {
    ctx.save();
    ctx.translate(x + dx, y + dy);
    ctx.rotate(g.bank * 0.45);
    ctx.scale(k * (1 - Math.abs(g.bank) * 0.18), k);
    shape(ctx, [[0, -s], [-s * 1.15, s * 0.62], [0, s * 0.32]], left);
    shape(ctx, [[0, -s], [s * 1.15, s * 0.62], [0, s * 0.32]], right);
    shape(ctx, [[0, -s], [-s * 0.2, s * 0.5], [0, s * 0.74], [s * 0.2, s * 0.5]], body);
    ctx.restore();
  };
  const shade = 'rgba(0,40,60,.26)';
  wing(s * 0.55 * height, s * 0.8 * height, 0.92, shade, shade, shade);
  ctx.globalAlpha = blink ? 0.45 : 1;
  wing(0, 0, 1, '#ff6a4a', '#d8321a', '#fff');
  ctx.globalAlpha = 1;
}

function dot(ctx, x, y, r, color) { oval(ctx, x, y, r, r, color); }
function oval(ctx, x, y, rx, ry, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}
function shape(ctx, points, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}
