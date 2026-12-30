import { load, analyse, render, renderLayers, arrange, loadImage, PhotoError } from './engine.js';
import { readHead, drawEarrings, drawNose } from './jewels.js';
import { createPainter } from './gl.js';
import { catalogue, earrings, noses, showNose, models } from './catalogue.js';

const $ = (id) => document.getElementById(id);
const FIT = { x: 0, y: 0, scale: 1, angle: 0 }, MAX_LAYERS = 3;
let item = catalogue.find((n) => n.id === new URLSearchParams(location.search).get('n')) ?? catalogue[0], body = null, stream = null, cart = 0, job = 0;
// What the shopper has on. Each piece: { kind: 'neck' | 'ear' | 'nose', n: catalogue entry, fit }. `active` is the piece being adjusted.
let worn = [], active = null, tab = 'neck', layering = false, overHair = false;
let kept = [];   // necklaces in the order the shopper dragged them into, top one first. Empty: the page picks the order
const wear = (kind, n) => ({ kind, n, fit: freshFit(kind) }), freshFit = (kind) => kind === 'ear' ? { ...FIT, l: { x: 0, y: 0 }, r: { x: 0, y: 0 } } : { ...FIT };
const necks = () => worn.filter((p) => p.kind === 'neck');
const only = (n) => { active = wear('neck', n); worn = [active]; kept = []; };
const ready = () => necks().every((p) => p.n.image), arranged = () => arrange(necks().map((p) => p.n), kept);
only(item);
const LINE_UP = 'Line up your face and shoulders with the outline.';

