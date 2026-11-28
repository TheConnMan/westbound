// Westbound board: the render core. Renderer, paper, season light, the macro lens, our own camera controller (pan,
// pinch, mouse drag and wheel, clamped to the map, eased flights), a board clock with a scheduler (replays run on it,
// so a fixed-step capture is deterministic), render on demand, shadows updated only when something changed, and the
// paper sounds (one flap per gesture through the kit's flap collector).
//
// Adapted from the kit's popup-3d harness (MIT, vendor/papercraft/LICENSE): the lens framing, the mood mixer and the
// render loop follow it; walking, the hero and the flat-stack choreography are left out.
import * as THREE from 'three';
import { paperTextures, paperLights, enableSoftShadows, PaperPost, PAPER_LIGHT, setPrintScale, fitShadow } from 'papercraft/lib/paperkit-3d.js';
import { PaperSound, FLAP, createFlapCollector, hashSeed } from 'papercraft/lib/paper-sound.js';
import { MOODS } from './palette.js';
import { PLAY } from './layout.js';

const rad = THREE.MathUtils.degToRad;
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const easeIO = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** Quality tiers. phone: DPR cap 1.5, 2048 shadows, fewer soft-shadow and lens taps, no AO or chroma. */
export function qualityTier(phone) {
  return phone
    ? { phone: true, maxDPR: 1.5, mapSize: 2048, blockerSamples: 8, filterSamples: 12, taps: 24, ao: 0, chroma: 0, sharpen: 0.15, focusBand: 0.6, ramp: 0.42, groundPPU: 13, res: 0.8 }
    : { phone: false, maxDPR: 2, mapSize: 4096, blockerSamples: 16, filterSamples: 24, taps: 40, ao: 1.0, chroma: 0.4, sharpen: 0.3, focusBand: 0.46, ramp: 0.36, groundPPU: 18, res: 1 };
}

