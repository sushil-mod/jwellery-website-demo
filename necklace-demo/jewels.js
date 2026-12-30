// Earrings, nose pins and nose rings for the photo try-on (trial). Uses the body reading from engine.js.
//   readHead(body)                   -> finds the ears (or that hair covers them) and the place for a nose pin on each side
//   drawEarrings(ctx, body, e, fit)  -> hangs a pair of earrings from the ear lobes at real size
//   drawNose(ctx, body, n, fit)      -> puts a pin or ring on one nostril, with its chain if it has one
// Sides are always the sides of the picture: 'l' is the left side as you look at it.
import { load, makeCanvas, clamp, lerp, smooth, shrink, softShadow } from './engine.js';

const VIEW_CM = 26;             // how much of the picture around the face is looked at closely
const HOLE_CM = 0.45;           // the piercing sits about this far above the bottom of the ear lobe
const EAR_SCALE = 0.9;           // ears are about 9 cm further from the camera than the front of the face, where size is measured, so things there look smaller
const LOBE_CM = 3.6;             // how far below the outer corner of the eye the lobe sits. Measured 3.3 to 4.0 on four clearly visible ears
const EDGE = { l: [127, 234, 93, 132, 58], r: [356, 454, 323, 361, 288] };   // side of the face, from the eye down to the jaw
const NOSE = { l: { up: 131, mid: 115, wing: [49, 129, 64, 98] }, r: { up: 360, mid: 344, wing: [279, 358, 294, 327] } };
const DIR = { l: -1, r: 1 };

