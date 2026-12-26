// Shows a necklace as a 3D model that can be turned by hand. Uses three.js (MIT licence, in vendor/three).
import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/three/addons/environments/RoomEnvironment.js';

export async function showModel(box, file, label) {
  const { scene: model } = await new GLTFLoader().loadAsync(file);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.8;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.01, 10), light = new THREE.PMREMGenerator(renderer);
  scene.environment = light.fromScene(new RoomEnvironment(), 0.02).texture; light.dispose();   // a soft room for the gold to reflect
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.1); sun.position.set(0.4, 0.6, 0.8); scene.add(sun);

  const size = new THREE.Box3().setFromObject(model), middle = size.getCenter(new THREE.Vector3()), tall = size.getSize(new THREE.Vector3()).y;
  model.position.sub(middle); scene.add(model);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enablePan = false; orbit.enableDamping = true; orbit.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches; orbit.autoRotateSpeed = 1.6;
  orbit.addEventListener('start', () => { orbit.autoRotate = false; });
  const el = renderer.domElement; el.tabIndex = 0; el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${label}, 3D model. Drag to turn it.`);
  el.style.touchAction = 'pan-y';                      // a sideways swipe turns the necklace, an up or down swipe still scrolls the page
  box.append(el);
  // The mouse wheel scrolls the page until the shopper has clicked the necklace.
  box.addEventListener('wheel', (e) => { if (document.activeElement !== el && !e.ctrlKey) e.stopPropagation(); }, { capture: true, passive: true });

  let near = 0;
  const fit = () => {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    const far = tall * 1.22 / 2 / Math.tan(14 * Math.PI / 180) * Math.max(1, 0.85 / camera.aspect);
    if (!near) camera.position.set(far * 0.32, far * 0.16, far * 0.93); else camera.position.multiplyScalar(far / near);
    near = far; orbit.minDistance = far * 0.25; orbit.maxDistance = far * 1.4;
  };
  new ResizeObserver(fit).observe(box); fit();
  let seen = true; new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(box);
  renderer.setAnimationLoop(() => { if (seen) { orbit.update(); renderer.render(scene, camera); } });
}
