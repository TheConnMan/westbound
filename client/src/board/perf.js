// On-device performance readout, loaded only with ?perf (see perf-flag.js). It hangs one callback on the stage's render
// loop (stage.frameHook) that sees every rendered frame, and a 4 Hz timer that redraws a small paper slip.
//
// Frame time is the gap between two consecutive animation ticks that both rendered. The board renders on demand, so an
// idle tick resets the chain: the pause before a gesture or a replay never counts as a slow frame, and a lone frame
// (a tap that repaints a highlight) has nothing to be measured against.
//
// Bench: a fixed camera path, same on every device: a pan over the whole map, then a zoom into Cheyenne, 8 s of wall
// clock. It drives the camera from the stage's step hooks, so everything else (shadows, lens, pieces) costs what it
// costs in play.
import { OVERVIEW } from './replay.js';
import { MAP } from './map.js';
import { shortUA } from './perf-flag.js';

const BENCH_MS = 8000, WINDOW = 120, GATE_CALLS = 150, GATE_MEDIAN_MS = 33;
const BIN = 0.25, BINS = 1600;     // session histogram: 0.25 ms bins up to 400 ms (worst is kept exactly)

const CSS = `
.wb-perf { position: fixed; left: 8px; top: calc(env(safe-area-inset-top, 0px) + 124px); z-index: 30; width: 232px; max-width: calc(100vw - 16px); padding: 7px 10px 8px;
  font: 11px/1.3 Georgia, 'Times New Roman', serif; color: #4a3122; background: #f1e7cf; border-radius: 3px 5px 4px 6px; transform: rotate(-.5deg);
  box-shadow: 0 0 0 1px rgb(74 49 34 / .7), 1px 2px 1.5px rgb(74 44 30 / .45), 5px 8px 14px rgb(74 44 30 / .22); pointer-events: auto; font-variant-numeric: tabular-nums; }
.wb-perf * { box-sizing: border-box; }
.wb-perf header { display: flex; align-items: center; gap: 8px; }
.wb-perf h2 { margin: 0; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .16em; }
.wb-perf button { font: 600 10px Georgia, serif; text-transform: uppercase; letter-spacing: .12em; color: #4a3122; background: #eddcbb; border: 0; padding: 6px 9px; min-height: 28px; border-radius: 3px 4px 3px 5px;
  box-shadow: inset 1px 1px 0 rgb(247 238 219 / .8), 0 0 0 1px rgb(74 49 34 / .78), 1px 2px 0 1px #cdb48a, 1px 2px 1.5px rgb(74 44 30 / .4); cursor: pointer; }
.wb-perf button:active:not(:disabled) { transform: translate(1px, 2px); }
.wb-perf button:disabled { opacity: .5; }
.wb-perf header button { margin-left: auto; }
.wb-perf .fold { padding: 4px 7px; min-height: 24px; }
.wb-perf dl { margin: 4px 0 0; display: grid; grid-template-columns: auto 1fr; gap: 1px 8px; }
.wb-perf dt { font-style: italic; opacity: .8; white-space: nowrap; }
.wb-perf dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
.wb-perf dd.wide { grid-column: 1 / -1; text-align: left; font-size: 10px; opacity: .85; }
.wb-perf hr { height: 0; border: 0; border-top: 1px solid rgb(74 49 34 / .28); margin: 5px 0 3px; }
.wb-perf .over { color: #8e2f22; font-weight: 600; }
.wb-perf .bench { margin-top: 5px; }
.wb-perf.closed dl, .wb-perf.closed hr, .wb-perf.closed .bench, .wb-perf.closed .benchbtn { display: none; }
`;

const pct = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null);
const summary = (arr) => { const s = Float64Array.from(arr).sort(); return { n: s.length, median: pct(s, 0.5), p95: pct(s, 0.95), worst: s.length ? s[s.length - 1] : null }; };
const ms = (v) => (v == null ? '–' : v >= 100 ? v.toFixed(0) : v.toFixed(1));
const k = (n) => (n >= 10000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

function gpuName(renderer) {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : null;
  } catch { return null; }
}

