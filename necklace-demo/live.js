// Live try-on: follows the body in a camera picture and keeps the necklace on it.
//   const live = await createLive(canvas)     loads the models and prepares the graphics chip
//   live.step(frame, time, necklace, adjust)  reads one frame, draws it, and says how the shopper should stand
//   grab(video, frame)                        copies the camera into a mirrored 3:4 picture, like the photo mode
//
// Every frame: the chest is followed from the last frame by comparing the two pictures (fast and very steady).
// In turn, a few times a second: body points, hair and clothes, and the face. They correct any drift.
import { FilesetResolver, FaceLandmarker, PoseLandmarker, ImageSegmenter } from './vendor/vision_bundle.mjs';
import { findTorso, findNeck, findShoulders, readable, boxBlur, makeCanvas, clamp, lerp, median, FACE_OVAL, IRIS_CM, EYES_CM, NOSE_CHIN_CM } from './engine.js';
import { createPainter } from './gl.js';

const SMALL = 4;                // the chest is followed in a picture this many times smaller
const REACH_CM = 12, POINTS = 61;   // how much of the shoulder line is remembered on each side of the neck

// A filter that is calm when things are still and quick when they move (One Euro filter).
class Steady {
  constructor(calm, quick = 0) { this.calm = calm; this.quick = quick; }
  reset() { this.v = undefined; }
  next(v, t) {
    if (this.v === undefined) { this.v = v; this.d = 0; this.t = t; return v; }
    const dt = Math.max(1e-3, (t - this.t) / 1000), a = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    this.d = lerp(this.d, (v - this.v) / dt, a(1)); this.t = t;
    return this.v = lerp(this.v, v, a(this.calm + this.quick * Math.abs(this.d)));
  }
}

let shared;
function load() {
  shared ??= (async () => {
    const files = await FilesetResolver.forVisionTasks(new URL('./vendor/wasm', import.meta.url).href);
    const make = async (delegate) => {
      const base = (f) => ({ modelAssetPath: new URL(`./models/${f}`, import.meta.url).href, delegate });
      const [face, pose, seg] = await Promise.all([
        FaceLandmarker.createFromOptions(files, { baseOptions: base('face_landmarker.task'), runningMode: 'VIDEO', numFaces: 1 }),
        PoseLandmarker.createFromOptions(files, { baseOptions: base('pose_landmarker_lite.task'), runningMode: 'VIDEO', numPoses: 1 }),
        ImageSegmenter.createFromOptions(files, { baseOptions: base('selfie_multiclass_256x256.tflite'), runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true }),
      ]);
      const c = makeCanvas(256, 256); c.getContext('2d').fillRect(0, 0, 256, 256);   // the first run is slow, so do it now
      face.detectForVideo(c, 1); pose.detectForVideo(c, 1);
      const r = seg.segmentForVideo(c, 1), n = r.confidenceMasks[0].getAsFloat32Array().length; r.close();
      if (!n) throw new Error('No mask');
      return { face, pose, seg, clock: 1, delegate };
    };
    try { return await make('GPU'); } catch (e) { console.warn('Graphics chip not usable for tracking, using the processor.', e); return make('CPU'); }
  })();
  shared.catch(() => { shared = undefined; });
  return shared;
}

export function grab(video, frame, maxHeight = 960) {
  const vw = video.videoWidth || video.width, vh = video.videoHeight || video.height, w = Math.min(vw, vh * 0.75), h = w / 0.75, k = Math.min(1, maxHeight / h);
  const W = Math.round(w * k / SMALL) * SMALL, H = Math.round(h * k / SMALL) * SMALL;
  if (frame.width !== W || frame.height !== H) { frame.width = W; frame.height = H; }
  const g = frame.getContext('2d');
  g.setTransform(-1, 0, 0, 1, W, 0); g.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, W, H); g.setTransform(1, 0, 0, 1, 0, 0);
  return frame;
}

export async function createLive(canvas) {
  const tools = await load(), painter = canvas ? createPainter(canvas) : null;
  return new Live(tools, painter);
}

class Live {
  constructor(tools, painter) { this.tools = tools; this.painter = painter; this.budget = 20; this.cost = { pose: 12, seg: 18, face: 10 }; this.reset(); }