// ---------- product page ----------
function showProduct() {
  $('pImg').src = item.thumb; $('pImg').alt = item.name;
  $('pName').textContent = item.name; $('pDetail').textContent = item.detail; $('pSize').textContent = item.size;
  $('pMet').hidden = !!item.credit; $('pCredit').hidden = !item.credit; $('pCredit').textContent = item.credit ? `Photo: ${item.credit}` : ''; if (item.source) $('pSource').href = item.source; $('other').href = `./ar.html?n=${item.id}`;
  document.querySelectorAll('.card').forEach((b) => b.setAttribute('aria-current', b.dataset.id === item.id));
}
// ---------- try-on panel ----------
const shelf = { neck: catalogue, ear: earrings, nose: noses };
document.querySelectorAll('[data-nose]').forEach((e) => { e.hidden = !showNose; });
function showPanel() {
  sortWorn();
  const n = active?.n;
  $('vName').textContent = n ? n.name : 'Nothing on yet';
  $('vSize').textContent = !n ? 'Choose a piece below.' : n.estimated ? `${n.size}. The real piece has not been measured yet, so the size may be a little off.` : `${n.size}. Shown at its real size, estimated from your face.${n.note ? ` ${n.note}` : ''}`;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  if ($('strip').dataset.tab !== tab) {
    $('strip').dataset.tab = tab;
    $('strip').replaceChildren(...shelf[tab].map((m) => { const b = button('', m, false); b.onclick = () => choose(tab, m); b.firstChild.loading = 'eager'; if (m.chain?.file) { const t = document.createElement('span'); t.className = 'badge'; t.textContent = 'Chain'; b.append(t); } return b; }));
  }
  document.querySelectorAll('#strip button').forEach((b) => b.setAttribute('aria-pressed', worn.some((p) => p.n.id === b.dataset.id)));
  $('layerBox').hidden = tab !== 'neck'; $('layer').checked = layering;
  $('hairBox').hidden = tab !== 'ear' || !body?.head || !['l', 'r'].some((k) => body.head.ears[k].state === 'hair'); $('overHair').checked = overHair;
  $('nostril').hidden = tab !== 'nose' || !worn.some((p) => p.kind === 'nose');
  $('wearingBox').hidden = worn.length < 2;
  if (!lift) showWorn();
  $('vCart').textContent = worn.length > 1 ? (worn.length === 2 ? 'Add both to cart' : `Add all ${worn.length} to cart`) : 'Add to cart'; $('vCart').disabled = !worn.length;
  for (const id of ['size', 'turn', 'reset']) $(id).disabled = !active;
  syncSliders(); showTips();
}
// The list shows necklaces from the top one down, then the other pieces.
function sortWorn() {
  if (necks().length < 2) { kept = []; return; }
  if (!ready()) return;
  const order = arranged().map((v) => v.n);
  worn = [...order.map((n) => worn.find((p) => p.n === n)), ...worn.filter((p) => p.kind !== 'neck')];
  if (kept.length) kept = order;
}
function showWorn() {
  const many = necks().length, focus = document.activeElement?.closest?.('#wearing .grip')?.dataset.piece;
  $('orderNote').hidden = many < 2; $('autoOrder').hidden = !kept.length;
  $('wearing').replaceChildren(...worn.map((p, i) => {
    const li = document.createElement('li'), pick = document.createElement('button'), off = document.createElement('button');
    li.className = p === active ? 'on' : ''; pick.className = 'pick'; pick.textContent = p.n.name; pick.setAttribute('aria-pressed', p === active); off.className = 'off'; off.textContent = '×'; off.setAttribute('aria-label', `Take off ${p.n.name}`);
    pick.onclick = () => activate(p, true); off.onclick = () => { takeOff(p); update(); };
    li.append(pick, off);
    if (p.kind === 'neck' && many > 1) {
      const grip = document.createElement('button'); grip.className = 'grip'; grip.dataset.piece = p.n.id; grip.setAttribute('aria-label', `${p.n.name}, ${i + 1} of ${many} from the top. Drag, or use the up and down arrow keys, to change the order`);
      grip.onkeydown = (e) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); reorder(i, i + by); } };
      li.classList.add('move'); li.prepend(grip); li.onpointerdown = (e) => pickUp(e, li, i);
    }
    return li;
  }));
  if (focus) $('wearing').querySelector(`.grip[data-piece="${focus}"]`)?.focus({ preventScroll: true });
}
// Moves a necklace to another place in the order. Heights are worked out again, so earlier up and down moves are dropped.
function reorder(from, to) {
  const order = necks(); if (to < 0 || to >= order.length || from === to) return;
  order.splice(to, 0, ...order.splice(from, 1));
  kept = order.map((p) => p.n); for (const p of order) p.fit.y = 0;
  chokerTop = order.some((p, i) => i && p.n.wrap && !order[i - 1].n.wrap);
  update();
}
// Dragging a row. A mouse can take the row anywhere; a finger uses the handle, so that the panel can still be scrolled.
let lift = null;
function pickUp(e, li, from) {
  if (lift || e.button || e.target.closest('.off') || (e.pointerType !== 'mouse' && !e.target.closest('.grip'))) return;
  const rows = [...$('wearing').children].slice(0, necks().length), at = rows.map((r) => ({ top: r.offsetTop, h: r.offsetHeight })), me = at[from], last = at[at.length - 1], step = me.h + at[1].top - at[0].top - at[0].h, y0 = e.clientY, id = e.pointerId;
  let to = from, on = false; lift = li;               // while a row is held, the list is not rebuilt
  const move = (m) => {
    if (m.pointerId !== id) return;
    const dy = limit(m.clientY - y0, at[0].top - me.top, last.top + last.h - me.top - me.h);
    if (!on) { if (Math.abs(m.clientY - y0) < 5) return; on = true; li.classList.add('lift'); }
    // Rows can differ in height. The held row takes a place once its edge passes the middle of the row that is there.
    to = from; at.forEach((r, i) => { const mid = r.top + r.h / 2; if (i > from && me.top + dy + me.h > mid) to = Math.max(to, i); if (i < from && me.top + dy < mid) to = Math.min(to, i); });
    rows.forEach((r, i) => { r.style.transform = `translateY(${r === li ? dy : i > from && i <= to ? -step : i < from && i >= to ? step : 0}px)`; });
  };
  const drop = (m) => {
    if (m.pointerId !== id) return;
    for (const [t, f] of [['pointermove', move], ['pointerup', drop], ['pointercancel', drop]]) removeEventListener(t, f);
    lift = null; if (!on) return void setTimeout(() => lift || showWorn());
    if (m.type === 'pointerup' && to !== from) reorder(from, to); else showWorn();
  };
  for (const [t, f] of [['pointermove', move], ['pointerup', drop], ['pointercancel', drop]]) addEventListener(t, f);
}
$('autoOrder').onclick = () => { kept = []; chokerTop = false; for (const p of necks()) p.fit.y = 0; update(); };
function activate(p, follow) { active = p; chokerTop = false; if (follow) tab = p.kind; showPanel(); }
function takeOff(p) { chokerTop = false; worn = worn.filter((q) => q !== p); if (active === p) active = worn[worn.length - 1] ?? null; }
function update() { showPanel(); draw(); }
function choose(kind, n) {
  const on = worn.find((p) => p.n === n); chokerTop = false;
  if (on && (kind !== 'neck' || layering)) { if (active === on || kind !== 'neck') takeOff(on); else active = on; return update(); }   // tap a layered necklace once to choose it, again to take it off
  if (kind === 'neck' && layering) { if (necks().length >= MAX_LAYERS) { full = true; return showTips(); } } else worn = worn.filter((p) => p.kind !== kind);
  active = wear(kind, n); worn.push(active);
  if (kind === 'neck' && !layering) { item = n; showProduct(); }
  update();
}
let full = false, chokerTop = false;   // chokerTop: the shopper tried to put a necklace above a choker. The message stays until the next change
$('tabs').onclick = (e) => { const t = e.target.dataset.tab; if (!t) return; tab = t; active = worn.findLast((p) => p.kind === t) ?? active; showPanel(); };
$('layer').onchange = (e) => {
  layering = e.target.checked;
  if (!layering && necks().length > 1) { const keep = active?.kind === 'neck' ? active : necks()[0]; worn = worn.filter((p) => p.kind !== 'neck' || p === keep); active = keep; item = keep.n; showProduct(); }
  update();
};
$('overHair').onchange = (e) => { overHair = e.target.checked; update(); };
$('nostril').onclick = () => { const p = worn.find((q) => q.kind === 'nose'); if (!p || !body?.head) return; p.fit = { ...p.fit, x: 0, y: 0, side: (p.fit.side ?? body.head.side) === 'l' ? 'r' : 'l' }; active = p; update(); };
function showTips() {
  const say = [TIPS[body?.note]], ears = body?.head?.ears, count = (s) => ['l', 'r'].filter((k) => ears[k].state === s).length;
  if (full) { say.push(`You can layer up to ${MAX_LAYERS} necklaces. Take one off to add another.`); full = false; }
  if (chokerTop) { say.push('A choker sits round the neck, so it always stays above the other necklaces.'); }
  if (body && necks().length > 1 && ready() && arranged().some((v) => v.tight)) say.push(kept.length ? 'In this order the necklaces overlap. Drag one lower in the photo, or use the automatic order.' : 'These necklaces are close in length, so they overlap. Drag one lower, or choose a longer one.');
  if (ears && worn.some((p) => p.kind === 'ear')) {
    if (count('hair') && !overHair) say.push(count('hair') > 1 ? 'Your hair covers both ears, so the earrings are hidden.' : 'Your hair covers one ear, so that earring is hidden.', 'Tuck your hair behind your ears and take a new photo.');
    if (count('turned')) say.push('Your head is turned, so one ear is out of sight. Face the camera to see both earrings.');
  }
  $('tip').textContent = body ? say.filter(Boolean).join(' ') : ''; $('tip').hidden = !$('tip').textContent;
}
function button(cls, n, label) {
  const b = document.createElement('button'), i = document.createElement('img');
  b.className = cls; b.dataset.id = n.id; i.src = n.thumb ?? n.file; i.alt = label ? '' : n.name; i.loading = 'lazy';
  if (label) { const s = document.createElement('span'), t = document.createElement('span'); s.append(i); t.textContent = n.name; b.append(s, t); } else b.append(i);
  return b;
}
for (const n of catalogue) {
  const c = button('card', n, true); c.onclick = () => { item = n; only(n); layering = false; showProduct(); scrollTo({ top: 0, behavior: 'smooth' }); }; $('grid').append(c);
}
for (const m of models) {
  const b = document.createElement('button'), i = document.createElement('img');
  i.src = m.file; i.alt = m.alt; i.loading = 'lazy'; b.append(i);
  b.onclick = () => start(loadImage(m.file)); $('models').append(b);
  const a = document.createElement('a'); a.href = m.page; a.textContent = m.by; a.target = '_blank'; a.rel = 'noopener';
  if ($('credits').childNodes.length) $('credits').append(', '); $('credits').append(a);
}
const addToCart = (id, count) => { $('cartCount').textContent = cart += count; $(id).textContent = 'Added'; setTimeout(() => { $('pCart').textContent = 'Add to cart'; showPanel(); }, 1400); };
$('pCart').onclick = () => addToCart('pCart', 1);
$('vCart').onclick = () => addToCart('vCart', worn.length);

