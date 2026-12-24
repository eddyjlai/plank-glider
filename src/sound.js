// Short synthesised sounds, so a player can follow along with their eyes shut.
let audio = null;
export const sound = { on: true };

// iPhones only allow sound after a tap, so call this from one.
export function unlock() {
  const Ctx = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctx) return;
  audio ??= new Ctx();
  audio.resume?.().catch(() => {});
}

function note(freq, at, length, type = 'sine', volume = 0.2, to = freq) {
  const t = audio.currentTime + at;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + length);
}

const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];
const SOUNDS = {
  coin: (streak) => note(SCALE[Math.max(0, streak - 1) % 10], 0, 0.18),
  levelup: () => [784, 1047, 1568].forEach((f, i) => note(f, i * 0.07, 0.25)),
  bump: () => note(180, 0, 0.25, 'square', 0.12, 70),
  low: () => [440, 330].forEach((f, i) => note(f, i * 0.16, 0.2, 'triangle', 0.3)),
  lost: () => note(392, 0, 0.35, 'triangle', 0.25, 262),
  tick: () => note(660, 0, 0.12, 'triangle', 0.25),
  go: () => note(1047, 0, 0.4, 'triangle', 0.3),
  mark: () => [660, 880].forEach((f, i) => note(f, i * 0.1, 0.2, 'triangle', 0.25)),
  finished: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.13, 0.5, 'triangle', 0.25)),
  dropped: () => [392, 330, 262].forEach((f, i) => note(f, i * 0.16, 0.35, 'triangle', 0.22)),
};

export function play(name, arg) {
  if (sound.on && audio?.state === 'running') SOUNDS[name]?.(arg);
}
