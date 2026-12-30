// Draws the necklace on the graphics chip, fast enough for live video. Same steps as fold() and render() in engine.js:
//   1. bend   the necklace over the shoulders and down the chest, hidden behind hair and chin. A choker is rolled round the neck instead (wrap)
//   2. shade  a soft shadow underneath it
//   3. join   video + shadow + necklace
import { plan, planWrap, source, SHAPE } from './engine.js';

const VERT = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const COMMON = `#version 300 es
precision highp float; precision highp int;
uniform vec2 size;                 // picture size
uniform float ppc;                 // pixels per centimetre
uniform sampler2D mask, line;      // r: background, g: hair, b: face, a: skin;  line: height of the shoulder outline in every column
uniform vec4 maskBox;
uniform vec2 neckEdge;             // left and right side of the neck
uniform float turnBy, proud;        // proud: 1 for a choker, which stands off the neck and may cover a little background
uniform vec2 oval[36];
uniform vec4 hands[4]; uniform float thick[4];   // forearms and hands in front of the body
float ease(float t) { t = clamp(t, 0., 1.); return t * t * (3. - 2. * t); }
float edgeAt(float x) { return texelFetch(line, ivec2(clamp(x, 0., size.x - 1.), 0), 0).r; }
vec4 maskAt(vec2 p) { vec2 t = (p - maskBox.xy) / maskBox.zw; return any(lessThan(t, vec2(0.))) || any(greaterThan(t, vec2(1.))) ? vec4(1., 0., 0., 0.) : texture(mask, t); }
// 1 where a necklace may show: on skin and clothes, not over hair, face or background.
float allowed(vec2 p) {
  vec4 m = maskAt(p);
  float a = max(proud, clamp((1. - m.r - m.g - .3) / .4, 0., 1.)), y = edgeAt(floor(p.x));
  vec2 wide = vec2(-turnBy > .6 ? -1.5 : 9., turnBy > .6 ? -1.5 : 9.) * ppc;
  if (p.x > neckEdge.x - wide.x && p.x < neckEdge.y + wide.y && p.y > y - ppc * .4 && p.y < y + ppc * .8) { vec4 b = maskAt(vec2(p.x, y + ppc)); if (1. - b.r - b.b > .5) a = 1.; }
  a *= 1. - clamp((m.g - .3) / .4, 0., 1.);
  for (int i = 0; i < 4 && a > 0.; i++) if (thick[i] > 0. && m.a > .3) {
    vec2 e = hands[i].zw - hands[i].xy, w = p - hands[i].xy;
    a *= 1. - clamp((m.a - .3) / .4, 0., 1.) * clamp((thick[i] - length(w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0., 1.))) / (ppc * .6), 0., 1.);
  }
  if (a <= 0. || p.y > oval[18].y + ppc * 4.) return a;
  float d = 1e9; bool inside = false;                // distance to the outline of the face
  for (int i = 0, j = 35; i < 36; j = i++) {
    vec2 e = oval[j] - oval[i], w = p - oval[i], b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0., 1.);
    d = min(d, dot(b, b));
    if ((oval[i].y > p.y) != (oval[j].y > p.y) && p.x < e.x * (p.y - oval[i].y) / e.y + oval[i].x) inside = !inside;
  }
  return inside ? 0. : a * clamp(sqrt(d) - .15 * ppc + .5, 0., 1.);
}`;