// ---------- steps ----------
function step(name, error) {
  for (const s of ['Start', 'Cam', 'View']) $('step' + s).hidden = s !== name;
  $('error').hidden = !error; $('error').textContent = error || '';
  if (name !== 'Cam') stopCam();
}
// The model photos go first. The try-on files are far bigger and would hold them up.
$('openTry').onclick = () => {
  step('Start'); $('dlg').showModal();
  Promise.allSettled(models.map((m) => loadImage(m.file))).then(load).catch(() => {});
};
$('closeTry').onclick = () => $('dlg').close();
$('dlg').addEventListener('close', () => { stopCam(); job++; });
$('again').onclick = () => { job++; step('Start'); };

$('useFile').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const url = URL.createObjectURL(f);
  try { await start(await loadImage(url)); } catch { step('Start', 'That file could not be opened. Please choose a JPG or PNG photo.'); } finally { URL.revokeObjectURL(url); }
};

$('useCam').onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) return step('Start', 'This browser cannot open the camera here. Please upload a photo instead.');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
    if (!$('dlg').open) return stopCam();
    step('Cam'); $('video').srcObject = stream; await $('video').play(); guide(stream);
  } catch (e) {
    stopCam();
    step('Start', e.name === 'NotAllowedError' ? 'The camera is blocked here. Open this page in Chrome or Edge and allow the camera, or upload a photo instead.' : 'No camera could be opened. Please upload a photo instead.');
  }
};
// Tells the shopper how to stand, using the live tracking from version 2. The photo works without it too.
async function guide(mine) {
  $('camTip').textContent = LINE_UP; $('outline').classList.remove('ok');
  let live;
  try {
    const { createLive, grab } = await import('./live.js'), frame = document.createElement('canvas');
    live = await createLive(null); live.budget = 0;
    while (stream === mine && mine) {
      if ($('video').readyState >= 2 && !$('snap').disabled) {
        const { hint } = live.step(grab($('video'), frame, 640), performance.now());
        $('camTip').textContent = hint.ok ? 'Looks good. Take the photo.' : hint.text || LINE_UP; $('outline').classList.toggle('ok', hint.ok);
      }
      await new Promise((r) => setTimeout(r, 60));
    }
  } catch (e) { console.warn('Camera guide not available', e); live?.close(); $('camTip').textContent = LINE_UP; $('outline').classList.remove('ok'); }
}
function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; $('video').srcObject = null; $('count').hidden = true; $('snap').disabled = false; }
$('camBack').onclick = () => step('Start');
$('snap').onclick = async () => {
  const mine = stream; $('snap').disabled = true; $('count').hidden = false;
  for (const n of [3, 2, 1]) { $('count').textContent = n; await new Promise((r) => setTimeout(r, 800)); if (stream !== mine || !mine) return; }
  // Save the same mirrored 3:4 view the shopper saw.
  const v = $('video'), w = Math.min(v.videoWidth, v.videoHeight * 0.75), h = w / 0.75, c = document.createElement('canvas');
  c.width = w; c.height = h; const g = c.getContext('2d');
  g.translate(w, 0); g.scale(-1, 1); g.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, w, h);
  start(c);
};

