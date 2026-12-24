// Finds the face with MediaPipe, in the browser. Camera pictures never leave the phone.
const VERSION = '1.5.0';
const LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let landmarkerReady = null;

function loadLandmarker() {
  landmarkerReady ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import(`${LIB}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${LIB}/wasm`);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
    try { return await FaceLandmarker.createFromOptions(files, options('GPU')); }
    catch { return FaceLandmarker.createFromOptions(files, options('CPU')); }
  })();
  landmarkerReady.catch(() => { landmarkerReady = null; }); // allow another try
  return landmarkerReady;
}

// Landmarks (0..1 across the raw picture) to a face reading; see steering.js.
export function readFace(points, aspect, t) {
  const at = (i) => ({ x: (0.5 - points[i].x) * aspect, y: 0.5 - points[i].y }); // mirrored
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const [eyeA, eyeB, mouthA, mouthB] = [33, 263, 61, 291].map(at);
  const mean = (k) => (eyeA[k] + eyeB[k] + mouthA[k] + mouthB[k]) / 4;
  // Mixing width and height keeps the size steady when the head turns or nods.
  const size = Math.sqrt(gap(eyeA, eyeB) * gap(at(10), at(152)));
  return size > 0.01 ? { t, u: mean('x'), v: mean('y'), size } : null;
}

export class Tracker {
  constructor(video) { this.video = video; this.running = false; this.run = 0; this.onReading = () => {}; }

  // Must be called from a tap. Throws an Error with a message meant for the player.
  async start(onStatus = () => {}) {
    const run = ++this.run;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('The camera only works when this page is opened from a secure (https) address.');
    }
    onStatus('Starting the camera');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new Error('Camera access is off. Allow the camera for this page, then try again.');
      if (e.name === 'NotFoundError') throw new Error('No camera was found on this device.');
      throw new Error('The camera could not start. Close other apps using it, then try again.');
    }
    if (run !== this.run) { stream.getTracks().forEach((t) => t.stop()); return false; }
    this.stream = stream;
    this.video.srcObject = stream;
    try {
      await this.video.play();
      onStatus('Loading face tracking (the first time takes longer)');
      this.landmarker = await loadLandmarker();
    } catch {
      if (run !== this.run) return false;
      this.stop();
      throw new Error('Face tracking could not load. Check the internet connection, then try again.');
    }
    if (run !== this.run) return false;
    this.running = true;
    this.lastFrame = -1;
    this.loop(run);
    return true;
  }

  loop(run) {
    if (!this.running || run !== this.run) return;
    const { video } = this;
    if (video.readyState >= 2 && video.currentTime !== this.lastFrame) {
      this.lastFrame = video.currentTime;
      const now = performance.now();
      let reading = null;
      try {
        const face = this.landmarker.detectForVideo(video, now).faceLandmarks[0];
        if (face) reading = readFace(face, video.videoWidth / video.videoHeight, now / 1000);
      } catch (e) { console.error('Face tracking failed on a frame', e); }
      this.onReading(reading, now / 1000);
    }
    requestAnimationFrame(() => this.loop(run));
  }

  stop() {
    this.run++;
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