const n = (v) => v.toFixed(6);
const BEND = `${COMMON}
uniform sampler2D necklace, light;
uniform vec2 texSize, neck;        // neck: middle x, shoulder base y
uniform vec4 lightBox;
uniform float s, centre, top, slide, hwL, hwR, h, fit, R, c0, endD, endS, slope, ratio, drop, cx, base, far, sideOn, behind, lift, total, blendBy, sn, cs, lean, nudgeBy, nudgeDepth, gain;
out vec4 o;
float along(float d) { return d <= 0. ? 0. : d < endD ? R * (acos(clamp(c0 - d / R, -1., 1.)) - ${n(SHAPE.FOLD_START)}) : endS + (d - endD) * slope; }
float material(float d) { return d < drop ? along(d) * ratio : h + d - drop; }
float forwardBy(float d) {
  float s0 = ${n(Math.sin(SHAPE.FOLD_START))}, c = max(${n(Math.cos(SHAPE.FOLD_END))}, ${n(Math.cos(SHAPE.FOLD_START))} - max(0., d) / (${n(SHAPE.FOLD_CM)} * ppc));
  return ppc * (${n(SHAPE.PIT_CM)} * (sqrt(1. - c * c) - s0) / (${n(Math.sin(SHAPE.FOLD_END))} - s0) + ${n(SHAPE.CHEST_CM)} * (1. - exp(-max(0., d / ppc - ${n(SHAPE.DOWN)}) / 5.)));
}
float centreLine(float d) { return forwardBy(d) * sin(turnBy) + .4 * lean * max(0., d) + nudgeBy * ease(d / max(nudgeDepth, 1.)); }
bool unturn(float flat_, float d, out float x) {
  float k = ease(d / (${n(SHAPE.DOWN)} * ppc)), c = mix(1., cos(turnBy), k);
  float r = ppc * mix(${n(SHAPE.NECK_ROUND_CM)}, ${n(SHAPE.CHEST_ROUND_CM)}, ease((d / ppc - 2.) / 9.)), b = c * c - 2. * k * sin(turnBy) * flat_ / r;
  x = 0.; if (b < 0.) return false;
  x = 2. * flat_ / (c + sqrt(b)); return true;
}
void main() {
  o = vec4(0.);
  vec2 p = gl_FragCoord.xy; float x = floor(p.x), y = floor(p.y);
  float edge = edgeAt(x) + slide - lift;
  if (sideOn > 0. && (x - neck.x) * far > 0. && edge > base) edge = mix(edge, base, sideOn);
  float tilt = min(1.2, abs(edgeAt(x + 3.) - edgeAt(x - 3.)) / 6.), X = p.x - cx, stretch = sqrt(1. + tilt * tilt) - 1.;
  float d2[2];
  for (int i = 0; i < 2; i++) {
    float yy = y + float(i), D = yy - mix(edge, base, ease((yy - edge) / blendBy));
    d2[i] = D + (sn != 0. ? (-sn * X + (cs - 1.) * (yy - base)) * ease(D / (ppc * 6.)) : 0.);
  }
  float d = (d2[0] + d2[1]) / 2.;
  if (d < -.5 || d > total) return;
  float v0 = material(d2[0]), v1 = material(d2[1]), v = (v0 + v1) / 2., t = clamp(v / h, 0., 1.), near = 1. - ease(d / endD);
  float flat_ = X - centreLine(floor(d + .5)), lx = flat_, beside;
  if (!unturn(flat_, d, lx)) return;
  float seen = behind > 0. && flat_ * far > 0. ? clamp((d - behind) / (ppc * .4), 0., 1.) : 1.;
  if (seen <= 0.) return;
  float squeeze = unturn(flat_ + 1., d, beside) ? abs(beside - lx) : 4.;
  if (sn != 0.) lx = mix(lx, cs * lx + sn * (y - base), ease(d / (ppc * 6.)));
  float side = lx < 0. ? -1. : 1., away = abs(lx), hwS = side < 0. ? hwL : hwR;
  float m = away - (fit - hwS) * pow(1. - pow(t, 1.5), 1.3);
  if (away > fit) m += (away - fit) * stretch * near;
  if (m < 0.) return;
  float corner = away > fit - ppc * .6 ? ppc * .4 * pow(max(0., 1. - max(0., away - fit) / (ppc * .6)), 2.) : 0.;
  // The picture has smaller copies of itself, so the chip can average the rows squeezed into one pixel.
  vec2 k = 1. / (s * texSize); float span = abs(v1 - v0); int taps = int(clamp(ceil(span), 1., 8.));
  vec4 c = vec4(0.);
  for (int i = 0; i < taps; i++) c += textureGrad(necklace, vec2(centre + side * m, top + mix(v0, v1, (float(i) + .5) / float(taps))) * k, vec2(min(squeeze, 4.) * k.x, 0.), vec2(0., max(1., span / float(taps)) * k.y));
  c /= float(taps);
  if (c.a < .004) return;
  float shine = min(1., texture(light, (p - lightBox.xy) / lightBox.zw).r * 1.3 * gain);
  c.rgb *= (.6 + .4 * ease((d + ppc * .15) / (ppc * 1.9))) * shine;
  o = c * seen * clamp(d - corner + .5, 0., 1.) * allowed(p);
}`;

