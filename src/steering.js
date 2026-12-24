// Turns face measurements into glider controls. No camera or DOM code here.
//
// A face reading is { t, u, v, size }: u,v are the face centre measured from the
// middle of the picture (u right as the player sees it, v towards the top of the phone)
// and size is the face size, all in the same unit. u/size is then the real sideways
// distance in "faces" (about 10 cm), whatever height the player holds.

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const REACH_X = 0.75; // faces moved for full steering at sensitivity 1
const REACH_Y = 0.6;

export const toBody = (f) => ({ t: f.t, x: f.u / f.size, y: f.v / f.size, size: f.size });

// One Euro filter: smooths hard when still, follows quickly when moving.
export class Smoother {
  constructor(minCutoff = 1.4, beta = 1.2) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.reset();
  }
  reset() { this.value = null; this.speed = 0; this.t = 0; }
  next(raw, t) {
    if (this.value === null) { this.value = raw; this.t = t; return raw; }
    const dt = t - this.t;
    if (dt <= 0) return this.value;
    const mix = (cutoff) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };
    this.speed += mix(1) * ((raw - this.value) / dt - this.speed);
    this.value += mix(this.minCutoff + this.beta * Math.abs(this.speed)) * (raw - this.value);
    this.t = t;
    return this.value;
  }
}

// Learns the resting plank position once the face has been still for `hold` seconds.
export class Calibrator {
  constructor(hold = 1.5) { this.hold = hold; this.samples = []; }
  // Returns { progress 0..1, neutral } where neutral is null until ready.
  add(body) {
    const last = this.samples.at(-1);
    if (last && body.t - last.t > 0.5) this.samples = [];
    this.samples.push(body);
    while (this.samples.length > 1 && !this.isSteady()) this.samples.shift();
    const progress = clamp((body.t - this.samples[0].t) / this.hold, 0, 1);
    if (progress < 1 || this.samples.length < 8) return { progress: Math.min(progress, 0.99), neutral: null };
    const mean = (k) => this.samples.reduce((sum, s) => sum + s[k], 0) / this.samples.length;
    return { progress: 1, neutral: { x: mean('x'), y: mean('y'), size: mean('size') } };
  }
  isSteady() {
    const range = (k) => {
      const v = this.samples.map((s) => s[k]);
      return Math.max(...v) - Math.min(...v);
    };
    return range('x') < 0.3 && range('y') < 0.3 && range('size') < 0.15 * this.samples[0].size;
  }
}

export class Steering {
  constructor(neutral, sensitivity = 1) {
    this.neutral = neutral;
    this.sensitivity = sensitivity;
    this.fx = new Smoother();
    this.fy = new Smoother();
    this.fs = new Smoother(1, 0.5);
  }
  // x: -1 left..1 right, y: -1 back..1 forward, closeness: 1 at rest, above 1 nearer the phone.
  update(body) {
    const x = this.fx.next((body.x - this.neutral.x) / REACH_X, body.t);
    const y = this.fy.next((body.y - this.neutral.y) / REACH_Y, body.t);
    const closeness = this.fs.next(body.size / this.neutral.size, body.t);
    return {
      x: clamp(x * this.sensitivity, -1, 1),
      y: clamp(y * this.sensitivity, -1, 1),
      closeness,
    };
  }
}