/** mount the readout on a board; returns a function that removes it */
export function mountPerf(board, { host = document.body } = {}) {
  const stage = board.stage, el0 = stage.renderer.domElement;
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const root = document.createElement('aside'); root.className = 'wb-perf'; root.setAttribute('aria-label', 'Performance readout');
  root.innerHTML = `<header><h2>Perf</h2><button type="button" class="benchbtn">Bench</button><button type="button" class="fold" aria-label="Fold the readout">–</button></header>
    <dl class="live"></dl><hr><dl class="sess"></dl><div class="bench"></div>`;
  host.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const live = $('.live'), sess = $('.sess'), benchEl = $('.bench'), benchBtn = $('.benchbtn');
  const gpu = gpuName(stage.renderer), device = shortUA(navigator.userAgent);

  // ---- measurement ----
  const win = [];                                   // rolling window of the last WINDOW animating frames
  const hist = new Uint32Array(BINS + 1); let total = 0, worst = 0;
  let prev = null, bench = null, benchResult = null;
  const record = (dt) => {
    if (dt <= 0 || dt > 1000) return;               // a backgrounded tab, not a frame
    win.push(dt); if (win.length > WINDOW) win.shift();
    hist[Math.min(BINS, Math.floor(dt / BIN))]++; total++; if (dt > worst) worst = dt;
    if (bench) { bench.dts.push(dt); bench.maxCalls = Math.max(bench.maxCalls, stage.stats.calls); bench.maxTris = Math.max(bench.maxTris, stage.stats.triangles); }
  };
  stage.frameHook = (now) => {
    if (now == null) { prev = null; return; }
    if (prev != null) record(now - prev);
    prev = now;
  };
  const sessionAt = (q) => { let want = Math.max(1, Math.ceil(total * q)), acc = 0; for (let i = 0; i <= BINS; i++) { acc += hist[i]; if (acc >= want) return i === BINS ? worst : Math.min(worst, (i + 0.5) * BIN); } return worst; };

  // ---- bench: a fixed camera path ----
  const ease = stage.easeIO, lerp = (a, b, t) => a + (b - a) * t;
  const A = { x: OVERVIEW.x - 45, z: OVERVIEW.z - 55 }, B = { x: OVERVIEW.x + 45, z: OVERVIEW.z + 55 };
  const town = MAP.nodes.get('cheyenne') ?? { x: 0, z: 0 };
  const TOWN_DIST = 62, SPLIT = 0.6;
  const pose = (u) => u < SPLIT
    ? { x: lerp(A.x, B.x, ease(u / SPLIT)), z: lerp(A.z, B.z, ease(u / SPLIT)), dist: OVERVIEW.dist }
    : (() => { const t = ease((u - SPLIT) / (1 - SPLIT)); return { x: lerp(B.x, town.x, t), z: lerp(B.z, town.z + TOWN_DIST * 0.15, t), dist: lerp(OVERVIEW.dist, TOWN_DIST, t) }; })();
  const stepHook = () => {
    if (!bench) return;
    const now = performance.now();
    bench.t0 ??= now;
    const u = (now - bench.t0) / BENCH_MS;
    if (u >= 1) return finishBench();
    const p = pose(u); stage.cam.x = p.x; stage.cam.z = p.z; stage.cam.dist = p.dist; stage.placeCamera();
  };
  const busyHook = () => !!bench;
  stage.stepHooks.add(stepHook); stage.busyHooks.add(busyHook);
  function startBench() {
    if (bench || board.playing) return;
    const was = { x: stage.cam.x, z: stage.cam.z, dist: stage.cam.dist };
    const p = pose(0); stage.flyTo(p.x, p.z, p.dist, 0);   // a cut to the start; also ends any flight or fling
    bench = { was, t0: null, dts: [], maxCalls: 0, maxTris: 0 }; benchResult = null; prev = null;
    benchBtn.disabled = true; benchBtn.textContent = 'Running'; stage.requestRender(); refresh();
  }
  function finishBench() {
    const b = bench; bench = null;
    benchResult = { ...summary(b.dts), maxCalls: b.maxCalls, maxTris: b.maxTris, wallMs: performance.now() - b.t0 };
    stage.flyTo(b.was.x, b.was.z, b.was.dist, 0);
    benchBtn.disabled = false; benchBtn.textContent = 'Bench'; refresh();
  }
  benchBtn.addEventListener('click', startBench);
  $('.fold').addEventListener('click', (e) => { root.classList.toggle('closed'); e.currentTarget.textContent = root.classList.contains('closed') ? '+' : '–'; });

  // ---- the slip ----
  const row = (l, v, cls = '') => `<dt>${l}</dt><dd${cls ? ` class="${cls}"` : ''}>${v}</dd>`;
  const trio = (s) => `${ms(s.median)} / ${ms(s.p95)} / ${ms(s.worst)}`;
  function refresh() {
    const c = stage.stats, r = stage.renderer, dpr = window.devicePixelRatio || 1;
    live.innerHTML = row('Pixel ratio', `${dpr.toFixed(2).replace(/\.?0+$/, '')} (drawn at ${r.getPixelRatio().toFixed(2).replace(/\.?0+$/, '')})`)
      + row('Canvas', `${el0.width} × ${el0.height}, ${stage.quality.phone ? 'phone' : 'desktop'} tier`)
      + row('Last frame', `<span class="${c.calls > GATE_CALLS ? 'over' : ''}">${c.calls} draws</span>, ${k(c.triangles)} tris`);
    const w = summary(win), s = { n: total, median: total ? sessionAt(0.5) : null, p95: total ? sessionAt(0.95) : null, worst: total ? worst : null };
    sess.innerHTML = `<dt class="wide" style="grid-column:1/-1">Frame ms while animating: median / 95th / worst</dt>`
      + row(`Last ${WINDOW}`, w.n ? trio(w) : 'move the map')
      + row('Session', s.n ? `<span class="${s.median > GATE_MEDIAN_MS ? 'over' : ''}">${trio(s)}</span>` : '–')
      + row('Frames', String(total))
      + (gpu ? row('GPU', gpu) : '') + row('Device', device);
    if (bench) benchEl.innerHTML = `<dl>${row('Bench', `running, ${bench.dts.length} frames`)}</dl>`;
    else if (benchResult) {
      const b = benchResult;
      benchEl.innerHTML = `<hr><dl>${row('Bench run', `${(b.wallMs / 1000).toFixed(1)} s, ${b.n} frames`)}`
        + row('Median / 95th / worst', `<span class="${b.median > GATE_MEDIAN_MS ? 'over' : ''}">${trio(b)}</span>`)
        + row('Most draws', `<span class="${b.maxCalls > GATE_CALLS ? 'over' : ''}">${b.maxCalls}</span>, ${k(b.maxTris)} tris`)
        + row('Gate', `${b.n < 10 ? '<span class="over">too few frames</span>' : b.maxCalls <= GATE_CALLS && b.median < GATE_MEDIAN_MS ? 'met' : '<span class="over">not met</span>'} (≤ ${GATE_CALLS} draws, median < ${GATE_MEDIAN_MS} ms)`) + '</dl>';
    } else benchEl.innerHTML = '';
  }
  refresh();
  const timer = setInterval(refresh, 250);

  const api = { get bench() { return benchResult; }, startBench, get session() { return { frames: total, median: total ? sessionAt(0.5) : null, p95: total ? sessionAt(0.95) : null, worst }; }, refresh };
  try { window.__perf = api; } catch { /* no window */ }
  return Object.assign(() => {
    clearInterval(timer); stage.frameHook = null; stage.stepHooks.delete(stepHook); stage.busyHooks.delete(busyHook);
    root.remove(); style.remove(); try { if (window.__perf === api) delete window.__perf; } catch { /* ignore */ }
  }, api);
}