const WRAP = `${COMMON}
uniform sampler2D necklace, light;
uniform vec2 texSize;
uniform vec4 lightBox;
uniform float s, r, dip, cx, cy, midX, midY, sn, cs, gain;
out vec4 o;
void main() {
  o = vec4(0.);
  vec2 p = gl_FragCoord.xy, D = p - vec2(cx, cy), P = vec2(D.x * cs + D.y * sn, D.y * cs - D.x * sn);
  float rim = clamp(r - abs(P.x) + .5, 0., 1.);
  if (rim <= 0.) return;
  float q = clamp(P.x / r, -.998, .998), face = sqrt(1. - q * q), a = asin(q) - turnBy, wide = 1. / face;
  vec2 k = 1. / (s * texSize), at = vec2(midX * s + a * r, midY * s + P.y + dip * (1. - cos(a)));
  if (any(lessThan(at, vec2(0.))) || any(greaterThan(at * k, vec2(1.)))) return;
  int taps = int(clamp(ceil(wide), 1., 12.));
  vec4 c = vec4(0.);
  for (int i = 0; i < taps; i++) c += textureGrad(necklace, (at + vec2(((float(i) + .5) / float(taps) - .5) * wide, 0.)) * k, vec2(max(1., wide / float(taps)) * k.x, 0.), vec2(0., k.y));
  c /= float(taps);
  if (c.a < .004) return;
  c.rgb *= (.5 + .5 * sqrt(face)) * min(1., texture(light, (p - lightBox.xy) / lightBox.zw).r * 1.3 * gain);
  o = c * rim * allowed(p);
}`;

const SHADE = `#version 300 es
precision highp float;
uniform sampler2D layer; uniform vec2 size; uniform float ppc; uniform vec2 px;
out vec4 o;
float blur(vec2 p, float r) {
  float a = 0., w = 0., lod = max(0., log2(r * .9));
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 q = vec2(i, j); float g = exp(-.32 * dot(q, q)); a += g * textureLod(layer, (p + q * r * .8) / size, lod).a; w += g; }
  return a / w;
}
void main() { vec2 p = gl_FragCoord.xy * px; o = vec4(blur(p - vec2(.05, .14) * ppc, .16 * ppc), blur(p - vec2(.1, .45) * ppc, .7 * ppc), 0., 1.); }`;

const JOIN = `${COMMON}
uniform sampler2D video, layer, shade; uniform float show;
out vec4 o;
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), t = p / size;
  vec3 c = texture(video, t).rgb;
  if (show > 0.) {
    vec2 sh = texture(shade, t).rg * vec2(.55, .32) * show;
    if (sh.x + sh.y > .004) { sh *= allowed(p); vec3 ink = vec3(38., 18., 10.) / 255.; c *= mix(vec3(1.), ink, sh.x) * mix(vec3(1.), ink, sh.y); }
    vec4 j = texture(layer, t) * show; c = c * (1. - j.a) + j.rgb;
  }
  o = vec4(c, 1.);
}`;

