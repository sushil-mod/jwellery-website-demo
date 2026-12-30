// Necklace try-on engine. Everything here runs in the browser; the photo is never uploaded.
//   analyse(photo)            -> finds the face, neck, shoulders and hair, and the photo's real-world scale
//   render(canvas, body, n)   -> draws necklace n on the neck at its real size
//   arrange(list), renderLayers(canvas, body, list)   -> the same for several necklaces worn together
// The live camera mode (live.js, gl.js) uses the same body reading and the same necklace maths from this file.
import { FilesetResolver, FaceLandmarker, PoseLandmarker, ImageSegmenter } from './vendor/vision_bundle.mjs';

const MAX_SIDE = 1400;          // working size of the photo, in pixels
export const IRIS_CM = 1.17;           // a human iris is about 11.7 mm wide, which gives us a ruler
export const EYES_CM = 8.9;            // outer eye corner to outer eye corner, adult average
export const NOSE_CHIN_CM = 11.2;      // top of nose to chin, adult average
const NECK_CM = 11.4;           // front-view neck width used when hair or a collar hides the neck
const REST_CM = 0.5;            // gap between the side of the neck and the inner edge of the necklace
const FOLD_CM = 4.6;            // how rounded the top of the shoulder is, front to back
const PIT_CM = 6;               // how far the pit of the neck is in front of the middle of the neck
const CHEST_CM = 5;             // how much further forward the chest gets below that
const NECK_ROUND_CM = 6.5;      // how rounded the body is, side to side: tight around the neck...
const CHEST_ROUND_CM = 15;      // ...and flatter across the chest
const CHOKER_OFF_CM = 0.3;      // a choker stands this far off the skin
const CHOKER_FRONT_CM = 0.6;    // in front, the middle of its band is this far below the point where neck and shoulder meet
const CHOKER_TILT = 18 * Math.PI / 180;   // a choker sits lower in front than at the sides
const SHOULDERS_CM = 26;        // distance between the two shoulder joints, adult average
const MAX_TURN = 75 * Math.PI / 180;   // beyond this the chest is out of sight
const FOLD_START = 17 * Math.PI / 180; // the camera looks slightly down on the shoulder, so the very top is not edge-on
const FOLD_END = 80 * Math.PI / 180;   // angle where the rounded shoulder becomes the flatter chest

// Each MediaPipe tool downloads the same big engine file for itself, so fetch it once here and give them all that copy.
let vision;
export function loadVision() {
  vision ??= (async () => {
    const files = await FilesetResolver.forVisionTasks(new URL('./vendor/wasm', import.meta.url).href);
    const reply = await fetch(files.wasmBinaryPath);
    if (!reply.ok) throw new Error(`Could not download ${files.wasmBinaryPath}`);
    return { ...files, wasmBinaryPath: URL.createObjectURL(new Blob([await reply.blob()], { type: 'application/wasm' })) };
  })();
  vision.catch(() => { vision = undefined; });
  return vision;
}

let tools;
export function load() {
  tools ??= (async () => {
    const files = await loadVision();
    const base = (f) => ({ modelAssetPath: new URL(`./models/${f}`, import.meta.url).href, delegate: 'CPU' });
    const [face, pose, seg] = await Promise.all([
      FaceLandmarker.createFromOptions(files, { baseOptions: base('face_landmarker.task'), runningMode: 'IMAGE', numFaces: 1 }),
      PoseLandmarker.createFromOptions(files, { baseOptions: base('pose_landmarker_lite.task'), runningMode: 'IMAGE', numPoses: 1 }),
      ImageSegmenter.createFromOptions(files, { baseOptions: base('selfie_multiclass_256x256.tflite'), runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true }),
    ]);
    return { face, pose, seg };
  })();
  tools.catch(() => { tools = undefined; });
  return tools;
}

export const makeCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
export const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

export class PhotoError extends Error {}

export async function analyse(source) {
  const { face, pose, seg } = await load();
  const sw = source.naturalWidth || source.videoWidth || source.width;
  const sh = source.naturalHeight || source.videoHeight || source.height;
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const photo = makeCanvas(sw * k, sh * k);
  const pctx = photo.getContext('2d', { willReadFrequently: true });
  pctx.imageSmoothingQuality = 'high';
  pctx.drawImage(source, 0, 0, photo.width, photo.height);
  const W = photo.width, H = photo.height;

  const f = face.detect(photo).faceLandmarks[0];
  if (!f) throw new PhotoError('We could not find a face. Use a front-facing photo that shows your face, neck and shoulders.');
  const P = (i) => ({ x: f[i].x * W, y: f[i].y * H, z: f[i].z * W });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  // Real-world scale: three independent rulers on the face, take the middle one.
  const iris = Math.max(dist(P(469), P(471)), dist(P(474), P(476)));
  const rulers = [iris / IRIS_CM, dist(P(33), P(263)) / EYES_CM, dist(P(168), P(152)) / NOSE_CHIN_CM];
  const pxPerCm = median(rulers);

  const chin = P(152);
  if (H - chin.y < pxPerCm * 7) throw new PhotoError('Your neck is cut off in this photo. Move back a little so your shoulders are visible.');

  const jaw = { x: (P(172).x + P(397).x) / 2, y: (P(172).y + P(397).y) / 2 };
  const { pl, world } = readBody(pose, photo);
  let sL, sR;                                          // image-left and image-right shoulder
  const seen = !!pl && [11, 12].every((i) => pl[i].visibility > 0.4 && pl[i].y * H > chin.y - pxPerCm * 2);   // shoulders above the chin are a misread
  if (seen) {
    [sL, sR] = [pl[11], pl[12]].map((p) => ({ x: p.x * W, y: p.y * H })).sort((a, b) => a.x - b.x);
  }
  if (!sL) {
    sL = { x: jaw.x - pxPerCm * 17, y: chin.y + pxPerCm * 8 };
    sR = { x: jaw.x + pxPerCm * 17, y: chin.y + pxPerCm * 8 };
  }
  const mid = { x: (sL.x + sR.x) / 2, y: (sL.y + sR.y) / 2 };

  const torso = findTorso(pl, world, seen, W, H, pxPerCm);
  const mask = segment(seg, photo, chin, pxPerCm);
  const neck = findNeck(mask, { jaw, chin, mid, pxPerCm });
  const light = lighting(pctx, mask, neck, pxPerCm, W, H);
  const shoulders = findShoulders(mask, neck, sL, sR, chin, pxPerCm, W);
  readNeckline(pctx, mask, { W, H, pxPerCm, neck, shoulders, torso });
  const allow = allowMask(mask, f, W, H, pxPerCm, neck, shoulders, torso.turn), proud = allowMask(mask, f, W, H, pxPerCm, neck, shoulders, torso.turn, true);

  return { photo, W, H, mask, points: f.map((_, i) => P(i)), oval: FACE_OVAL.map(P), pxPerCm, rulers, chin, jaw, sL, sR, mid, neck, shoulders, torso, light, allow, proud, note: torso.seen ? Math.abs(torso.turn) > Math.PI / 3 ? 'side' : null : 'unsure' };
}