const TIPS = {
  side: 'You are standing sideways, so part of the necklace is out of sight. Face the camera to see all of it.',
  unsure: 'Your shoulders are hard to see in this photo, so the position is a best guess. Drag the necklace to adjust it, or use a photo that shows both shoulders.',
};
function busy(text) { $('busy').hidden = !text; $('busyText').textContent = text || ''; $('save').disabled = !!text; }
// The photo may still be downloading, so show the message straight away and wait for it here.
async function start(source) {
  const mine = ++job, c = $('out');
  step('View'); showProduct(); body = null; for (const p of worn) p.fit = freshFit(p.kind); showPanel();
  c.width = 300; c.height = 400; busy('Loading the photo…');
  let photo;
  try { photo = await source; } catch { if (mine === job) step('Start', 'That photo could not be loaded. Check your connection and try again.'); return; }
  if (mine !== job) return;
  const k = Math.min(1, 1400 / Math.max(photo.naturalWidth || photo.width, photo.naturalHeight || photo.height));
  c.width = (photo.naturalWidth || photo.width) * k; c.height = (photo.naturalHeight || photo.height) * k;
  c.getContext('2d').drawImage(photo, 0, 0, c.width, c.height);
  busy('Getting the try-on ready. The first time can take a minute or two…');
  try {
    await load();
    if (mine !== job) return;
    busy('Finding your neckline…');
    await new Promise((r) => setTimeout(r, 30));                     // let the photo appear first
    const b = await analyse(photo);
    if (mine !== job) return;
    body = b; await draw(); busy(''); showPanel();
  } catch (e) {
    if (mine !== job) return;
    if (!(e instanceof PhotoError)) console.error(e);
    step('Start', e instanceof PhotoError ? e.message : 'The try-on could not start. Check your connection and try again.');
  }
}