export function createPainter(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL 2 is not available');
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  const program = (frag) => {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const sh = gl.createShader(type); gl.shaderSource(sh, text); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    const at = {}, count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) { const u = gl.getActiveUniform(p, i), name = u.name.replace('[0]', ''); at[name] = { loc: gl.getUniformLocation(p, u.name), type: u.type }; }
    return { p, at };
  };
  const bend = program(BEND), wrap = program(WRAP), shade = program(SHADE), join = program(JOIN);
  const texture = (filter = gl.LINEAR, min = filter) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const tex = { video: texture(), mask: texture(), line: texture(gl.NEAREST), light: texture(), layer: texture(gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR), shade: texture() };
  const target = { layer: gl.createFramebuffer(), shade: gl.createFramebuffer() }, necklaces = new Map();
  gl.bindVertexArray(gl.createVertexArray()); gl.disable(gl.BLEND);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  let W = 0, H = 0, sw = 0, sh = 0, maskOf = null, lightOf = null;

  function resize(w, h) {
    if (w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h; sw = Math.ceil(W / 2); sh = Math.ceil(H / 2);
    for (const [name, a, b] of [['layer', W, H], ['shade', sw, sh]]) {
      gl.bindTexture(gl.TEXTURE_2D, tex[name]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, a, b, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target[name]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex[name], 0);
    }
  }
  function necklace(item) {
    let e = necklaces.get(item.id);
    if (!e) {
      const t = texture(gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, item.image);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      necklaces.set(item.id, e = { t, src: source({ ...item, cache: null }, 20) });
    }
    return e;
  }
  function pass(prog, frame, w, h, values, textures) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.viewport(0, 0, w, h); gl.useProgram(prog.p);
    Object.entries(textures).forEach(([k, t], i) => { if (!prog.at[k]) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.at[k].loc, i); });
    for (const [k, v] of Object.entries(values)) {
      const u = prog.at[k]; if (!u) continue;
      if (u.type === gl.FLOAT) gl[Array.isArray(v) ? 'uniform1fv' : 'uniform1f'](u.loc, v); else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v); else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // photo: the picture or video frame. body: from analyse() or from live tracking. show: 0 hides the necklace, 1 shows it.
  function draw(photo, body, item, adj = {}, show = 1) {
    resize(photo.width, photo.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.video); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    if (!body || !item?.image || show <= 0) return pass(join, null, W, H, { size: [W, H], show: 0 }, tex);

    const { mask, light, neck, shoulders, torso, pxPerCm: ppc } = body, item3 = necklace(item), q = item.wrap ? planWrap(item, body, adj) : plan(item, body, item3.src, adj);
    if (maskOf !== mask.m) {
      const [bg, hair, skin, face] = mask.m, px = mask.bytes ??= new Uint8Array(bg.w * bg.h * 4);
      for (let i = 0, j = 0; i < bg.d.length; i++, j += 4) { px[j] = bg.d[i] * 255; px[j + 1] = hair.d[i] * 255; px[j + 2] = face.d[i] * 255; px[j + 3] = skin.d[i] * 255; }
      gl.bindTexture(gl.TEXTURE_2D, tex.mask); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bg.w, bg.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); maskOf = mask.m;
    }
    if (lightOf !== light.rel) {
      gl.bindTexture(gl.TEXTURE_2D, tex.light); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, light.n, light.n, 0, gl.RED, gl.UNSIGNED_BYTE, Uint8Array.from(light.rel, (v) => v / 1.3 * 255)); lightOf = light.rel;
    }
    gl.bindTexture(gl.TEXTURE_2D, tex.line); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, W, 1, 0, gl.RED, gl.FLOAT, shoulders.y);

    const hands = [0, 1, 2, 3].map((i) => body.hands?.[i] ?? [0, 0, 0, 0, 0]);
    const shared = { size: [W, H], ppc, maskBox: [mask.x0, mask.y0, mask.w, mask.h], neckEdge: [neck.l.x, neck.r.x], turnBy: q.turn, oval: body.oval.flatMap((p) => [p.x, p.y]), hands: hands.flatMap((v) => v.slice(0, 4)), thick: hands.map((v) => v[4]) };
    pass(item.wrap ? wrap : bend, target.layer, W, H, {
      ...shared, ...q, proud: item.wrap ? 1 : 0, sn: q.sin, cs: q.cos, blendBy: q.blend, texSize: [item.image.naturalWidth || item.image.width, item.image.naturalHeight || item.image.height], neck: [neck.cx, shoulders.base],
      lightBox: [light.x, light.y, light.s, light.s], gain: light.gain, lean: torso.lean, nudgeBy: torso.nudge?.by ?? 0, nudgeDepth: torso.nudge?.depth ?? 1,
    }, { necklace: item3.t, light: tex.light, mask: tex.mask, line: tex.line });
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.layer); gl.generateMipmap(gl.TEXTURE_2D);
    pass(shade, target.shade, sw, sh, { size: [W, H], ppc, px: [W / sw, H / sh] }, { layer: tex.layer });
    pass(join, null, W, H, { ...shared, show }, { video: tex.video, layer: tex.layer, shade: tex.shade, mask: tex.mask, line: tex.line });
  }
  return { draw, gl };
}