export async function readHead(body) {
  if (body.head) return body.head;
  const { seg } = await load(), { points: P, pxPerCm: ppc, photo } = body;
  const size = VIEW_CM * ppc, N = 512, x0 = (P[234].x + P[454].x) / 2 - size / 2, y0 = (P[10].y + P[152].y) / 2 - size / 2;
  const view = makeCanvas(N, N), g = view.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#808080'; g.fillRect(0, 0, N, N); g.drawImage(photo, x0, y0, size, size, 0, 0, N, N);
  const res = seg.segment(view), m = res.confidenceMasks.map((c) => ({ w: c.width, h: c.height, d: Float32Array.from(c.getAsFloat32Array()) }));
  res.close();
  const at = (c, x, y) => { const o = m[c], u = Math.round((x - x0) / size * (o.w - 1)), v = Math.round((y - y0) / size * (o.h - 1)); return u < 0 || v < 0 || u >= o.w || v >= o.h ? 0 : o.d[v * o.w + u]; };
  const hair = (x, y) => at(1, x, y), face = (x, y) => at(3, x, y) + at(5, x, y);   // the finder counts ears as face, and jewellery already worn as "other"

  // Brightness around a point compared with the whole face, so a piece in shadow is drawn darker.
  const px = g.getImageData(0, 0, N, N).data;
  const lum = (x, y, r) => {
    let s = 0, n = 0; const u = (x - x0) / size * N, v = (y - y0) / size * N, R = r / size * N;
    for (let j = Math.ceil(v - R); j <= v + R; j += 2) for (let i = Math.ceil(u - R); i <= u + R; i += 2) {
      if (i < 0 || j < 0 || i >= N || j >= N || face(x0 + i / N * size, y0 + j / N * size) < 0.5) continue;
      const o = (j * N + i) * 4; s += 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]; n++;
    }
    return n > 5 ? s / n : null;
  };
  const whole = lum(P[1].x, P[1].y, ppc * 7) || 128;
  const lit = (p, r) => clamp(((lum(p.x, p.y, r) ?? whole * 0.9) / whole) ** 0.8, 0.55, 1.12) * body.light.gain;

  // Work along the head, not along the picture, so that a tilted head is no problem.
  const tall = Math.hypot(P[152].x - P[10].x, P[152].y - P[10].y), down = { x: (P[152].x - P[10].x) / tall, y: (P[152].y - P[10].y) / tall }, right = { x: down.y, y: -down.x };
  const go = (p, across, along) => ({ x: p.x + (right.x * across + down.x * along) * ppc, y: p.y + (right.y * across + down.y * along) * ppc });
  const across = (i) => Math.abs((P[i].x - P[168].x) * right.x + (P[i].y - P[168].y) * right.y);
  const share = across(234) / (across(234) + across(454));          // 0.5 when the face looks straight at the camera

  const ear = (key) => {
    const dir = DIR[key], line = EDGE[key].map((i) => P[i]), mine = key === 'l' ? share : 1 - share, step = 0.08;
    const along = (p) => (p.x - line[0].x) * down.x + (p.y - line[0].y) * down.y, marks = line.map((p) => along(p) / ppc), rows = [];
    for (let v = -1.5; v < marks[marks.length - 1] + 0.8; v += 0.1) {
      let i = 0; while (i < marks.length - 2 && v > marks[i + 1]) i++;
      const t = (v - marks[i]) / (marks[i + 1] - marks[i] || 1), base = { x: lerp(line[i].x, line[i + 1].x, t), y: lerp(line[i].y, line[i + 1].y, t) }, hit = [];
      for (let k = 0.35; k < 4.6; k += step) { const p = go(base, dir * k, 0); if (face(p.x, p.y) > 0.5) hit.push(k); }
      rows.push({ base, wide: hit.length * step, mid: hit.length ? hit.reduce((a, b) => a + b, 0) / hit.length : 0 });
    }
    // The ear is the patch of skin that sticks out past the side of the face. Its lower end is the lobe.
    const widest = Math.max(...rows.map((r) => r.wide)), least = Math.max(0.3, widest * 0.3);
    let best = null, now = null;
    rows.forEach((r, i) => {
      if (r.wide >= least) { if (now && i - now.to <= 4) { now.to = i; now.area += r.wide * 0.1; } else now = { from: i, to: i, area: r.wide * 0.1 }; if (!best || now.area > best.area) best = now; }
    });
    const guess = go(P[EDGE[key][3]], dir * 0.9, -0.9);
    const away = mine < 0.42;                            // on the far side of a turned face, a sliver of skin is cheek, not ear
    if (mine < 0.3 || !best || best.area < (away ? 1.5 : 0.6) || best.to - best.from < 7) return { state: away ? 'turned' : 'hair', at: guess, lit: lit(guess, ppc * 1.2) };
    const low = rows.slice(Math.max(best.from, best.to - 8), best.to - 1).filter((r) => r.wide >= least), end = rows[best.to];
    const out = low.reduce((a, r) => a + r.mid, 0) / (low.length || 1) || end.mid, spot = go(end.base, dir * out, -HOLE_CM);
    // An ear that ends much too high is partly covered. By hair: the lobe is hidden. By an earring already worn: use the usual place.
    // Only background there: the ear is simply higher up on this head, so what was found is right.
    const drop = LOBE_CM - along(spot) / ppc, usual = go(spot, 0, drop);
    if (drop > 0.6 && at(0, usual.x, usual.y) < 0.4) {
      if (hair(usual.x, usual.y) > 0.4) return { state: 'hair', at: usual, lit: lit(usual, ppc * 1.2) };
      return { state: 'seen', at: usual, lit: lit(usual, ppc * 1.2), area: best.area, covered: true };
    }
    return { state: 'seen', at: spot, lit: lit(spot, ppc * 1.2), area: best.area };
  };
  const nostril = (key) => {
    const { up, mid } = NOSE[key], tip = P[1], p = { x: lerp(P[up].x, P[mid].x, 0.35), y: lerp(P[up].y, P[mid].y, 0.35) }, d = Math.hypot(tip.x - p.x, tip.y - p.y) || 1;
    const spot = { x: p.x + (tip.x - p.x) / d * 0.15 * ppc, y: p.y + (tip.y - p.y) / d * 0.15 * ppc };
    return { at: spot, share: key === 'l' ? share : 1 - share, lit: lit(spot, ppc) };
  };
  // Where a nose chain is hooked: into the hair just above the ear.
  const hook = (key) => {
    const dir = DIR[key], from = go(P[EDGE[key][0]], 0, -0.6);
    for (let k = 0; k < 6; k += 0.15) { const p = go(from, dir * k, -k * 0.35); if (hair(p.x, p.y) > 0.6) return go(p, dir * 0.9, -0.35); if (at(0, p.x, p.y) > 0.5) return go(p, dir * -0.4, 0); }
    return go(from, dir * 0.6, 0);
  };
  return body.head = {
    share, down, ears: { l: ear('l'), r: ear('r') }, nose: { l: nostril('l'), r: nostril('r') }, hooks: { l: hook('l'), r: hook('r') },
    side: share > 0.58 ? 'l' : 'r',                    // most people here wear it on their left, which is the right of the picture. On a turned face, use the side we can see
  };
}