const mirrored = (img) => {
  const c = makeCanvas(img.width, img.height), g = c.getContext('2d');
  g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(img, 0, 0);
  return c;
};

// Body points for a photo. The turn reading is noisy, so read the photo and its mirror image and average the two.
function readBody(pose, photo) {
  const read = (img) => { const a = pose.detect(img); return a.landmarks[0] ? { pl: a.landmarks[0], world: a.worldLandmarks[0] } : null; };
  const flip = mirrored(photo), swap = { 11: 12, 12: 11, 23: 24, 24: 23 };   // left and right swap in a mirror
  const back = (b) => b && {
    pl: b.pl.map((_, i) => { const p = b.pl[swap[i] ?? i]; return { ...p, x: 1 - p.x }; }),
    world: b.world.map((_, i) => { const p = b.world[swap[i] ?? i]; return { ...p, x: -p.x }; }),
  };
  let a = read(photo), b = back(read(flip));
  if (!a && !b) {                                      // tightly cropped photos work better with some room around them
    const pad = 0.3, k = 1 + 2 * pad;
    const roomy = (img) => {
      const c = makeCanvas(img.width * k, img.height * k), g = c.getContext('2d');
      g.fillStyle = '#808080'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, img.width * pad, img.height * pad);
      const v = read(c);
      return v && { pl: v.pl.map((p) => ({ ...p, x: p.x * k - pad, y: p.y * k - pad })), world: v.world };
    };
    a = roomy(photo); b = back(roomy(flip));
  }
  if (!a || !b) return a || b || {};
  // Two readings far apart mean one of them found something else, such as another person.
  if ([11, 12].some((i) => Math.abs(a.pl[i].x - b.pl[i].x) > 0.12)) return a;
  const mix = (p, q) => p.map((v, i) => ({ x: (v.x + q[i].x) / 2, y: (v.y + q[i].y) / 2, z: (v.z + q[i].z) / 2, visibility: Math.min(v.visibility, q[i].visibility) }));
  return { pl: mix(a.pl, b.pl), world: mix(a.world, b.world) };
}

// How the upper body is turned and leaning, from the shoulders and (when visible) the hips.
//   turn  radians, positive when the chest faces the right side of the picture
//   lean  sideways drift of the spine per unit of height
export function findTorso(pl, world, seen, W, H, ppc) {
  if (!seen || !world) return { turn: 0, lean: 0, seen: false };
  const yaw = (a, b) => Math.atan2(world[a].z - world[b].z, world[a].x - world[b].x);
  const hips = pl[23].visibility > 0.5 && pl[24].visibility > 0.5;
  let facing = yaw(11, 12);
  if (hips && Math.abs(yaw(23, 24) - facing) < 1) facing = 0.7 * facing + 0.3 * yaw(23, 24);
  // On a clearly turned body the shoulders also look closer together, which gives a second reading.
  const size = Math.abs(facing), near = Math.acos(clamp(Math.abs(pl[11].x - pl[12].x) * W / ppc / SHOULDERS_CM, 0, 1));
  if (size < Math.PI / 2) facing = Math.sign(facing) * lerp(size, near, 0.5 * smooth((size - 0.35) / 0.35));
  const turn = clamp(facing, -MAX_TURN, MAX_TURN);
  if (!hips) return { turn, lean: 0, seen };
  const sx = (pl[11].x + pl[12].x) / 2 * W, sy = (pl[11].y + pl[12].y) / 2 * H, hx = (pl[23].x + pl[24].x) / 2 * W, hy = (pl[23].y + pl[24].y) / 2 * H;
  return { turn, lean: clamp((hx - sx) / Math.max(1, hy - sy), -0.35, 0.35), seen };
}

// The shape of the upper body, at a given distance below the shoulder line.
const DOWN = FOLD_CM * (Math.cos(FOLD_START) - Math.cos(FOLD_END));     // height of the rounded part, in cm
const facingFront = (d, ppc) => smooth(d / (DOWN * ppc));               // 0 on top of the shoulder, 1 on the chest
const roundness = (d, ppc) => ppc * lerp(NECK_ROUND_CM, CHEST_ROUND_CM, smooth((d / ppc - 2) / 9));
function forward(d, ppc) {
  const c0 = Math.cos(FOLD_START), s0 = Math.sin(FOLD_START), c = Math.max(Math.cos(FOLD_END), c0 - Math.max(0, d) / (FOLD_CM * ppc));
  return ppc * (PIT_CM * (Math.sqrt(1 - c * c) - s0) / (Math.sin(FOLD_END) - s0) + CHEST_CM * (1 - Math.exp(-Math.max(0, d / ppc - DOWN) / 5)));
}
// From a sideways distance in the picture to a distance along the body, both from the centre line.
// Gives null where the body curves out of sight.
function unturn(flat, turn, d, ppc) {
  const k = facingFront(d, ppc), c = lerp(1, Math.cos(turn), k), b = c * c - 2 * k * Math.sin(turn) * flat / roundness(d, ppc);
  return b < 0 ? null : 2 * flat / (c + Math.sqrt(b));
}

// Where the middle of the body is at a given distance below the shoulder line, as an offset from the neck.
// The breastbone sits in front of the neck, so on a turned body it moves towards the side the chest faces.
export function centreLine(body, d, turn = body.torso.turn) {
  const { pxPerCm: ppc, torso } = body, { nudge } = torso;
  return forward(d, ppc) * Math.sin(turn) + 0.4 * torso.lean * Math.max(0, d)    // 0.4: a pendant mostly hangs straight down
    + (nudge ? nudge.by * smooth(d / nudge.depth) : 0);
}

