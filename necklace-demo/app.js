import { load, analyse, render, loadImage, PhotoError } from './engine.js';
import { createPainter } from './gl.js';
import { catalogue, models } from './catalogue.js';

const $ = (id) => document.getElementById(id);
const FIT = { x: 0, y: 0, scale: 1, angle: 0 };
let item = catalogue.find((n) => n.id === new URLSearchParams(location.search).get('n')) ?? catalogue[0], body = null, fit = { ...FIT }, stream = null, cart = 0, job = 0;
const LINE_UP = 'Line up your face and shoulders with the outline.';

// ---------- product page ----------
function showProduct() {
  $('pImg').src = item.file; $('pImg').alt = item.name;
  $('pName').textContent = item.name; $('pDetail').textContent = item.detail; $('pSize').textContent = item.size;
  $('pMet').hidden = !!item.credit; $('pCredit').hidden = !item.credit; $('pCredit').textContent = item.credit ? `Photo: ${item.credit}` : ''; if (item.source) $('pSource').href = item.source; $('other').href = `./ar.html?n=${item.id}`;
  $('vName').textContent = item.name; $('vSize').textContent = item.estimated ? `${item.size}. The real piece has not been measured yet, so the size may be a little off.` : `${item.size}. Shown at its real size, estimated from your face.`;
  document.querySelectorAll('[data-id]').forEach((b) => {
    const on = b.dataset.id === item.id;
    b.setAttribute(b.classList.contains('card') ? 'aria-current' : 'aria-pressed', on);
  });
}
function button(cls, n, label) {
  const b = document.createElement('button'), i = document.createElement('img');
  b.className = cls; b.dataset.id = n.id; i.src = n.file; i.alt = label ? '' : n.name; i.loading = 'lazy';
  if (label) { const s = document.createElement('span'), t = document.createElement('span'); s.append(i); t.textContent = n.name; b.append(s, t); } else b.append(i);
  return b;
}
for (const n of catalogue) {
  const c = button('card', n, true); c.onclick = () => { item = n; showProduct(); scrollTo({ top: 0, behavior: 'smooth' }); }; $('grid').append(c);
  const s = button('', n, false); s.onclick = () => { item = n; fit = { ...FIT }; showProduct(); syncSliders(); draw(); }; $('strip').append(s);
}
for (const m of models) {
  const b = document.createElement('button'), i = document.createElement('img');
  i.src = m.file; i.alt = m.alt; i.loading = 'lazy'; b.append(i);
  b.onclick = () => start(loadImage(m.file)); $('models').append(b);
  const a = document.createElement('a'); a.href = m.page; a.textContent = m.by; a.target = '_blank'; a.rel = 'noopener';
  if ($('credits').childNodes.length) $('credits').append(', '); $('credits').append(a);
}
const addToCart = () => { $('cartCount').textContent = ++cart; for (const id of ['pCart', 'vCart']) { $(id).textContent = 'Added'; setTimeout(() => { $(id).textContent = 'Add to cart'; }, 1400); } };
$('pCart').onclick = $('vCart').onclick = addToCart;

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
  step('View'); showProduct(); body = null; fit = { ...FIT }; syncSliders(); $('tip').hidden = true;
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
    body = b; await draw(); busy('');
    $('tip').textContent = TIPS[b.note] || ''; $('tip').hidden = !b.note;
  } catch (e) {
    if (mine !== job) return;
    if (!(e instanceof PhotoError)) console.error(e);
    step('Start', e instanceof PhotoError ? e.message : 'The try-on could not start. Check your connection and try again.');
  }
}

// ---------- drawing and adjusting ----------
let queued = false, bare = false, moving = false;
async function draw() {
  if (!body || queued) return; queued = true;
  const n = item; n.image ??= await loadImage(n.file);
  requestAnimationFrame(() => { queued = false; if (!body) return; if (n !== item) return void draw(); paint(n); });
}
// While the shopper drags, the graphics chip draws (about 25 times faster). Once still, the finest drawing takes over.
let quick, finish;
function paint(n) {
  clearTimeout(finish);
  if (!moving || bare) return render($('out'), body, bare ? null : n, fit);
  try { quick ??= createPainter(document.createElement('canvas')); quick.draw(body.photo, body, n, fit); $('out').getContext('2d').drawImage(quick.gl.canvas, 0, 0); }
  catch (e) { if (quick !== false) console.warn('Fast drawing not available', e); quick = false; return render($('out'), body, n, fit); }
  finish = setTimeout(() => { moving = false; draw(); }, 180);
}
function syncSliders() {
  $('size').value = Math.round(fit.scale * 100); $('turn').value = fit.angle;
  $('sizeOut').textContent = Math.round(fit.scale * 100) === 100 ? (item.estimated ? 'Estimated size' : 'Real size') : `${Math.round(fit.scale * 100)}%`;
  $('turnOut').textContent = `${Number(fit.angle).toFixed(0)}°`;
}
const change = (o) => { Object.assign(fit, o); fit.scale = Math.min(1.5, Math.max(0.6, fit.scale)); fit.x = Math.min(14, Math.max(-14, fit.x)); fit.y = Math.min(16, Math.max(-10, fit.y)); syncSliders(); moving = true; draw(); };
$('size').oninput = (e) => change({ scale: e.target.value / 100 });
$('turn').oninput = (e) => change({ angle: +e.target.value });
$('reset').onclick = () => change({ ...FIT });

const out = $('out'), fingers = new Map();
let gap = 0;
const cmPerPx = () => out.width / out.getBoundingClientRect().width / body.pxPerCm;
out.addEventListener('pointerdown', (e) => { if (!body) return; out.setPointerCapture(e.pointerId); fingers.set(e.pointerId, e); gap = 0; });
out.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId); if (!was || !body) return;
  fingers.set(e.pointerId, e);
  if (fingers.size === 1) return change({ x: fit.x + (e.clientX - was.clientX) * cmPerPx(), y: fit.y + (e.clientY - was.clientY) * cmPerPx() });
  const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  if (gap) change({ scale: fit.scale * d / gap }); gap = d;
});
for (const t of ['pointerup', 'pointercancel']) out.addEventListener(t, (e) => { fingers.delete(e.pointerId); gap = 0; });
out.addEventListener('wheel', (e) => { if (!body) return; e.preventDefault(); change({ scale: fit.scale * Math.exp(-e.deltaY * 0.0008) }); }, { passive: false });
out.addEventListener('keydown', (e) => {
  const m = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, -0.3], ArrowDown: [0, 0.3] }[e.key];
  if (m && body) { e.preventDefault(); change({ x: fit.x + m[0], y: fit.y + m[1] }); }
});

const hold = (v) => { if (bare !== v) { bare = v; draw(); } };
$('before').addEventListener('pointerdown', () => hold(true));
for (const t of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) $('before').addEventListener(t, () => hold(false));
$('before').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') hold(true); });
$('before').addEventListener('keyup', () => hold(false));

$('save').onclick = () => out.toBlob((b) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `try-on-${item.id}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}, 'image/jpeg', 0.92);

showProduct();