const zero = { x: 0, y: 0 };

// Puts a picture on the layer so that its hook point lands on `at`. Gives a function from picture points to photo points.
function stamp(g, img, { hook, pxPerCm }, at, body, { mirror = false, scale = 1, angle = 0, squeeze = 1, lit = 1 }) {
  const s = body.pxPerCm * scale / pxPerCm, a = angle * Math.PI / 180, flip = mirror ? -1 : 1;
  const small = shrink(img, Math.min(1, s * 2)), k = img.width / small.width, c = small.getContext('2d');
  if (lit < 1) {                                       // darken to match the light on this part of the face
    const keep = makeCanvas(small.width, small.height), v = Math.round(255 * lit); keep.getContext('2d').drawImage(small, 0, 0);
    c.globalCompositeOperation = 'multiply'; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(0, 0, small.width, small.height);
    c.globalCompositeOperation = 'destination-in'; c.drawImage(keep, 0, 0);
  }
  const m = [squeeze * flip * Math.cos(a) * s, Math.sin(a) * flip * s, -squeeze * Math.sin(a) * s, Math.cos(a) * s];
  g.save(); g.setTransform(m[0] * k, m[1] * k, m[2] * k, m[3] * k, at.x - m[0] * hook[0] - m[2] * hook[1], at.y - m[1] * hook[0] - m[3] * hook[1]);
  g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0); g.restore();
  return ([x, y]) => ({ x: at.x + m[0] * (x - hook[0]) + m[2] * (y - hook[1]), y: at.y + m[1] * (x - hook[0]) + m[3] * (y - hook[1]) });
}

const cached = (body, slot, key, make) => {
  body.jewels ??= {};
  if (body.jewels[slot]?.key !== key) body.jewels[slot] = { key, ...make() };
  return body.jewels[slot];
};