// Second opinion on the body's centre: most necklines are cut evenly around it. Looks for the turn that makes the
// two sides of the neckline mirror each other. One-shoulder tops, saris, scarves and slipped straps have no such
// turn, or have different cloth on each side, and are left out.
function readNeckline(ctx, mask, body) {
  const { W, H, pxPerCm: ppc, neck, shoulders, torso } = body, step = ppc * 0.25, rows = [];
  if (!torso.seen) return;
  const cloth = (x, y) => {                            // average colour of a small patch just outside the neckline
    const s = Math.max(2, Math.round(ppc * 0.8)), u = clamp(Math.round(x - s / 2), 0, W - s), v = clamp(Math.round(y - s / 2), 0, H - s);
    const d = ctx.getImageData(u, v, s, s).data, c = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) c[j] += d[i + j] / (s * s);
    return c;
  };
  const same = (a, b) => {
    const la = a[0] + a[1] + a[2] + 90, lb = b[0] + b[1] + b[2] + 90;
    return Math.max(la / lb, lb / la) < 2.2 && Math.hypot(...a.map((v, i) => (v + 30) / la - (b[i] + 30) / lb)) < 0.1;
  };
  let bare = 0;
  for (let d = ppc * 1.5; d < ppc * 16 && shoulders.base + d < H; d += step) {
    const y = shoulders.base + d, from = neck.cx + centreLine(body, d) * 0.6;
    let x = null;
    for (let k = 0; k <= ppc * 5 && x == null; k += 2) for (const q of [from - k, from + k]) if (mask.skin(q, y) > 0.6) { x = q; break; }
    if (x == null) continue;
    const side = (dir) => {
      for (let k = 0, out = 0; k < ppc * 20; k++) {
        const q = x + dir * k;
        out = mask.skin(q, y) > 0.5 ? 0 : out + 1;
        if (out > ppc * 0.3) return { x: q - dir * out - neck.cx, kind: mask.clothes(q, y) > 0.5 ? 'cloth' : mask.hair(q, y) > 0.4 ? 'hair' : 'end', c: cloth(q + dir * ppc * 0.6, y) };
      }
      return { x: x + dir * ppc * 20 - neck.cx, kind: 'end' };
    };
    const a = side(-1), b = side(1);
    if (a.kind === 'cloth' && b.kind === 'cloth') { if (b.x - a.x > ppc * 2) rows.push({ d, a: a.x, b: b.x, ca: a.c, cb: b.c }); }
    else if (a.kind !== 'hair' && b.kind !== 'hair' && a.kind !== b.kind && d > ppc * 3.5) bare++;   // one shoulder covered, the other bare
  }
  if (rows.length < 6 || bare > rows.length) return;
  const deep = (rows[rows.length - 1].d - rows[0].d) / ppc;
  rows.forEach((v, i) => {                             // compare the cloth over a few rows, so that prints and embroidery do not matter
    const near = rows.slice(Math.max(0, i - 4), i + 5), mean = (k) => [0, 1, 2].map((j) => near.reduce((t, w) => t + w[k][j], 0) / near.length);
    v.same = same(mean('ca'), mean('cb'));
  });
  const bottom = rows.slice(-Math.max(6, rows.length >> 1)), low = bottom.filter((v) => v.same);   // the bottom of a neckline shows its centre best
  if (low.length < 4 || low.length < bottom.length * 0.55) return;
  const uneven = (turn) => low.map((v) => {            // how far the middle of each row is from the centre, along the body
    const c = centreLine(body, v.d, turn), a = unturn(v.a - c, turn, v.d, ppc), b = unturn(v.b - c, turn, v.d, ppc);
    return a == null || b == null ? 9 : (a + b) / 2 / ppc;
  });
  let best = null;
  for (let i = -15; i <= 15; i++) {
    const turn = clamp(torso.turn + i * 2 * Math.PI / 180, -MAX_TURN, MAX_TURN), off = uneven(turn), miss = median(off.map(Math.abs));
    const cost = miss + 0.5 * (i / 10) ** 2;
    if (!best || cost < best.cost) best = { cost, miss, turn, off };
  }
  const spread = median(best.off.map((v) => Math.abs(v - median(best.off))));
  if (best.miss > 2.2 || spread > 0.8) return;         // no turn makes it even: a lopsided neckline
  // Shallow necklines say little, and on a far-turned body one side of the neckline is out of sight.
  const trust = smooth((deep + 1) / 3.5) * (1 - smooth((Math.abs(torso.turn) - 0.87) / 0.26));
  if (trust < 0.05) return;
  torso.turn = lerp(torso.turn, best.turn, trust);
  torso.nudge = { by: clamp(median(best.off), -2, 2) * trust * Math.cos(best.turn) * ppc, depth: median(low.map((v) => v.d)) };
}

// Hair, skin and clothes masks for the head-and-chest area only, so the small model gets a close view.
function segment(seg, photo, chin, ppc) {
  const size = Math.min(ppc * 62, Math.max(photo.width, photo.height));
  const x0 = clamp(chin.x - size / 2, 0, Math.max(0, photo.width - size));
  const y0 = clamp(chin.y - size * 0.46, 0, Math.max(0, photo.height - size));
  const w = Math.min(size, photo.width), h = Math.min(size, photo.height);
  const crop = makeCanvas(512, 512 * h / w);
  crop.getContext('2d').drawImage(photo, x0, y0, w, h, 0, 0, crop.width, crop.height);
  const read = (img) => {
    const res = seg.segment(img), out = res.confidenceMasks.map((c) => ({ w: c.width, h: c.height, d: Float32Array.from(c.getAsFloat32Array()) }));
    res.close();
    return out;
  };
  const m = read(crop), other = read(mirrored(crop));  // average with the mirror image here too: steadier edges
  m.forEach((a, c) => { const b = other[c].d; for (let v = 0; v < a.h; v++) for (let u = 0; u < a.w; u++) { const i = v * a.w + u; a.d[i] = (a.d[i] + b[v * a.w + a.w - 1 - u]) / 2; } });
  return readable(m, x0, y0, w, h);
}

// Turns the six raw masks (background, hair, body skin, face skin, clothes, other) into easy questions about a point in the picture.
export function readable(m, x0, y0, w, h) {
  const at = (c, x, y) => {
    const o = m[c], u = Math.round((x - x0) / w * (o.w - 1)), v = Math.round((y - y0) / h * (o.h - 1));
    return u < 0 || v < 0 || u >= o.w || v >= o.h ? 0 : o.d[v * o.w + u];
  };
  return { x0, y0, w, h, m, bg: (x, y) => at(0, x, y), hair: (x, y) => at(1, x, y), body: (x, y) => at(2, x, y) + at(4, x, y) + at(5, x, y), face: (x, y) => at(3, x, y), skin: (x, y) => at(2, x, y) + at(3, x, y), clothes: (x, y) => at(4, x, y) + at(5, x, y) };
}