export function createStage(container, { phone = false, season = 'autumn', reducedMotion = false } = {}) {
  const Q = qualityTier(phone);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;     // the PCSS patch reads raw depth
  renderer.shadowMap.autoUpdate = false;              // shadows re-render only when the board or the light box changes
  container.appendChild(renderer.domElement);
  Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
  const scene = new THREE.Scene();

  // ---- camera and lens framing (the view is authored for 16:9; a tall frame keeps the lens on its short side) ----
  const view = { pitch: 50, yaw: 0, fov: 26, closer: 1.33 };
  const REF = 16 / 9;
  const lensFor = (a) => {
    const z = a < 1 ? Math.min(1 / a, Math.max(1, view.closer) ** (Math.log(1 / a) / Math.log(REF))) : 1;
    const ty0 = Math.tan(rad(view.fov / 2)), ty = a >= 1 ? ty0 : ty0 / a / z, wide = ty * a / (ty0 * REF);
    return { aspect: a, fovY: THREE.MathUtils.radToDeg(2 * Math.atan(ty)), wide, tall: ty / ty0, mag: z };
  };
  const size = () => { const r = container.getBoundingClientRect(); return { w: Math.max(2, Math.round(r.width || innerWidth)), h: Math.max(2, Math.round(r.height || innerHeight)) }; };
  let box = size(), LENS = lensFor(box.w / box.h);
  const camera = new THREE.PerspectiveCamera(LENS.fovY, LENS.aspect, 5, 900);
  const cam = { x: 0, z: 0, dist: phone ? 94 : 112, minDist: 44, maxDist: phone ? 330 : 300 };
  // print resolution from the frame, as the kit tunes it (~35 px per world unit at the target for a 1080 short side)
  const PRINT = Math.min(1.6, Math.max(0.8, 1080 / (2 * 112 * Math.tan(rad(view.fov / 2))) / 35.4)) * Q.res;
  setPrintScale(PRINT);

  // ---- paper (one stock per season for the scenery, the build stock for state pieces) ----
  const papers = new Map();
  const paperFor = (stock) => { if (!papers.has(stock)) papers.set(stock, paperTextures(renderer, { color: stock, seed: 4, unitsPerTile: 5, fibres: 1.5, mottle: 0.08, normalStrength: 3 })); return papers.get(stock); };

  // ---- light and lens ----
  const M0 = MOODS[season] || MOODS.autumn;
  const L = { target: new THREE.Vector3(0, 0, 0), keyDir: M0.dir, key: M0.key, keyIntensity: M0.ki, fill: M0.fill, fillIntensity: M0.fi, fillDir: [0.45, 0.5, 1.0],
    sky: M0.sky, ground: M0.skyG, skyIntensity: M0.si, leak: M0.leak, distance: 260, shadowExtent: 80, mapSize: Q.mapSize };
  const lights = paperLights(scene, L);
  PAPER_LIGHT.leak.value.set(M0.leak);
  enableSoftShadows(lights.key, { softness: 0.26, maxPenumbra: 0.8, blockerSamples: Q.blockerSamples, filterSamples: Q.filterSamples });
  const post = new PaperPost(renderer, scene, camera, { haze: '#d8bf8e', hazeStart: 60, hazeEnd: 170, hazeAmount: 0.28, focusBand: Q.focusBand, ramp: Q.ramp, maxBlur: 10, depthWeight: 0.75,
    taps: Q.taps, ao: Q.ao, aoRadius: 2.0, chroma: Q.chroma, sharpen: Q.sharpen, tint: [1.03, 0.985, 0.98], saturation: 0.96, greenDesat: 0.3, exposure: 0.82, contrast: 1.18, vignette: 0.03, ...M0.post });
  const post0 = { ...post.o, tint: [...post.o.tint] };
  const _ma = new THREE.Color(), _mb = new THREE.Color(), _mc = new THREE.Color(), _da = new THREE.Vector3(), _db = new THREE.Vector3();
  const mixCol = (out, a, b, k) => { _ma.set(a); _mb.set(b); return out.copy(_ma).lerp(_mb, k); };
  let moodNow = season;
  /** light of season a blended k of the way to season b */
  function mixMood(a, b = a, k = 0) {
    const A = MOODS[a], B = MOODS[b], lerp = THREE.MathUtils.lerp;
    mixCol(lights.key.color, A.key, B.key, k); lights.key.intensity = lerp(A.ki, B.ki, k);
    mixCol(lights.fill.color, A.fill, B.fill, k); lights.fill.intensity = lerp(A.fi, B.fi, k);
    mixCol(lights.sky.color, A.sky, B.sky, k); mixCol(lights.sky.groundColor, A.skyG, B.skyG, k); lights.sky.intensity = lerp(A.si, B.si, k);
    _da.set(...A.dir).normalize().lerp(_db.set(...B.dir).normalize(), k).normalize();
    lights.key.position.copy(lights.key.target.position).addScaledVector(_da, L.distance);
    mixCol(PAPER_LIGHT.leak.value, A.leak, B.leak, k);
    for (const key of new Set([...Object.keys(A.post), ...Object.keys(B.post)])) {
      const va = A.post[key] ?? post0[key], vb = B.post[key] ?? post0[key];
      post.o[key] = typeof va === 'number' ? lerp(va, vb, k) : Array.isArray(va) ? va.map((v, i) => lerp(v, vb[i], k)) : k <= 0 || va === vb ? va : k >= 1 ? vb : '#' + mixCol(_mc, va, vb, k).getHexString();
    }
    post.apply();
    moodNow = k >= 1 ? b : a;
    shadowsDirty = true; dirty = true;
  }

  // ---- the clock, the scheduler, live hinges ----
  let time = 0, dirty = true, shadowsDirty = true, auto = true, last = performance.now();
  const tasks = [];               // { t, fn, tag }
  const live = new Set();         // hinges and movers that need step(dt) while they move
  const stepHooks = new Set();
  const busyHooks = new Set();
  const at = (t, fn, tag = null) => { tasks.push({ t, fn, tag }); tasks.sort((a, b) => a.t - b.t); };
  const after = (dt, fn, tag = null) => at(time + dt, fn, tag);
  const cancel = (tag) => { for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].tag === tag) tasks.splice(i, 1); };

  // ---- sound: one flap per gesture, nearest and largest wins ----
  const sound = new PaperSound({ flap: FLAP });
  const flaps = createFlapCollector(sound);
  const flapLog = [];
  const _sp = new THREE.Vector3();
  function flap(obj, { size = 0.5, up = true, key = null } = {}) {
    obj.getWorldPosition(_sp);
    const distance = Math.hypot(_sp.x - cam.x, _sp.z - cam.z) * 0.12;
    _sp.project(camera);
    const ev = { size, up, key, pan: THREE.MathUtils.clamp(_sp.x, -1, 1), distance, seed: hashSeed('wb', key ?? flapLog.length, up ? 1 : 0) };
    flaps.add(ev); flapLog.push({ t: +time.toFixed(2), size: +size.toFixed(2), up, key });
    if (flapLog.length > 400) flapLog.shift();
  }

  // ---- camera controller: target on the page, distance, fixed pitch; pan, pinch, wheel; eased flights ----
  const target = new THREE.Vector3();
  let flight = null, fling = null;
  const clampCam = () => {
    cam.dist = THREE.MathUtils.clamp(cam.dist, cam.minDist, cam.maxDist);
    // the further out, the nearer the middle the target must stay so the frame keeps to the printed sheet
    const k = THREE.MathUtils.clamp((cam.dist - 140) / (cam.maxDist - 140), 0, 1), sx = 1 - 0.72 * k, sz = 1 - 0.55 * k;
    const cx = (PLAY.x0 + PLAY.x1) / 2, cz = (PLAY.z0 + PLAY.z1) / 2;
    cam.x = THREE.MathUtils.clamp(cam.x, cx + (PLAY.x0 - cx) * sx, cx + (PLAY.x1 - cx) * sx);
    cam.z = THREE.MathUtils.clamp(cam.z, cz + (PLAY.z0 - cz) * sz, cz + (PLAY.z1 - cz) * sz);
  };
  const shadowAt = new THREE.Vector3(1e9, 0, 0);
  let shadowExtent = 0;
  function placeCamera() {
    clampCam();
    const yaw = rad(view.yaw), pit = rad(view.pitch);
    target.set(cam.x, 1, cam.z);
    camera.position.set(target.x + Math.sin(yaw) * Math.cos(pit) * cam.dist, target.y + Math.sin(pit) * cam.dist, target.z + Math.cos(yaw) * Math.cos(pit) * cam.dist);
    camera.lookAt(target); camera.updateMatrixWorld();
    post.focus.copy(target);
    // the shadow box covers what the frame shows; it refits (and the shadow map re-renders) only when the view has
    // moved or zoomed well past it
    const want = THREE.MathUtils.clamp(cam.dist * 0.62, 50, 200);
    const centre = groundAt(0, -0.05) || target;
    if (Math.abs(want - shadowExtent) / shadowExtent > 0.25 || Math.hypot(centre.x - shadowAt.x, centre.z - shadowAt.z) > want * 0.3 || !shadowExtent) {
      shadowExtent = want;
      const s = lights.key.shadow.camera; s.left = s.bottom = -want; s.right = s.top = want; s.updateProjectionMatrix();
      shadowAt.set(centre.x, 0, centre.z); fitShadow(lights, shadowAt);
      shadowsDirty = true;
    }
    dirty = true;
  }
  const _ray = new THREE.Raycaster(), _pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** the point on the page under screen position (sx, sy) in -1..1 */
  function groundAt(sx, sy) { _ray.setFromCamera({ x: sx, y: sy }, camera); const p = new THREE.Vector3(); return _ray.ray.intersectPlane(_pl, p) ? p : null; }
  const toNdc = (cx, cy) => { const r = renderer.domElement.getBoundingClientRect(); return [((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1]; };
  /** fly the camera to (x, z) at dist over dur seconds (eased); returns the flight's end time */
  function flyTo(x, z, dist = cam.dist, dur = null) {
    const d = Math.hypot(x - cam.x, z - cam.z) + Math.abs(dist - cam.dist) * 0.6;
    const T = reducedMotion ? 0 : dur ?? THREE.MathUtils.clamp(0.45 + d / 90, 0.5, 1.6);
    fling = null;
    if (T <= 0) { cam.x = x; cam.z = z; cam.dist = dist; flight = null; placeCamera(); return time; }
    flight = { t0: time, T, from: { x: cam.x, z: cam.z, dist: cam.dist }, to: { x, z, dist } };
    return time + T;
  }
  function stepCamera(dt) {
    if (flight) {
      const k = easeIO((time - flight.t0) / flight.T), f = flight.from, t = flight.to;
      // a long flight lifts out a little and comes back in: the board reads as one sheet, never a cut
      const lift = Math.sin(Math.PI * k) * Math.min(40, Math.hypot(t.x - f.x, t.z - f.z) * 0.25);
      cam.x = f.x + (t.x - f.x) * k; cam.z = f.z + (t.z - f.z) * k; cam.dist = f.dist + (t.dist - f.dist) * k + lift;
      if (k >= 1) flight = null;
      placeCamera();
    } else if (fling) {
      const decay = Math.exp(-dt * 4.5);
      cam.x += fling.vx * dt; cam.z += fling.vz * dt; fling.vx *= decay; fling.vz *= decay;
      if (Math.hypot(fling.vx, fling.vz) < 0.5) fling = null;
      placeCamera();
    }
  }

  // ---- input: pointers (one = pan, two = pinch), wheel; taps go to the board ----
  const pointers = new Map();
  let gesture = null, tapHandler = null, userMoved = null;
  const el = renderer.domElement;
  const groundUnder = (cx, cy) => { const [sx, sy] = toNdc(cx, cy); return groundAt(sx, sy); };
  el.addEventListener('pointerdown', (e) => {
    sound.unlock();
    try { el.setPointerCapture?.(e.pointerId); } catch { /* a synthetic or already released pointer: panning still works without capture */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
    flight = null; fling = null;
    gesture = pointers.size === 1 ? { kind: 'pan', anchor: groundUnder(e.clientX, e.clientY), moved: 0, samples: [] } : startPinch();
  });
  function startPinch() {
    const [a, b] = [...pointers.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, dist0: cam.dist, anchor: groundUnder(mx, my), moved: 99 };
  }
  el.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId); if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (!gesture) return;
    if (gesture.kind === 'pan' && pointers.size === 1) {
      gesture.moved = Math.max(gesture.moved, Math.hypot(p.x - p.x0, p.y - p.y0));
      if (gesture.moved < 4 || !gesture.anchor) return;
      const now = groundUnder(p.x, p.y); if (!now) return;
      cam.x += gesture.anchor.x - now.x; cam.z += gesture.anchor.z - now.z; placeCamera();
      gesture.samples.push({ t: performance.now(), x: cam.x, z: cam.z }); if (gesture.samples.length > 6) gesture.samples.shift();
      userMoved?.();
    } else if (gesture.kind === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      cam.dist = gesture.dist0 * gesture.d0 / d; placeCamera();
      if (gesture.anchor) { const now = groundUnder((a.x + b.x) / 2, (a.y + b.y) / 2); if (now) { cam.x += gesture.anchor.x - now.x; cam.z += gesture.anchor.z - now.z; placeCamera(); } }
      userMoved?.();
    }
  });
  const endPointer = (e) => {
    const p = pointers.get(e.pointerId); if (!p) return;
    pointers.delete(e.pointerId);
    if (gesture?.kind === 'pan' && gesture.moved < 8 && performance.now() - p.t0 < 500 && tapHandler) {
      const r = el.getBoundingClientRect(); tapHandler(p.x - r.left, p.y - r.top);
    } else if (gesture?.kind === 'pan' && gesture.samples.length > 2) {
      const s = gesture.samples, a = s[0], b = s.at(-1), dt = (b.t - a.t) / 1000;
      if (dt > 0 && performance.now() - b.t < 80) fling = { vx: (b.x - a.x) / dt, vz: (b.z - a.z) / dt };
    }
    gesture = pointers.size === 1 ? { kind: 'pan', anchor: (() => { const q = [...pointers.values()][0]; return groundUnder(q.x, q.y); })(), moved: 99, samples: [] } : null;
  };
  el.addEventListener('pointerup', endPointer);
  el.addEventListener('pointercancel', endPointer);
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); flight = null; fling = null;
    const before = groundUnder(e.clientX, e.clientY);
    cam.dist *= Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)); placeCamera();
    const now = groundUnder(e.clientX, e.clientY);
    if (before && now) { cam.x += before.x - now.x; cam.z += before.z - now.z; placeCamera(); }
    userMoved?.();
  }, { passive: false });

  // ---- render ----
  const stats = { calls: 0, triangles: 0, cpuMs: 0, frames: 0, shadowFrames: 0, maxCalls: 0, frameMs: [] };
  function render() {
    const info = renderer.info; info.autoReset = false; info.reset();
    const t0 = performance.now();
    if (shadowsDirty) { renderer.shadowMap.needsUpdate = true; shadowsDirty = false; stats.shadowFrames++; }
    post.render(time);
    stats.cpuMs = performance.now() - t0; stats.calls = info.render.calls; stats.triangles = info.render.triangles; stats.frames++;
    stats.maxCalls = Math.max(stats.maxCalls, stats.calls);
    dirty = false;
  }
  function busy() {
    if (flight || fling || tasks.length || pointers.size) return true;
    for (const h of live) if (h.pending || (h.spring && !h.spring.atRest) || h.moving) return true;
    for (const fn of busyHooks) if (fn(time)) return true;
    return false;
  }
  function step(dt) {
    time += dt;
    while (tasks.length && tasks[0].t <= time) { const t = tasks.shift(); t.fn(time); }
    for (const h of live) {
      const wasMoving = h.pending || (h.spring && !h.spring.atRest);
      h.update?.(dt);
      if (wasMoving) shadowsDirty = true;
    }
    for (const fn of stepHooks) fn(time, dt);
    stepCamera(dt);
    flaps.flush(time);
  }
  let lastFrame = performance.now();
  let frameHook = null;           // set only by the ?perf readout: called with the tick time after a rendered frame, null on an idle tick
  renderer.setAnimationLoop((now) => {
    if (!auto) return;
    step(Math.min(0.05, Math.max(0, (now - last) / 1000))); last = now;
    if (dirty || busy()) { render(); stats.frameMs.push(now - lastFrame); if (stats.frameMs.length > 240) stats.frameMs.shift(); lastFrame = now; frameHook?.(now); }
    else { lastFrame = now; frameHook?.(null); }
  });
  function resize() {
    box = size();
    const pr = Math.min(3, Math.min(devicePixelRatio || 1, Q.maxDPR));
    renderer.setPixelRatio(pr); renderer.setSize(box.w, box.h, false);
    LENS = lensFor(box.w / box.h); camera.aspect = LENS.aspect; camera.fov = LENS.fovY; camera.updateProjectionMatrix();
    post.setSize(box.w, box.h); post.bandScale = 1 / LENS.tall; post.magnify = LENS.mag;
    placeCamera(); dirty = true;
  }
  const ro = new ResizeObserver(() => resize()); ro.observe(container);
  resize();

  return {
    THREE, renderer, scene, camera, post, lights, cam, view, quality: Q, printScale: PRINT, paperFor, stats, sound, flaps, flapLog,
    get time() { return time; }, get reducedMotion() { return reducedMotion; }, set reducedMotion(v) { reducedMotion = !!v; },
    get mood() { return moodNow; },
    at, after, cancel, live, stepHooks, busyHooks, flap, mixMood, flyTo, placeCamera, groundAt, toNdc, ease, easeIO,
    get flying() { return !!flight; },
    set frameHook(fn) { frameHook = fn; },
    requestRender: () => { dirty = true; }, invalidateShadows: () => { shadowsDirty = true; dirty = true; },
    onTap: (fn) => { tapHandler = fn; }, onUserMove: (fn) => { userMoved = fn; },
    /** fixed-step clock for captures: stops the real-time loop, advances sec in steps of 1/fps, renders */
    stepFixed(sec, fps = 60, { renderEach = false, render: andRender = true } = {}) {
      auto = false; const n = Math.max(1, Math.round(sec * fps));
      for (let i = 0; i < n; i++) { step(sec / n); if (renderEach && (dirty || busy())) render(); }
      if (andRender) render(); return time;
    },
    resume() { last = lastFrame = performance.now(); auto = true; dirty = true; },
    render, busy, resize,
    dispose() { ro.disconnect(); renderer.setAnimationLoop(null); post.dispose(); renderer.dispose(); el.remove(); },
  };
}