// fit: { l: {x, y}, r: {x, y}, scale, angle }, offsets in cm. all: also draw an earring where hair covers the ear.
export function drawEarrings(ctx, body, e, fit = {}, all = false) {
  const { W, H, pxPerCm: ppc, head } = body, { scale = 1, angle = 0 } = fit, layers = {};
  for (const key of ['l', 'r']) {
    const ear = head.ears[key], off = fit[key] ?? zero;
    if (ear.state === 'turned' || (ear.state === 'hair' && !all)) { if (body.jewels) delete body.jewels['ear-' + key]; continue; }
    const made = cached(body, 'ear-' + key, [e.id, off.x, off.y, scale, angle].join(), () => {
      const layer = makeCanvas(W, H), at = { x: ear.at.x + off.x * ppc, y: ear.at.y + off.y * ppc }, own = e[key];
      stamp(layer.getContext('2d'), own.image, { hook: own.hook, pxPerCm: e.pxPerCm }, at, body, { mirror: !!own.mirror, scale: scale * EAR_SCALE, angle: DIR[key] * -angle, lit: ear.lit });
      const shade = makeCanvas(W, H), q = shade.getContext('2d');
      q.imageSmoothingQuality = 'high'; q.drawImage(softShadow(layer, 0.45 * ppc), -DIR[key] * 0.3 * ppc, 0.35 * ppc, W, H);
      q.globalCompositeOperation = 'destination-in'; q.drawImage(body.allow, 0, 0);
      return { layer, shade };
    });
    ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.42; ctx.drawImage(made.shade, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.drawImage(made.layer, 0, 0);
    layers[key] = made.layer;
  }
  return layers;
}

// fit: { x, y, scale, angle, side }. side 'l' or 'r'; left out, the best side is used.
export function drawNose(ctx, body, n, fit = {}) {
  const { W, H, pxPerCm: ppc, head, points: P } = body, { x = 0, y = 0, scale = 1, angle = 0 } = fit, key = fit.side ?? head.side, dir = DIR[key], spot = head.nose[key];
  const made = cached(body, 'nose', [n.id, key, x, y, scale, angle].join(), () => {
    const layer = makeCanvas(W, H), g = layer.getContext('2d'), at = { x: spot.at.x + x * ppc, y: spot.at.y + y * ppc }, mirror = dir > 0;   // the pictures show a piece for the left of the picture
    const tilt = Math.atan2(-head.down.x, head.down.y) * 180 / Math.PI;
    if (n.kind === 'pin') stamp(g, n.image, n, at, body, { scale, angle: angle + tilt, squeeze: lerp(0.7, 1, smooth((spot.share - 0.3) / 0.3)), lit: spot.lit });
    else {
      // A ring lies against the cheek, which slopes away from the camera unless the face is turned.
      const squeeze = lerp(0.62, 1, smooth((spot.share - 0.35) / 0.3)), where = stamp(g, n.image, n, at, body, { mirror, scale, angle: dir * (n.hang + angle), squeeze, lit: spot.lit });
      // One end of the ring goes inside the nostril, so hide the part that would lie on the nose.
      const wing = NOSE[key].wing.map((i) => ({ x: P[i].x + x * ppc, y: P[i].y + y * ppc })), low = Math.max(...wing.map((p) => p.y)), out = dir > 0 ? Math.max(...wing.map((p) => p.x)) : Math.min(...wing.map((p) => p.x));
      g.globalCompositeOperation = 'destination-out'; g.beginPath();
      g.moveTo(at.x - dir * ppc * 1.4, at.y + ppc * 0.12); g.lineTo(at.x + dir * ppc * 0.12, at.y + ppc * 0.12);
      g.quadraticCurveTo(out, (at.y + low) / 2, wing[3].x + dir * ppc * 0.1, low + ppc * 0.05); g.lineTo(at.x - dir * ppc * 1.4, low + ppc * 0.05); g.closePath(); g.fill();
      g.globalCompositeOperation = 'source-over';
      if (n.chain) drawChain(g, n.chain, where(n.chain.from), head.hooks[key], ppc * scale, spot.lit);
    }
    const shade = makeCanvas(W, H), q = shade.getContext('2d'), b = n.kind === 'pin' ? 0.07 : 0.14;
    q.imageSmoothingQuality = 'high'; q.drawImage(softShadow(layer, b * ppc), 0.04 * ppc, b * ppc, W, H);
    q.globalCompositeOperation = 'destination-in'; q.beginPath(); body.oval.forEach((p, i) => q[i ? 'lineTo' : 'moveTo'](p.x, p.y)); q.closePath(); q.fill();
    return { layer, shade };
  });
  ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.5; ctx.drawImage(made.shade, 0, 0);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.drawImage(made.layer, 0, 0);
  return made.layer;
}

// The chain photo is one straight strip. It is laid along a gentle curve from the ring to the hair, hook end last.
function drawChain(g, c, a, z, ppc, lit) {
  const far = Math.hypot(z.x - a.x, z.y - a.y), mid = { x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 + far * 0.32 }, pts = [];
  for (let i = 0; i <= 200; i++) { const t = i / 200, u = 1 - t; pts.push({ x: u * u * a.x + 2 * u * t * mid.x + t * t * z.x, y: u * u * a.y + 2 * u * t * mid.y + t * t * z.y }); }
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = s[s.length - 1], k = ppc / c.pxPerCm, strip = shrink(c.image, Math.min(1, k * 2)), q = strip.width / c.image.width, h = c.image.height * k, loop = c.plain * k;   // plain: how much of the strip is ordinary links that may repeat
  const v = Math.round(255 * Math.min(1, lit)), t = strip.getContext('2d'), keep = makeCanvas(strip.width, strip.height); keep.getContext('2d').drawImage(strip, 0, 0);
  t.globalCompositeOperation = 'multiply'; t.fillStyle = `rgb(${v},${v},${v})`; t.fillRect(0, 0, strip.width, strip.height); t.globalCompositeOperation = 'destination-in'; t.drawImage(keep, 0, 0);
  g.save(); g.imageSmoothingQuality = 'high';
  for (let d = 0, i = 0; d < total; d++) {
    while (i < s.length - 2 && s[i + 1] < d) i++;
    const f = (d - s[i]) / (s[i + 1] - s[i] || 1), p = { x: lerp(pts[i].x, pts[i + 1].x, f), y: lerp(pts[i].y, pts[i + 1].y, f) }, turn = Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x), up = Math.abs(turn) > Math.PI / 2 ? -1 : 1;
    let from = c.image.width * k - (total - d); while (from < 0) from += loop;
    g.setTransform(Math.cos(turn), Math.sin(turn), -Math.sin(turn) * up, Math.cos(turn) * up, p.x, p.y);
    g.drawImage(strip, from / k * q, 0, Math.max(0.5, 1.4 / k * q), strip.height, 0, -h / 2, 1.4, h);
  }
  g.restore();
}