// Finds the two points where a necklace meets the sides of the neck.
export function findNeck(mask, { jaw, chin, mid, pxPerCm: ppc }) {
  const drop = Math.max(mid.y - chin.y, ppc * 4);
  const axis = (y) => lerp(jaw.x, mid.x, clamp((y - jaw.y) / Math.max(1, mid.y - jaw.y), 0, 1));
  const edge = (y, dir) => {                           // walk outwards from the neck centre until skin ends
    let x = axis(y), miss = 0; const lim = ppc * 11;
    for (let d = 0; d < lim; d++) { miss = mask.skin(x + dir * d, y) > 0.5 ? 0 : miss + 1; if (miss > ppc * 0.35) return { d: d - miss, by: mask.hair(x + dir * d, y) > 0.4 ? 'hair' : 'edge' }; }
    return { d: lim, by: 'none' };
  };
  // Narrowest clean slice between the chin and the shoulders is the neck itself.
  const slices = [];
  for (let y = chin.y + ppc * 0.6; y < chin.y + drop * 0.75; y += Math.max(2, ppc * 0.25)) {
    const l = edge(y, -1), r = edge(y, 1), cm = (l.d + r.d) / ppc;
    if (l.by === 'edge' && r.by === 'edge' && cm > 8.5 && cm < 14.5) slices.push({ y, l: axis(y) - l.d, r: axis(y) + r.d, cm });
  }
  slices.sort((a, b) => a.cm - b.cm);
  const s = slices[0];
  const half = (s ? clamp(s.cm, 9.5, 13) : NECK_CM) * ppc / 2;
  // A tilted head pulls the top of the neck sideways; the base stays midway between the shoulders.
  const cx = s ? lerp((s.l + s.r) / 2, mid.x, 0.35) : lerp(jaw.x, mid.x, 0.8);
  // Going down, the outline suddenly widens where the neck turns into the shoulder.
  const widen = (dir) => {
    for (let y = chin.y - ppc * 1.5; y < chin.y + drop; y += 2) {
      const x = cx + dir * half * 1.32;
      if (mask.skin(x, y) + mask.clothes(x, y) > 0.55 && mask.hair(x, y) < 0.3) return y;
    }
    return null;
  };
  const fallback = chin.y + drop * 0.3;
  const lo = chin.y - ppc * 0.2, hi = chin.y + Math.min(drop * 0.62, ppc * 5.5);
  let yl = widen(-1), yr = widen(1);
  yl = clamp(yl ?? yr ?? fallback, lo, hi) + ppc * 0.5;
  yr = clamp(yr ?? yl, lo, hi + ppc * 0.5) + (yr == null ? 0 : ppc * 0.5);
  const maxTilt = Math.tan(10 * Math.PI / 180) * half * 2, my = (yl + yr) / 2, t = clamp(yr - yl, -maxTilt, maxTilt);
  return { l: { x: cx - half, y: my - t / 2 }, r: { x: cx + half, y: my + t / 2 }, cx, cy: my, half, angle: Math.atan2(t, half * 2), measured: !!s };
}

// Finds the top outline of both shoulders: the line where a necklace folds over and goes out of sight.
// Where hair hides the outline, a typical shoulder curve through the neck and shoulder points fills in.
export function findShoulders(mask, neck, sL, sR, chin, ppc, W) {
  const sides = {};
  for (const [key, dir, n, sh] of [['l', -1, neck.l, sL], ['r', 1, neck.r, sR]]) {
    const step = ppc * 0.2, count = 60, span = Math.max(dir * (sh.x - n.x), ppc * 7);
    const y0 = n.y - ppc * 0.4, y1 = Math.max(sh.y - ppc * 2.5, y0 + ppc * 1.2);
    const pts = [];
    for (let i = 0; i < count; i++) {
      const u = i * step, x = n.x + dir * u, t = Math.min(1, u / span);
      const guess = lerp(y0, y1, 1 - (1 - t) ** 1.5);
      let y = null, w = 0;
      const on = (v) => mask.body(x, v) > 0.5;
      if (u > ppc * 0.6) {                             // start inside the body and climb until it ends
        let q = guess + ppc * 2.5; const low = q + ppc * 4, high = chin.y - ppc * 6;
        while (q < low && !on(q)) q++;
        for (let top = q; q < low && q > high; q--) {
          if (on(q)) top = q;
          else if (top - q > ppc * 0.7) { y = top; w = mask.face(x, q) > 0.3 ? 0 : mask.bg(x, q) > 0.5 ? 1 : 0.3; break; }   // 0.3: hair above, less certain
        }
      }
      pts.push({ u: u / ppc, guess: guess / ppc, y: y == null ? null : y / ppc, w });
    }
    // Raised or leaning shoulders sit far from the typical curve, so move the curve to what the photo shows.
    const clear = pts.filter((p) => p.w === 1 && p.u < 7).map((p) => p.y - p.guess);
    if (clear.length >= 6) { const by = median(clear); for (const p of pts) p.guess += by; }
    // Smooth curve through the outline, ignoring points that do not fit (hair, straps, scarves).
    let k = [0, 0, 0];
    for (let pass = 0; pass < 5; pass++) {
      const rows = [];
      for (const p of pts) {
        if (p.u > 9) break;
        rows.push([p.u, p.guess, 0.05]);
        if (!p.w) continue;
        const off = pass ? Math.abs(p.y - (k[0] + k[1] * p.u + k[2] * p.u * p.u)) : Math.abs(p.y - p.guess) * 0.3;
        rows.push([p.u, p.y, p.w / (1 + (off / 0.35) ** 2)]);
      }
      k = quadratic(rows);
    }
    const curve = pts.map((p) => k[0] + k[1] * p.u + k[2] * p.u * p.u);
    const line = pts.map((p, i) => {                   // follow the real outline closely where it is visible
      let a = 0, b = 0.6;
      for (let j = Math.max(0, i - 10); j <= Math.min(count - 1, i + 10); j++) {
        const off = pts[j].y - curve[j]; if (!pts[j].w || Math.abs(off) > 1.1) continue;
        const g = pts[j].w * Math.exp(-(((j - i) / 5) ** 2)); a += g * off; b += g;
      }
      return (curve[i] + a / b) * ppc;
    });
    for (let i = 1; i < count; i++) line[i] = Math.max(line[i], line[i - 1]);
    // Next to the neck the outline climbs steeply, but a necklace stays level there.
    for (let i = 7; i >= 0; i--) line[i] = Math.max(line[i], line[i + 1] - step * 0.35);
    sides[key] = { line, step, seen: pts.filter((p) => p.w && p.u < 6).length / pts.filter((p) => p.u < 6).length };
  }
  const y = new Float32Array(W), { l, r } = sides;
  for (let x = 0; x < W; x++) {
    const at = (s, u) => { const i = clamp(u / s.step, 0, s.line.length - 1.001), f = i | 0; return lerp(s.line[f], s.line[f + 1], i - f); };
    y[x] = x < neck.l.x ? at(l, neck.l.x - x) : x > neck.r.x ? at(r, x - neck.r.x) : lerp(l.line[0], r.line[0], (x - neck.l.x) / (neck.r.x - neck.l.x));
  }
  return { y, base: (l.line[0] + r.line[0]) / 2, seen: [l.seen, r.seen] };
}

function quadratic(rows) {                             // weighted least squares: y = a + b*u + c*u*u
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const [u, y, w] of rows) { const f = [1, u, u * u]; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) m[i][j] += w * f[i] * f[j]; m[i][3] += w * f[i] * y; } }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) { const q = m[j][i] / m[i][i]; for (let c = i; c < 4; c++) m[j][c] -= q * m[i][c]; }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