// ---------- drawing and adjusting ----------
let queued = false, bare = false, moving = false;
const picture = async (o) => { o.image ??= await loadImage(o.file); };
async function draw() {
  if (!body || queued) return; queued = true;
  const now = [...worn], b = body;
  try {
    await Promise.all(now.flatMap(({ kind, n }) => kind === 'ear' ? [picture(n.l), picture(n.r)] : n.chain ? [picture(n), picture(n.chain)] : [picture(n)]));
    if (now.some((p) => p.kind !== 'neck') && !b.head) await readHead(b);
  } catch (e) { console.error(e); queued = false; return; }
  requestAnimationFrame(() => { queued = false; if (!body) return; if (body !== b || now.length !== worn.length || now.some((p, i) => p !== worn[i])) return void draw(); if (!moving) showPanel(); paint(); });
}
// Necklaces with the fit to draw them at: the automatic spacing plus what the shopper changed.
const layers = () => arranged().map(({ n, y }) => { const { fit } = necks().find((p) => p.n === n); return { n, adj: { ...fit, y: fit.y + y } }; });
// While the shopper drags, the graphics chip draws (about 25 times faster). Once still, the finest drawing takes over.
let quick, finish, shapes = {};
function paint() {
  clearTimeout(finish);
  const out = $('out'), ctx = out.getContext('2d');
  if (bare) return render(out, body, null);
  let fast = moving && active?.kind === 'neck' && quick !== false;
  if (fast) try {
    quick ??= createPainter(document.createElement('canvas'));
    out.width === body.W || (out.width = body.W); out.height === body.H || (out.height = body.H);
    let under = body.photo;
    for (const { n, adj } of layers().reverse()) { quick.draw(under, body, n, adj); ctx.drawImage(quick.gl.canvas, 0, 0); under = out; }
  } catch (e) { console.warn('Fast drawing not available', e); quick = false; fast = false; }
  if (!fast) renderLayers(out, body, layers());
  shapes = {};
  const ear = worn.find((p) => p.kind === 'ear'), nose = worn.find((p) => p.kind === 'nose');
  if (ear) shapes.ear = drawEarrings(ctx, body, ear.n, ear.fit, overHair);
  if (nose) shapes.nose = drawNose(ctx, body, nose.n, nose.fit);
  if (moving) finish = setTimeout(() => { moving = false; draw(); }, 180);
}
function syncSliders() {
  const fit = active?.fit ?? FIT;
  $('size').value = Math.round(fit.scale * 100); $('turn').value = fit.angle;
  $('sizeOut').textContent = Math.round(fit.scale * 100) === 100 ? (active?.n.estimated ? 'Estimated size' : 'Real size') : `${Math.round(fit.scale * 100)}%`;
  $('turnOut').textContent = `${Number(fit.angle).toFixed(0)}°`;
}
const limit = (v, a, b) => Math.min(b, Math.max(a, v));
function change(o) {
  if (!active) return;
  const { fit, kind } = active, far = kind === 'neck' ? [14, -10, 16] : [6, -6, 6];
  chokerTop = false; Object.assign(fit, o); fit.scale = limit(fit.scale, 0.6, 1.5); fit.x = limit(fit.x, -far[0], far[0]); fit.y = limit(fit.y, far[1], far[2]);
  syncSliders(); moving = true; draw();
}
// Moves the chosen piece by some cm. Earrings move one at a time: the one that was touched.
let side = 'r';
function shift(dx, dy) {
  if (active?.kind !== 'ear') return active && change({ x: active.fit.x + dx, y: active.fit.y + dy });
  const at = active.fit[side]; change({ [side]: { x: limit(at.x + dx, -6, 6), y: limit(at.y + dy, -6, 6) } });
}
$('size').oninput = (e) => change({ scale: e.target.value / 100 });
$('turn').oninput = (e) => change({ angle: +e.target.value });
$('reset').onclick = () => active && change(freshFit(active.kind));