  reset() {
    this.turnOf = 0; this.show = 0; this.last = 0; this.lost = 1e9;
    this.now = null; this.hands = []; this.faceMissed = false; this.faceAt = -1e9;
    this.face = this.body = this.anchor = this.shape = this.maskNow = this.light = this.prev = this.poseSeen = null;
    this.scale = new Steady(0.4, 0.01); this.turn = new Steady(0.5, 0.5); this.lean = new Steady(0.3);
    this.offX = new Steady(0.35, 0.02); this.offY = new Steady(0.35, 0.02);
    this.hint = { text: '', ok: false, since: 0, next: '' };
  }

  step(frame, now, item, adj) {
    const W = frame.width, H = frame.height, dt = this.last ? now - this.last : 33; this.last = now;
    if (this.W !== W || this.H !== H) { this.reset(); this.last = now; this.W = W; this.H = H; }
    this.time = now;
    this.look(frame);
    if (this.anchor && this.prev) this.follow();

    // Run the readings in turn, as many as fit in the time for one frame, but always at least one.
    if (this.faceMissed) this.turnOf = this.face ? 3 : 0;   // look for the face again first
    const order = !this.face ? ['face', 'pose', 'seg'] : ['pose', 'seg', 'pose', 'face'], started = performance.now();
    for (let i = 0; i < 3; i++) {
      const job = order[this.turnOf % order.length], t = performance.now();
      if (i && this.face && t - started + this.cost[job] > this.budget) break;
      this[job + 'Read'](frame, now); this.turnOf++;
      this.cost[job] = lerp(this.cost[job], performance.now() - t, 0.15);
      if (job === 'face' && !this.face) { this.turnOf = 0; break; }
    }
    this.lost = this.face ? 0 : now - this.faceAt;
    if (this.lost > 500) this.anchor = this.shape = this.now = null;
    if (this.anchor && this.mid) {
      // Body points are right on average but tremble; the followed chest is steady but can drift. Lean gently towards the points.
      const { anchor, mid } = this, off = Math.hypot(mid.x - anchor.x, mid.y - anchor.y) / this.ppc, pull = (off > 7 ? 0.5 : lerp(0.035, 0.2, clamp((off - 1) / 4, 0, 1))) * clamp(dt / 33, 0.3, 4);
      anchor.x = lerp(anchor.x, mid.x, Math.min(1, pull)); anchor.y = lerp(anchor.y, mid.y, Math.min(1, pull));
    }
    const fresh = this.compose(dt);
    if (fresh) this.body = fresh;
    this.show = clamp(this.show + (fresh && this.lost === 0 ? dt : -dt) / 250, 0, 1);
    this.prev = this.small; this.painter?.draw(frame, this.show > 0 ? this.body : null, item, adj, this.show);
    return { body: fresh, hint: this.advise(now), show: this.show };
  }

  // Every reading needs its own, always increasing, time stamp.
  stamp() { return this.tools.clock = Math.max(this.tools.clock + 1, Math.round(this.time)); }

  // After an error the models cannot be used again, so the next start loads fresh ones.
  close() { shared = undefined; for (const k of ['face', 'pose', 'seg']) try { this.tools[k].close(); } catch { /* already broken */ } }

  // A small grey copy of the frame, for following the chest and reading the light.
  look(frame) {
    const w = this.W / SMALL, h = this.H / SMALL;
    if (this.tiny?.width !== w || this.tiny?.height !== h) { this.tiny = makeCanvas(w, h); this.tinyG = this.tiny.getContext('2d', { willReadFrequently: true }); this.tinyG.imageSmoothingQuality = 'medium'; }
    this.tinyG.drawImage(frame, 0, 0, w, h);
    const d = this.tinyG.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    this.small = { w, h, g };
  }