// Small blurred map of how light falls on the skin, so the necklace is brighter and darker in the same places.
function lighting(ctx, mask, neck, ppc, W, H) {
  const n = 48, box = { x: neck.cx - ppc * 16, y: neck.cy - ppc * 4, s: ppc * 32 };
  const lum = new Float32Array(n * n), wt = new Float32Array(n * n);
  const img = ctx.getImageData(0, 0, W, H).data;
  let sum = 0, cnt = 0;
  const all = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = Math.round(box.x + (i + 0.5) / n * box.s), y = Math.round(box.y + (j + 0.5) / n * box.s);
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const o = (y * W + x) * 4, l = (0.299 * img[o] + 0.587 * img[o + 1] + 0.114 * img[o + 2]) / 255;
    if (mask.skin(x, y) > 0.7) { lum[j * n + i] = l; wt[j * n + i] = 1; sum += l; cnt++; }
  }
  for (let o = 0; o < img.length; o += 4 * 97) all.push(Math.max(img[o], img[o + 1], img[o + 2]));
  all.sort((a, b) => a - b);
  const mean = cnt ? sum / cnt : 0.5;
  const gain = clamp(all[Math.floor(all.length * 0.97)] / 240, 0.7, 1.05);
  boxBlur(lum, n, 5); boxBlur(wt, n, 5);
  const rel = lum.map((v, i) => clamp((v + mean * 0.08) / (wt[i] + 0.08) / mean, 0.62, 1.22));
  return { ...box, n, rel, gain, mean };
}

export function boxBlur(a, n, r) {
  const t = new Float32Array(a.length);
  for (let pass = 0; pass < 2; pass++) for (const [src, dst, sx, sy] of [[a, t, 1, n], [t, a, n, 1]]) {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let s = 0;
      for (let q = -r; q <= r; q++) s += src[j * sy + clamp(i + q, 0, n - 1) * sx];
      dst[j * sy + i * sx] = s / (2 * r + 1);
    }
  }
}

// White where a necklace may show: on skin and clothes, never over hair, face or background.
// proud: for a choker, which stands off the neck all the way round and so may cover a little background too.
function allowMask(mask, f, W, H, ppc, neck, shoulders, turn, proud = false) {
  const { w, h } = mask.m[0], c = makeCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h);
  const [bg, hair] = mask.m;
  for (let i = 0; i < w * h; i++) { im.data[i * 4 + 3] = proud ? 255 : 255 * clamp((1 - bg.d[i] - hair.d[i] - 0.3) / 0.4, 0, 1); }
  g.putImageData(im, 0, 0);
  const out = makeCanvas(W, H), o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(c, mask.x0, mask.y0, mask.w, mask.h);
  // A necklace has thickness, so it may stand slightly proud of the shoulder outline.
  // Only above a body, and not on the far side of a turned one, where it goes out of sight behind the neck.
  const wide = (dir) => ppc * (turn * dir > 0.6 ? -1.5 : 9);
  const a = Math.max(0, Math.round(neck.l.x - wide(-1))), b = Math.min(W - 1, Math.round(neck.r.x + wide(1)));
  for (let x = a; x <= b; x++) if (mask.body(x, shoulders.y[x] + ppc) + mask.hair(x, shoulders.y[x] + ppc) > 0.5) o.fillRect(x, shoulders.y[x] - ppc * 0.4, 1, ppc * 1.2);
  for (let i = 0; i < w * h; i++) im.data[i * 4 + 3] = 255 * clamp((hair.d[i] - 0.3) / 0.4, 0, 1);
  g.putImageData(im, 0, 0);
  o.globalCompositeOperation = 'destination-out';
  o.drawImage(c, mask.x0, mask.y0, mask.w, mask.h);
  o.beginPath();
  FACE_OVAL.forEach((i, n) => o[n ? 'lineTo' : 'moveTo'](f[i].x * W, f[i].y * H));
  o.closePath(); o.fill();
  o.lineWidth = ppc * 0.3; o.lineJoin = 'round'; o.stroke();
  return out;
}
export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

// adj: { x, y } offset in cm, scale (1 = real size), angle in degrees
export function render(canvas, body, n, adj = {}) { renderLayers(canvas, body, n ? [{ n, adj }] : []); }