const out = $('out'), fingers = new Map();
let gap = 0;
const cmPerPx = () => out.width / out.getBoundingClientRect().width / body.pxPerCm;
// Which piece is under the finger? The top one wins. Nothing there: keep the piece that was chosen.
function touch(e) {
  const box = out.getBoundingClientRect(), k = out.width / box.width, x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k, r = Math.round(body.pxPerCm * 0.5);
  const hit = (c) => { if (!c) return false; const d = c.getContext('2d').getImageData(x - r, y - r, 2 * r, 2 * r).data; for (let i = 3; i < d.length; i += 16) if (d[i] > 60) return true; return false; };
  const find = (kind) => worn.find((p) => p.kind === kind);
  let got = hit(shapes.nose) && find('nose');
  if (!got) for (const s of ['l', 'r']) if (hit(shapes.ear?.[s])) { got = find('ear'); side = s; }
  if (!got && necks().length > 1) for (const { n } of layers()) if (hit(body.pieces?.get(n.id)?.layer)) { got = worn.find((p) => p.n === n); break; }
  if (!got && necks().length === 1 && active?.kind !== 'neck' && hit(body.pieces?.get(necks()[0].n.id)?.layer)) got = necks()[0];
  if (got && got !== active) activate(got, true);
}
out.addEventListener('pointerdown', (e) => { if (!body) return; out.setPointerCapture(e.pointerId); if (!fingers.size) touch(e); fingers.set(e.pointerId, e); gap = 0; });
out.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId); if (!was || !body) return;
  fingers.set(e.pointerId, e);
  if (fingers.size === 1) return shift((e.clientX - was.clientX) * cmPerPx(), (e.clientY - was.clientY) * cmPerPx());
  const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  if (gap && active) change({ scale: active.fit.scale * d / gap }); gap = d;
});
for (const t of ['pointerup', 'pointercancel']) out.addEventListener(t, (e) => { fingers.delete(e.pointerId); gap = 0; });
out.addEventListener('wheel', (e) => { if (!body || !active) return; e.preventDefault(); change({ scale: active.fit.scale * Math.exp(-e.deltaY * 0.0008) }); }, { passive: false });
out.addEventListener('keydown', (e) => {
  const m = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, -0.3], ArrowDown: [0, 0.3] }[e.key];
  if (m && body) { e.preventDefault(); shift(...m); }
});

const hold = (v) => { if (bare !== v) { bare = v; draw(); } };
$('before').addEventListener('pointerdown', () => hold(true));
for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) $('before').addEventListener(t, () => hold(false));
$('before').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') hold(true); });
$('before').addEventListener('keyup', () => hold(false));

$('save').onclick = () => out.toBlob((b) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `try-on-${worn.length > 1 ? 'look' : worn[0]?.n.id ?? 'photo'}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}, 'image/jpeg', 0.92);

showProduct(); showPanel();
