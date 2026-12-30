// Version 2 page: live try-on, the 3D view, and what is needed next.
import { loadImage } from './engine.js';
import { catalogue } from './catalogue.js';

const $ = (id) => document.getElementById(id);
let item = catalogue.find((n) => n.id === new URLSearchParams(location.search).get('n')) ?? catalogue[0];
let live = null, stream = null, video = null, run = 0, savePlease = false;
const adjust = { x: 0, y: 0, scale: 1, angle: 0 }, frame = document.createElement('canvas');

// ---------- necklaces ----------
for (const n of catalogue) {
  const b = document.createElement('button'), i = document.createElement('img');
  i.src = n.thumb; i.alt = n.name; b.append(i); b.dataset.id = n.id;
  if (n.model3d) { const t = document.createElement('span'); t.className = 'badge'; t.textContent = '3D'; b.append(t); }
  b.onclick = () => choose(n); $('strip').append(b);
}
async function choose(n) {
  item = n; $('other').href = `./index.html?n=${n.id}`; $('name').textContent = n.name; $('detail').textContent = n.size;
  document.querySelectorAll('[data-id]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === n.id));
  n.image ??= await loadImage(n.file);
}
$('low').oninput = () => { adjust.y = +$('low').value; $('lowOut').textContent = adjust.y ? `${adjust.y > 0 ? '+' : ''}${adjust.y} cm` : 'As it hangs'; };
$('low').oninput(); choose(item);

// ---------- live try-on ----------
function hint(text, ok = false) { $('hint').hidden = !text; $('hint').textContent = text; $('hint').classList.toggle('ok', ok); $('outline').classList.toggle('ok', ok); }
function stop(error) {
  run++; stream?.getTracks().forEach((t) => t.stop()); stream = null;
  if (video) { video.pause(); const { src } = video; video.srcObject = null; if (src) { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(src); } video = null; }
  $('screen').classList.remove('on'); $('idle').hidden = false; $('save').disabled = $('stop').disabled = true; hint('');
  $('error').hidden = !error; $('error').textContent = error || '';
}
async function begin(open) {
  stop(); const mine = run;
  $('idle').hidden = true; $('stop').disabled = false; hint('Getting ready…');
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, loop: true });
  const problem = await open(v).catch((e) => e ?? new Error('unknown'));
  if (mine !== run) return void v.srcObject?.getTracks().forEach((t) => t.stop());
  if (problem) { v.srcObject?.getTracks().forEach((t) => t.stop()); console.warn(problem); return stop(problem.shopper ?? 'The video could not be started. Please try again.'); }
  video = v; stream = v.srcObject;
  let grab;
  try {
    const code = await import('./live.js'); grab = code.grab;
    live ??= await code.createLive($('live')); item.image ??= await loadImage(item.file);
  } catch (e) { console.error(e); if (mine === run) { live = null; stop('This browser cannot show live AR. Please use Version 1, the photo try-on, or a recent Chrome or Edge.'); } return; }
  if (mine !== run) return;
  live.reset();
  const next = (fn) => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(fn) : requestAnimationFrame(fn));
  const tick = () => {
    if (mine !== run) return;
    if (v.readyState >= 2) {
      try {
        const r = live.step(grab(v, frame), performance.now(), item, adjust);
        $('screen').classList.add('on'); $('save').disabled = false;
        if (stream) hint(r.hint.text, r.hint.ok); else hint('Sample video', true);      // advice on where to stand only helps on camera
        if (savePlease) { savePlease = false; download(); }
      } catch (e) { console.error(e); live.close(); live = null; return stop('Live AR stopped unexpectedly. Please start it again.'); }
    }
    next(tick);
  };
  next(tick);
}
$('live').addEventListener('webglcontextlost', () => { live = null; if (video) stop('The graphics chip was reset. Please reload the page and start again.'); });

$('startCam').onclick = () => begin(async (v) => {
  const say = (shopper) => Object.assign(new Error(shopper), { shopper });
  if (!navigator.mediaDevices?.getUserMedia) return say('This browser cannot open the camera here. You can still play the sample video.');
  try {
    v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 } }, audio: false });
  } catch (e) {
    return say(e.name === 'NotAllowedError' ? 'The camera is blocked here. Open this page in Chrome or Edge and allow the camera, or play the sample video.' : 'No camera could be opened. You can still play the sample video.');
  }
  await v.play();
});
$('startClip').onclick = () => begin(async (v) => {
  const r = await fetch('./assets/video/sample.mp4'); if (!r.ok) return new Error('Sample video missing');
  v.src = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'video/mp4' })); await v.play();
});
$('stop').onclick = () => stop();
addEventListener('pagehide', () => stop());
$('save').onclick = () => { savePlease = true; };
function download() {                                  // runs right after a frame is drawn, while the picture is still there
  $('live').toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `live-try-on-${item.id}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/jpeg', 0.92);
}

// ---------- 3D view, loaded when it scrolls into sight ----------
const solid = catalogue.find((n) => n.model3d);
$('solidName').textContent = `${solid.name} in 3D`;
new IntersectionObserver(async ([e], watch) => {
  if (!e.isIntersecting) return; watch.disconnect();
  try { const { showModel } = await import('./view3d.js'); await showModel($('turntable'), solid.model3d, solid.name); $('turnNote').remove(); }
  catch (err) { console.error(err); $('turnNote').textContent = 'The 3D view could not be shown in this browser.'; }
}, { rootMargin: '300px' }).observe($('turntable'));