// Several necklaces at once: list = [{ n, adj }], the shortest first. The longest is drawn first, so shorter ones lie on top of it.
export function renderLayers(canvas, body, list) {
  const { W, H } = body;
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d');
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(body.photo, 0, 0);
  for (const { n, adj } of [...list].reverse()) {
    const { layer, shadows } = piece(body, n, adj);
    ctx.globalCompositeOperation = 'multiply';
    for (const s of shadows) { ctx.globalAlpha = s.a; ctx.drawImage(s.c, 0, 0); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(layer, 0, 0);
  }
}

// One necklace bent, lit and masked, with its shadows. Kept until its fit changes, so only the piece being moved is worked out again.
export function piece(body, n, adj = {}) {
  const { W, H, pxPerCm: ppc, light } = body, key = [adj.x ?? 0, adj.y ?? 0, adj.scale ?? 1, adj.angle ?? 0].join();
  body.pieces ??= new Map();
  const old = body.pieces.get(n.id);
  if (old?.key === key) return old;
  const layer = (n.wrap ? ring : fold)(n, body, adj), l = layer.getContext('2d');
  relight(l, light, W, H, ppc);
  l.globalCompositeOperation = 'destination-in';
  l.drawImage(n.wrap ? body.proud : body.allow, 0, 0);
  // Two shadows: a tight one where metal touches skin, and a wide soft one.
  const shadows = [[0.16, 0.05, 0.14, 0.55], [0.7, 0.1, 0.45, 0.32]].map(([blur, dx, dy, a]) => {
    const c = makeCanvas(W, H), q = c.getContext('2d');
    q.imageSmoothingQuality = 'high';
    q.drawImage(softShadow(layer, blur * ppc), dx * ppc, dy * ppc, W, H);
    q.globalCompositeOperation = 'destination-in'; q.drawImage(body.allow, 0, 0);
    return { c, a };
  });
  const now = { key, layer, shadows };
  body.pieces.set(n.id, now);
  return now;
}

// ---------- layering ----------
const COLUMNS_CM = [0, 2.5, 4.5];       // where to compare two necklaces, sideways from the middle
const LAYER_GAP_CM = [-0.5, 1.4, 1.9];  // space to leave between them there. In the middle a pendant may overlap the next piece a little
const MAX_DROP_CM = 10;

// Where a necklace starts and ends below the neck, in cm, at each of those columns, once it is worn on an average neck.
export function band(n) {
  if (n.band) return n.band;
  if (n.wrap) return n.band = chokerBand(n);
  const k = Math.min(1, 500 / n.image.height), c = shrink(n.image, k), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, ppc = n.pxPerCm * k;
  const cx = n.centerX * k, y0 = n.contactY * k, join = (n.joinY - n.contactY) / n.pxPerCm, hw = (n.innerR - n.innerL) / 2 / n.pxPerCm, fit = NECK_CM / 2 + REST_CM;
  const len = Math.sqrt(Math.max(join * join + hw * hw - fit * fit, (0.72 * join) ** 2));   // same rule as in plan()
  const out = COLUMNS_CM.map(() => ({ from: Infinity, to: -Infinity }));
  for (let y = Math.ceil(y0); y < h; y++) {
    const v = (y - y0) / ppc, t = Math.min(1, v / join), push = (fit - hw) * (1 - t ** 1.5) ** 1.3, down = v < join ? v * len / join : len + v - join;
    out.forEach((b, i) => {
      const m = COLUMNS_CM[i] - push;
      if (m >= 0) for (const side of [-1, 1]) {
        const x = Math.round(cx + side * m * ppc);
        if (x >= 0 && x < w && d[(y * w + x) * 4 + 3] > 120) { b.from = Math.min(b.from, down); b.to = Math.max(b.to, down); }
      }
    });
  }
  return n.band = out.map((b) => b.from < b.to ? b : { from: len, to: len });
}

// The same for a choker, which goes round the neck. Measured along the body, like the others.
function chokerBand(n) {
  const w = n.image.width, h = n.image.height, k = n.pxPerCm, d = shrink(n.image, 1).getContext('2d').getImageData(0, 0, w, h).data, r = NECK_CM / 2 + CHOKER_OFF_CM;
  const along = (v) => v <= 0 ? v : v < DOWN ? FOLD_CM * (Math.acos(Math.cos(FOLD_START) - v / FOLD_CM) - FOLD_START) : FOLD_CM * (FOLD_END - FOLD_START) + (v - DOWN) / Math.sin(FOLD_END);
  return COLUMNS_CM.map((m) => {
    const a = Math.asin(m / r), up = r * Math.sin(CHOKER_TILT) * (1 - Math.cos(a)); let top = h, end = 0;
    for (const side of [-1, 1]) for (let x = Math.round(n.centerX + (side * a * r - 0.5) * k), to = x + k; x < to; x++) for (let y = 0; y < h; y++) if (d[(y * w + x) * 4 + 3] > 120) { top = Math.min(top, y); end = Math.max(end, y); }
    const at = (y) => along(CHOKER_FRONT_CM - up + (y - n.midY) / k);
    return { from: at(top), to: at(end) };
  });
}

// Puts necklaces in order, shortest first, and works out how much lower each one must hang so that they do not cover each other.
// Gives [{ n, y, tight }], y in cm. tight: there was not enough chain to clear the piece above it.
// keep: necklaces whose order the shopper chose, top one first. That order stays, and any others go where they fit best.
// A choker is tied round the neck, so it always comes before necklaces that hang.
export function arrange(list, keep = []) {
  if (list.length < 2) return list.map((n) => ({ n, y: 0, tight: false }));
  const orders = (a) => a.length < 2 ? [a] : a.flatMap((v, i) => orders([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [v, ...r]));
  const chokersFirst = (o) => [...o.filter((n) => n.wrap), ...o.filter((n) => !n.wrap)];
  const chosen = chokersFirst(keep.filter((n) => list.includes(n))), follows = (o) => chosen.every((n, i) => !i || o.indexOf(chosen[i - 1]) < o.indexOf(n)) && o.every((n, i) => !i || !n.wrap || o[i - 1].wrap);
  let best = null;
  for (const order of orders(list).filter(follows)) {
    const out = []; let cost = 0;
    for (const n of order) {
      const b = band(n), chain = Math.min(MAX_DROP_CM, n.spare ?? n.contactY / n.pxPerCm - 1.5), above = out[out.length - 1];
      const [mid, near, wide] = b.map((v, i) => above ? above.y + band(above.n)[i].to - v.from + LAYER_GAP_CM[i] : 0);
      const need = Math.max(0, mid, near, Math.min(wide, Math.max(mid, near) + 1.5));   // out at the sides a long strand may pass under a shorter one
      out.push({ n, y: Math.min(need, chain), tight: need > chain + 0.8 });
      cost += need + 4 * Math.max(0, need - chain) + (above ? 2 * Math.max(0, band(above.n)[0].from - b[0].from) : 0);   // a collar belongs above a long strand
    }
    if (!best || cost < best.cost - 1e-6) best = { cost, out };
  }
  return best.out;
}

// Works out how a flat-laid necklace bends over the shoulders and down the chest.
// The shoulder is treated as a rounded edge: near the top a lot of necklace fits into a little picture height,
// so it narrows and turns away, then the rest of it is hidden behind the neck.
// The chain keeps its length, and moving the necklace down feeds more chain over the shoulders.
export function plan(n, body, src, { x: moveX = 0, y: moveY = 0, scale = 1, angle = 0 } = {}) {
  const { pxPerCm: ppc, neck, shoulders } = body, s = ppc * scale / n.pxPerCm, Q = src.Q * (src.at / (ppc * scale));
  const centre = n.centerX * s, contact = n.contactY * s, join = n.joinY * s;

  const want = contact - moveY * ppc, top = clamp(want, ppc * 0.4, Math.max(ppc * 0.5, join - ppc * 4));
  const slide = top - want;                            // chain has run out: move the whole piece instead
  const row = (y) => Math.round(clamp(y * Q, 0, src.h - 1)), drift = (e) => e[row(top)] - e[row(contact)];
  const hwL = (n.centerX - n.innerL) * s + drift(src.inL) / Q, hwR = (n.innerR - n.centerX) * s + drift(src.inR) / Q;
  const h = join - top, hw = (hwL + hwR) / 2, fit = neck.half + ppc * REST_CM;

  // Length along the body for each pixel below the shoulder line.
  const R = FOLD_CM * ppc, c0 = Math.cos(FOLD_START), endD = R * (c0 - Math.cos(FOLD_END)), endS = R * (FOLD_END - FOLD_START), slope = 1 / Math.sin(FOLD_END);
  const len = Math.sqrt(Math.max(h * h + hw * hw - fit * fit, (0.72 * h) ** 2)), ratio = h / len;
  const drop = len > endS ? endD + (len - endS) / slope : R * (c0 - Math.cos(FOLD_START + len / R));

  const { turn } = body.torso;
  return {
    s, centre, top, slide, hwL, hwR, h, hw, fit, R, c0, endD, endS, slope, ratio, drop, turn,
    cx: neck.cx + moveX * ppc, base: shoulders.base + slide,
    far: Math.sign(turn), sideOn: smooth((Math.abs(turn) - 0.35) / 0.45),
    behind: DOWN * ppc * smooth((Math.abs(turn) - 0.6) / 0.45),   // the far strand starts out hidden behind the neck
    lift: ppc * (n.heavy ? 0.3 : 0.12), total: drop + src.h / Q - join, blend: ppc * 7,
    sin: Math.sin(angle * Math.PI / 180), cos: Math.cos(angle * Math.PI / 180),
  };
}
export const SHAPE = { FOLD_CM, FOLD_START, FOLD_END, PIT_CM, CHEST_CM, NECK_ROUND_CM, CHEST_ROUND_CM, DOWN };

// Draws the bent necklace, one picture point at a time. gl.js holds the same steps for the graphics chip.
function fold(n, body, adj) {
  const { W, H, pxPerCm: ppc, neck, shoulders } = body;
  const src = source(n, ppc * (adj.scale ?? 1)), { Q, w: sw, h: sh, d: px } = src;
  const { centre, top, slide, hwL, hwR, h, hw, fit, R, c0, endD, endS, slope, ratio, drop, turn, cx, base, far, sideOn, behind, lift, total, blend, sin, cos } = plan(n, body, src, adj);
  const layer = makeCanvas(W, H), g = layer.getContext('2d');
  const along = (d) => d <= 0 ? 0 : d < endD ? R * (Math.acos(c0 - d / R) - FOLD_START) : endS + (d - endD) * slope;
  const material = (d) => d < drop ? along(d) * ratio : h + d - drop;
  const reach = Math.max(centre, sw / Q - centre) + Math.abs(fit - hw) + Math.max(Math.abs(centreLine(body, drop)), Math.abs(centreLine(body, total))) + ppc * 4;
  const swing = Math.abs(sin) * reach;
  const x0 = Math.max(0, Math.floor(cx - reach - swing)), x1 = Math.min(W, Math.ceil(cx + reach + swing));
  let y0 = H; for (let x = x0; x < x1; x++) y0 = Math.min(y0, shoulders.y[x] + slide - lift);
  y0 = clamp(Math.floor(y0) - 1, 0, H - 1);
  const y1 = Math.min(H, Math.ceil(base + total + swing + 2));
  if (x1 <= x0 || y1 <= y0) return layer;
  const shift = Float32Array.from({ length: Math.max(1, Math.ceil(total) + 1) }, (_, d) => centreLine(body, d));
  const out = g.createImageData(x1 - x0, y1 - y0), o = out.data, ease = smooth;

  for (let x = x0; x < x1; x++) {
    let edge = shoulders.y[x] + slide - lift;
    // On a turned body the far outline is the throat and chest, not a shoulder to fold over: the necklace just goes out of sight there.
    if (sideOn && (x - neck.cx) * far > 0 && edge > base) edge = lerp(edge, base, sideOn);
    const tilt = Math.min(1.2, Math.abs(shoulders.y[Math.min(W - 1, x + 3)] - shoulders.y[Math.max(0, x - 3)]) / 6);
    const X = x + 0.5 - cx, stretch = Math.sqrt(1 + tilt * tilt) - 1;
    const depth = (y) => {                             // distance below the shoulder line, levelling out on the chest
      const Y = y - base, d = y - lerp(edge, base, ease((y - edge) / blend));
      return sin ? d + (-sin * X + (cos - 1) * Y) * ease(d / (ppc * 6)) : d;
    };
    let from = depth(y0), vFrom = material(from);
    for (let y = y0; y < y1; y++) {
      const to = depth(y + 1), vTo = material(to), d = (from + to) / 2, v0 = vFrom, v1 = vTo;
      from = to; vFrom = vTo;
      if (d < -0.5 || d > total) continue;
      const v = (v0 + v1) / 2, t = clamp(v / h, 0, 1), near = 1 - ease(d / endD);
      // Undo the body's turn: the centre moves to the breastbone, the far side narrows and the near side opens up.
      const flat = X - shift[clamp(Math.round(d), 0, shift.length - 1)];
      let lx = turn ? unturn(flat, turn, d, ppc) : flat;
      if (lx == null) continue;
      const seen = behind && flat * far > 0 ? clamp((d - behind) / (ppc * 0.4), 0, 1) : 1;
      if (!seen) continue;
      const beside = turn ? unturn(flat + 1, turn, d, ppc) : lx + 1, squeeze = beside == null ? 4 : Math.abs(beside - lx), across = clamp(Math.round(squeeze), 1, 4);
      if (sin) { const k = ease(d / (ppc * 6)); lx = lerp(lx, cos * lx + sin * (y - base), k); }
      const side = lx < 0 ? -1 : 1, away = Math.abs(lx), hwS = side < 0 ? hwL : hwR;
      // Slide this side in or out to meet the neck, less and less towards the centre.
      let m = away - (fit - hwS) * (1 - t ** 1.5) ** 1.3;
      if (away > fit) m += (away - fit) * stretch * near;
      if (m < 0) continue;
      const corner = ppc * 0.4 * Math.max(0, 1 - Math.max(0, away - fit) / (ppc * 0.6)) ** 2 * (away > fit - ppc * 0.6 ? 1 : 0);   // soften the inner corner
      const u = (centre + side * m) * Q, a = (top + v0) * Q, b = (top + v1) * Q;
      const taps = clamp(Math.ceil(Math.abs(b - a)), 1, 12), all = taps * across;
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (let i = 0; i < all; i++) {                  // average the rows and columns squeezed into this pixel
        const q = a + (b - a) * (i % taps + 0.5) / taps - 0.5, p = u - 0.5 + (((i / taps | 0) + 0.5) / across - 0.5) * squeeze * Q, iy = Math.floor(q), ix = Math.floor(p);
        if (iy < 0 || ix < 0 || iy >= sh - 1 || ix >= sw - 1) continue;
        const fy = q - iy, fx = p - ix, k = (iy * sw + ix) * 4;
        for (let c = 0; c < 4; c++) {
          const j = k + (c & 1) * 4 + (c >> 1) * sw * 4, w = ((c & 1) ? fx : 1 - fx) * ((c >> 1) ? fy : 1 - fy) * px[j + 3];
          cr += w * px[j]; cg += w * px[j + 1]; cb += w * px[j + 2]; ca += w;
        }
      }
      if (ca < 1) continue;
      const shade = 0.6 + 0.4 * ease((d + ppc * 0.15) / (ppc * 1.9)), e = ((y - y0) * (x1 - x0) + x - x0) * 4;
      o[e] = cr / ca * shade; o[e + 1] = cg / ca * shade; o[e + 2] = cb / ca * shade;
      o[e + 3] = ca / all * seen * clamp(d - corner + 0.5, 0, 1);
    }
  }
  g.putImageData(out, x0, y0);
  return layer;
}

// How a choker goes round the neck: its flat picture is rolled round an upright tube that is tipped a little forward.
export function planWrap(n, body, { x = 0, y = 0, scale = 1, angle = 0 } = {}) {
  const { pxPerCm: ppc, neck, chin, torso } = body, s = ppc * scale / n.pxPerCm, r = neck.half + CHOKER_OFF_CM * ppc;
  const a = Math.atan2(neck.r.y - neck.l.y, neck.r.x - neck.l.x) + angle * Math.PI / 180;
  const front = Math.max(neck.cy + CHOKER_FRONT_CM * ppc, chin.y + 0.3 * ppc + n.midY * s);   // leave room under the chin
  return { s, r, dip: r * Math.sin(CHOKER_TILT), turn: torso.turn, cx: neck.cx + x * ppc, cy: front + y * ppc, midX: n.centerX, midY: n.midY, sin: Math.sin(a), cos: Math.cos(a) };
}

// Draws a choker, one picture point at a time. gl.js holds the same steps for the graphics chip.
function ring(n, body, adj) {
  const { W, H, pxPerCm: ppc } = body, { s, r, dip, turn, cx, cy, midX, midY, sin, cos } = planWrap(n, body, adj), { Q, w: sw, h: sh, d: px } = source(n, ppc * (adj.scale ?? 1));
  const layer = makeCanvas(W, H), g = layer.getContext('2d'), up = midY * s + 2 * dip, down = n.image.height * s - midY * s, tip = Math.abs(sin) * (r + Math.max(up, down));
  const x0 = clamp(Math.floor(cx - r - tip - 1), 0, W), x1 = clamp(Math.ceil(cx + r + tip + 1), 0, W), y0 = clamp(Math.floor(cy - up - tip), 0, H), y1 = clamp(Math.ceil(cy + down + tip), 0, H);
  if (x1 <= x0 || y1 <= y0) return layer;
  const out = g.createImageData(x1 - x0, y1 - y0), o = out.data;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, X = dx * cos + dy * sin, Y = dy * cos - dx * sin, rim = clamp(r - Math.abs(X) + 0.5, 0, 1);
    if (!rim) continue;
    const q = clamp(X / r, -0.998, 0.998), face = Math.sqrt(1 - q * q), a = Math.asin(q) - turn;   // face: 1 towards the camera, 0 edge-on
    const u = (midX * s + a * r) * Q - 0.5, v = (midY * s + Y + dip * (1 - Math.cos(a))) * Q - 0.5, iy = Math.floor(v), fy = v - iy;
    if (iy < 0 || iy >= sh - 1) continue;
    const wide = Q / face, taps = clamp(Math.ceil(wide), 1, 16);
    let cr = 0, cg = 0, cb = 0, ca = 0;
    for (let i = 0; i < taps; i++) {                   // average the columns squeezed into this pixel
      const p = u + ((i + 0.5) / taps - 0.5) * wide, ix = Math.floor(p), fx = p - ix;
      if (ix < 0 || ix >= sw - 1) continue;
      for (let c = 0; c < 4; c++) {
        const j = ((iy + (c >> 1)) * sw + ix + (c & 1)) * 4, k = ((c & 1) ? fx : 1 - fx) * ((c >> 1) ? fy : 1 - fy) * px[j + 3];
        cr += k * px[j]; cg += k * px[j + 1]; cb += k * px[j + 2]; ca += k;
      }
    }
    if (ca < 1) continue;
    const shade = 0.5 + 0.5 * Math.sqrt(face), e = ((y - y0) * (x1 - x0) + x - x0) * 4;
    o[e] = cr / ca * shade; o[e + 1] = cg / ca * shade; o[e + 2] = cb / ca * shade; o[e + 3] = ca / taps * rim;
  }
  g.putImageData(out, x0, y0);
  return layer;
}

// The necklace picture at drawing size, plus where the inner edge of each strand sits on every row.
export function source(n, pxPerCm) {
  const key = pxPerCm.toFixed(3);
  if (n.cache?.key === key) return n.cache;
  const Q = 1.3, c = shrink(n.image, pxPerCm * Q / n.pxPerCm), w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data, mid = Math.round(n.centerX * pxPerCm * Q / n.pxPerCm);
  const scan = (dir) => {
    const e = new Float32Array(h), r = Math.round(pxPerCm * Q * 0.5);
    let last = 0;
    for (let y = 0; y < h; y++) { for (let k = 0; mid + dir * k >= 0 && mid + dir * k < w; k++) if (d[(y * w + mid + dir * k) * 4 + 3] > 150) { last = k; break; } e[y] = last; }
    const near = e.map((_, y) => Math.min(...e.subarray(Math.max(0, y - r), y + r + 1)));   // ignore gaps between beads
    return near.map((_, y) => { const part = near.subarray(Math.max(0, y - 2 * r), y + 2 * r + 1); return part.reduce((p, v) => p + v, 0) / part.length; });
  };
  return n.cache = { key, at: pxPerCm, Q, w, h, d, inL: scan(-1), inR: scan(1) };
}

export function shrink(img, s) {                              // halve repeatedly for a clean small image
  let w = img.width, h = img.height, src = img;
  const W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s));
  while (w / 2 > W) {
    w = Math.round(w / 2); h = Math.round(h / 2);
    const c = makeCanvas(w, h); c.getContext('2d').drawImage(src, 0, 0, w, h); src = c;
  }
  const c = makeCanvas(W, H), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H);
  return c;
}