  // Finds how far the chest moved since the last frame (Lucas-Kanade tracking on one large patch).
  follow() {
    const { w, h, g: B } = this.small, A = this.prev.g, { anchor, ppc } = this, k = ppc / SMALL;
    const cx = anchor.x / SMALL, cy = anchor.y / SMALL, x0 = Math.max(2, Math.round(cx - 13 * k)), x1 = Math.min(w - 3, Math.round(cx + 13 * k)), y0 = Math.max(2, Math.round(cy - 8 * k)), y1 = Math.min(h - 3, Math.round(cy + 12 * k));
    const step = Math.max(1, Math.round(Math.sqrt((x1 - x0) * (y1 - y0) / 3500))), pts = [];
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
      if (this.maskNow && !this.maskNow.onBody(x * SMALL, y * SMALL)) continue;
      const i = y * w + x, gx = (A[i + 1] - A[i - 1]) / 2, gy = (A[i + w] - A[i - w]) / 2;
      if (gx * gx + gy * gy > 2) pts.push(x, y, gx, gy, A[i]);
    }
    if (pts.length < 5 * 60) return;
    const solve = (dx, dy) => {
      let miss = 0, n = 0;
      for (let turn = 0; turn < 10; turn++) {
        let a = 0, b = 0, c = 0, p = 0, q = 0; miss = n = 0;
        for (let i = 0; i < pts.length; i += 5) {
          const x = pts[i] + dx, y = pts[i + 1] + dy, ix = x | 0, iy = y | 0;
          if (x < 1 || y < 1 || ix >= w - 2 || iy >= h - 2) continue;
          const fx = x - ix, fy = y - iy, o = iy * w + ix, v = (B[o] * (1 - fx) + B[o + 1] * fx) * (1 - fy) + (B[o + w] * (1 - fx) + B[o + w + 1] * fx) * fy;
          const e = pts[i + 4] - v, gx = pts[i + 2], gy = pts[i + 3], m = 1 / (1 + (e / 10) ** 2);   // hands and moving hair do not fit, and count less
          a += m * gx * gx; b += m * gx * gy; c += m * gy * gy; p += m * gx * e; q += m * gy * e; miss += Math.min(30, Math.abs(e)); n++;
        }
        const calm = n * 1.5; a += calm; c += calm;    // little texture: rather stay than run away
        const det = a * c - b * b, ux = (c * p - b * q) / det, uy = (a * q - b * p) / det;
        dx += ux; dy += uy;
        if (Math.abs(ux) + Math.abs(uy) < 0.01) break;
      }
      return { dx, dy, miss: n ? miss / n : 99 };
    };
    let best = solve(0, 0);
    if (this.speed && Math.hypot(this.speed.dx, this.speed.dy) > 1) { const o = solve(this.speed.dx, this.speed.dy); if (o.miss < best.miss) best = o; }
    const far = 5 * k;                                 // more than 5 cm in one frame is a scene change, not a movement
    if (best.miss > 14 || Math.hypot(best.dx, best.dy) > far) { this.speed = null; return; }
    this.speed = best; anchor.x += best.dx * SMALL; anchor.y += best.dy * SMALL;
    if (this.mid) { this.mid.x += best.dx * SMALL; this.mid.y += best.dy * SMALL; }
  }

  faceRead(frame, now) {
    const f = this.tools.face.detectForVideo(frame, this.stamp()).faceLandmarks[0];
    this.faceMissed = !f;
    if (!f) { if (now - this.faceAt > 400) this.face = null; return; }   // one blurred frame is no reason to drop the necklace
    this.faceAt = now;
    const { W, H } = this, P = (i) => ({ x: f[i].x * W, y: f[i].y * H, z: f[i].z * W }), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const iris = Math.max(dist(P(469), P(471)), dist(P(474), P(476)));
    this.ppc = this.scale.next(median([iris / IRIS_CM, dist(P(33), P(263)) / EYES_CM, dist(P(168), P(152)) / NOSE_CHIN_CM]), now);
    const a = P(172), b = P(397), brow = P(10);
    this.face = { chin: P(152), jaw: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, top: brow, oval: FACE_OVAL.map(P) };
  }

  poseRead(frame, now) {
    if (!this.face) return;
    const r = this.tools.pose.detectForVideo(frame, this.stamp()), pl = r.landmarks[0], { W, H, ppc, face } = this;
    const seen = !!pl && [11, 12].every((i) => pl[i].visibility > 0.4 && pl[i].y * H > face.chin.y - ppc * 2);
    this.poseSeen = seen;
    let mid;
    if (seen) {
      [this.sL, this.sR] = [pl[11], pl[12]].map((p) => ({ x: p.x * W, y: p.y * H })).sort((a, b) => a.x - b.x);
      mid = { x: (this.sL.x + this.sR.x) / 2, y: (this.sL.y + this.sR.y) / 2 };
      const t = findTorso(pl, r.worldLandmarks[0], seen, W, H, ppc);
      this.rawTurn = t.turn; this.torso = { turn: this.turn.next(t.turn, now), lean: this.lean.next(t.lean, now), seen };
      this.fromJaw = { x: (mid.x - face.jaw.x) / ppc, y: (mid.y - face.jaw.y) / ppc };
    } else {
      const o = this.fromJaw ?? { x: 0, y: 11 };
      mid = { x: face.jaw.x + o.x * ppc, y: face.jaw.y + o.y * ppc };
      if (!this.shape) { this.sL = { x: mid.x - ppc * 17, y: mid.y }; this.sR = { x: mid.x + ppc * 17, y: mid.y }; }
      this.torso ??= { turn: 0, lean: 0, seen: false };
    }
    this.mid = mid;
    this.anchor ??= { ...mid };
    this.hands = pl ? this.findHands(pl) : [];
  }

  // Forearms and hands, so they can pass in front of the necklace: two end points and a thickness each.
  findHands(pl) {
    const { W, H, ppc } = this, P = (i) => ({ x: pl[i].x * W, y: pl[i].y * H }), out = [];
    for (const [elbow, wrist, little, index] of [[13, 15, 17, 19], [14, 16, 18, 20]]) {
      if (pl[wrist].visibility < 0.5) continue;
      const e = P(elbow), w = P(wrist), a = P(little), b = P(index), k = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const n = Math.max(1, Math.hypot(k.x - w.x, k.y - w.y)), tip = Math.min(14 * ppc, n * 2) / n;
      out.push([w.x, w.y, w.x + (k.x - w.x) * tip, w.y + (k.y - w.y) * tip, 4.4 * ppc]);
      if (pl[elbow].visibility > 0.3) out.push([e.x, e.y, w.x, w.y, 3.6 * ppc]);
    }
    return out;
  }

  segRead(frame, now) {
    if (!this.face || !this.anchor || !this.sL) return;
    const { W, H, ppc, face, anchor } = this, size = Math.min(ppc * 62, Math.max(W, H)), w = Math.min(size, W), h = Math.min(size, H);
    const x0 = clamp(face.chin.x - size / 2, 0, Math.max(0, W - size)), y0 = clamp(face.chin.y - size * 0.46, 0, Math.max(0, H - size));
    const c = this.crop ??= makeCanvas(256, 256); c.getContext('2d').drawImage(frame, x0, y0, w, h, 0, 0, 256, 256);
    const r = this.tools.seg.segmentForVideo(c, this.stamp()), m = r.confidenceMasks.map((q) => ({ w: q.width, h: q.height, d: Float32Array.from(q.getAsFloat32Array()) }));
    r.close();
    const mask = readable(m, x0, y0, w, h);
    const neck = findNeck(mask, { jaw: face.jaw, chin: face.chin, mid: this.mid, pxPerCm: ppc }), sh = findShoulders(mask, neck, this.sL, this.sR, face.chin, ppc, W);
    // Remember the shape of the neck and shoulders in centimetres, next to the followed point.
    const at = (x) => { const i = clamp(x, 0, W - 1.001), f = i | 0; return lerp(sh.y[f], sh.y[f + 1], i - f); };
    const line = Float32Array.from({ length: POINTS }, (_, i) => (at(neck.cx + (i / (POINTS - 1) * 2 - 1) * REACH_CM * ppc) - sh.base) / ppc);
    const one = { half: neck.half / ppc, ly: (neck.l.y - sh.base) / ppc, ry: (neck.r.y - sh.base) / ppc, line };
    const s = this.shape;
    if (!s) { this.offX.reset(); this.offY.reset(); this.shape = { ...one, count: 1 }; }
    else {
      const a = Math.max(0.18, 1 / ++s.count);
      for (const k of ['half', 'ly', 'ry']) s[k] = lerp(s[k], one[k], a);
      for (let i = 0; i < POINTS; i++) s.line[i] = lerp(s.line[i], line[i], a);
    }
    this.shape.x = this.offX.next((neck.cx - anchor.x) / ppc, now); this.shape.y = this.offY.next((sh.base - anchor.y) / ppc, now);
    this.maskNow = { m, from: { x: anchor.x, y: anchor.y, ppc, x0, y0, w, h }, onBody: (x, y) => { const b = this.maskBox(); return mask.body(x0 + (x - b.x0) / b.w * w, y0 + (y - b.y0) / b.h * h) > 0.5; } };
    this.readLight(mask, neck);
  }

  // The masks are a few frames old, so move them along with the body.
  maskBox() {
    const { from: f } = this.maskNow, k = this.ppc / f.ppc;
    return { x0: this.anchor.x + (f.x0 - f.x) * k, y0: this.anchor.y + (f.y0 - f.y) * k, w: f.w * k, h: f.h * k };
  }

  readLight(mask, neck) {
    const n = 48, { small, ppc } = this, x = neck.cx - ppc * 16, y = neck.cy - ppc * 4, s = ppc * 32, lum = new Float32Array(n * n), wt = new Float32Array(n * n);
    let sum = 0, cnt = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const px = x + (i + 0.5) / n * s, py = y + (j + 0.5) / n * s, u = Math.round(px / SMALL), v = Math.round(py / SMALL);
      if (u < 0 || v < 0 || u >= small.w || v >= small.h || mask.skin(px, py) < 0.7) continue;
      const l = small.g[v * small.w + u] / 255; lum[j * n + i] = l; wt[j * n + i] = 1; sum += l; cnt++;
    }
    const all = []; for (let i = 0; i < small.g.length; i += 13) all.push(small.g[i]);
    all.sort((a, b) => a - b);
    const mean = cnt ? sum / cnt : 0.5, bright = clamp(all[Math.floor(all.length * 0.97)] / 225, 0.7, 1.05), old = this.light;
    boxBlur(lum, n, 5); boxBlur(wt, n, 5);
    const rel = lum.map((v, i) => { const r = clamp((v + mean * 0.08) / (wt[i] + 0.08) / mean, 0.62, 1.22); return old ? lerp(old.rel[i], r, 0.2) : r; });
    this.light = { n, rel, gain: old ? lerp(old.gain, bright, 0.2) : bright, off: { x: (x - this.anchor.x) / ppc, y: (y - this.anchor.y) / ppc } };
    this.skinLight = cnt > 20 ? mean : all[all.length >> 1] / 255;
  }

  // Puts the remembered shape back at the followed point, in the form the drawing code expects.
  compose(dt) {
    const { W, H, anchor, shape: s, face, light, torso, maskNow } = this;
    if (!anchor || !s || !face || !light || !torso) return null;
    // New readings arrive a few times a second. Glide to them, so the necklace never jumps.
    const want = { ppc: this.ppc, x: s.x, y: s.y, half: s.half, ly: s.ly, ry: s.ry, turn: torso.turn, lean: torso.lean }, q = this.now ??= { ...want, line: Float32Array.from(s.line) }, a = 1 - Math.exp(-dt / 90);
    for (const k in want) q[k] = lerp(q[k], want[k], a);
    for (let i = 0; i < POINTS; i++) q.line[i] = lerp(q.line[i], s.line[i], a);
    const { ppc } = q, cx = anchor.x + q.x * ppc, base = anchor.y + q.y * ppc, half = q.half * ppc, y = this.lineY?.length === W ? this.lineY : this.lineY = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const i = ((x - cx) / ppc / REACH_CM + 1) / 2 * (POINTS - 1), f = clamp(Math.floor(i), 0, POINTS - 2);
      y[x] = base + ppc * lerp(q.line[f], q.line[f + 1], clamp(i - f, 0, 1));
    }
    const l = { x: cx - half, y: base + q.ly * ppc }, r = { x: cx + half, y: base + q.ry * ppc };
    this.maskOut = Object.assign(this.maskOut ?? {}, { m: maskNow.m }, this.maskBox());
    return {
      W, H, pxPerCm: ppc, chin: face.chin, jaw: face.jaw, oval: face.oval, mask: this.maskOut, hands: this.hands, torso: { turn: q.turn, lean: q.lean, seen: torso.seen },
      neck: { l, r, cx, cy: (l.y + r.y) / 2, half }, shoulders: { y, base },
      light: { n: light.n, rel: light.rel, gain: light.gain, x: anchor.x + light.off.x * ppc, y: anchor.y + light.off.y * ppc, s: ppc * 32 },
    };
  }

  // One short instruction at a time, and only after it has been true for a moment, so the text does not flicker.
  advise(now) {
    const { H, W, ppc, face, body, hint } = this;
    let text = '', ok = false;
    if (!face) text = this.lost > 400 ? 'Step in front of the camera' : hint.text;
    else if (!body) text = 'Finding your neck…';
    else {
      const tall = H / ppc, x = (body.neck.cx / W - 0.5), room = (H - body.shoulders.base) / ppc;
      if (this.skinLight < 0.16) text = 'Find a brighter place';
      else if (tall < 42) text = 'Move back a little';
      else if (tall > 105) text = 'Come closer';
      else if (room < 9) text = 'Lower the camera or move back';
      else if (!this.poseSeen) text = 'Show both shoulders';
      else if (Math.abs(x) > 0.17) text = x < 0 ? 'Move to your right' : 'Move to your left';
      else if (Math.abs(this.torso.turn) > 0.6) text = 'Face the camera';
      else { text = 'Looks good'; ok = true; }
    }
    if (text !== hint.next) { hint.next = text; hint.since = now; }
    if (hint.text !== text && (now - hint.since > (ok ? 250 : 600) || !hint.text)) { hint.text = text; hint.ok = ok; }
    return { text: hint.text, ok: hint.ok };
  }
}