function relight(l, light, W, H) {
  const { n, rel, gain } = light, c = makeCanvas(n, n), g = c.getContext('2d'), im = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const v = 255 * clamp(rel[i] * gain, 0, 1); im.data.set([v, v, v, 255], i * 4); }
  g.putImageData(im, 0, 0);
  const keep = makeCanvas(W, H); keep.getContext('2d').drawImage(l.canvas, 0, 0);
  l.globalCompositeOperation = 'multiply'; l.imageSmoothingQuality = 'high';
  l.drawImage(c, light.x, light.y, light.s, light.s);
  l.globalCompositeOperation = 'destination-in'; l.drawImage(keep, 0, 0);
  l.globalCompositeOperation = 'source-over';
}

export function softShadow(layer, blurPx) {                   // small-canvas blur, works on phones without ctx.filter
  const k = clamp(2 / blurPx, 0.04, 1), w = Math.max(8, Math.round(layer.width * k)), h = Math.max(8, Math.round(layer.height * k));
  const c = makeCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(layer, 0, 0, w, h);
  const im = g.getImageData(0, 0, w, h), a = new Float32Array(w * h), t = new Float32Array(w * h), R = 2;
  for (let i = 0; i < a.length; i++) a[i] = im.data[i * 4 + 3];
  for (let p = 0; p < 2; p++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let q = -R; q <= R; q++) s += a[y * w + clamp(x + q, 0, w - 1)]; t[y * w + x] = s / 5; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let q = -R; q <= R; q++) s += t[clamp(y + q, 0, h - 1) * w + x]; a[y * w + x] = s / 5; }
  }
  for (let i = 0; i < a.length; i++) im.data.set([38, 18, 10, a[i]], i * 4);
  g.putImageData(im, 0, 0);
  return c;
}

export function loadImage(src) {
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`Could not open ${src}`)); i.src = src; });
}
