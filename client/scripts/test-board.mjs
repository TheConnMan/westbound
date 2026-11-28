// Board test: serve the built demo (dist/, building it if missing), capture phone (390x844) and desktop (1440x900)
// stills with playwright-core and a system Chrome, write draw call and frame metrics, and fail when the settled board
// or any sampled mid-replay frame exceeds the draw call budget.
//
// Usage: node scripts/test-board.mjs <outDir> [--chrome=<path>] [--budget=150] [--only=<name,...>]
// Chrome comes from --chrome, then $CHROME, then /usr/bin/google-chrome. Headless Chrome renders through SwiftShader,
// so frame times are software GL numbers (indicative only); draw calls are exact.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const OUT = args.find((a) => !a.startsWith('--'));
if (!OUT) { console.error('usage: npm run test:board <outDir> [--chrome=<path>]'); process.exit(2); }
const CHROME = flag('chrome', process.env.CHROME || '/usr/bin/google-chrome');
const BUDGET = Number(flag('budget', 150));
const ONLY = flag('only', '') ? new Set(flag('only', '').split(',')) : null;
const DIST = join(ROOT, 'dist');

// ---- build if needed, then serve dist/ ----
try { await stat(join(DIST, 'board.html')); } catch { console.log('dist/ missing: building'); execFileSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit' }); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = resolve(DIST, '.' + path);
  if (!file.startsWith(DIST)) { res.writeHead(403).end(); return; }
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/board.html`;

await mkdir(OUT, { recursive: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const browser = await chromium.launch({ executablePath: CHROME, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });

const results = { budget: BUDGET, stills: {}, errors: [] };
async function open(ctxOpts, query) {
  const ctx = await browser.newContext(ctxOpts), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const t0 = Date.now();
  await page.goto(`${BASE}?capture&${query}`, { waitUntil: 'commit', timeout: 300000 });
  await page.waitForFunction(() => window.__demo?.ready, null, { timeout: 300000, polling: 500 }).catch((e) => { errors.push(String(e)); });
  return { ctx, page, errors, loadMs: Date.now() - t0 };
}
const settleShot = async (page, file) => {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, file) });
};
const calls = (page) => page.evaluate(() => { const s = window.__board.stats(); return { calls: s.calls, triangles: s.triangles, layer: s.layer, timing: s.timing }; });

async function still(name, ctxOpts, query, drive) {
  if (ONLY && !ONLY.has(name)) return;
  const { ctx, page, errors, loadMs } = await open(ctxOpts, query);
  let info = null;
  if (!errors.length) {
    info = await page.evaluate(drive);
    await settleShot(page, `${name}.png`);
  }
  const s = errors.length ? null : await calls(page);
  results.stills[name] = { query, loadMs, ...s, info };
  console.log(`${name}: load ${loadMs} ms, calls ${s?.calls}, tris ${s?.triangles}${info ? `, ${JSON.stringify(info)}` : ''}`);
  if (errors.length) { console.log('  errors:\n  ' + errors.slice(0, 6).join('\n  ')); results.errors.push({ name, errors: errors.slice(0, 6) }); }
  await ctx.close();
}

const settled = () => { window.__demo.step(1.5); return null; };
await still('phone-autumn', PHONE, 'phone&noreplay&season=autumn', settled);
await still('phone-winter', PHONE, 'phone&noreplay&season=winter', settled);
await still('phone-spring', PHONE, 'phone&noreplay&season=spring', settled);
await still('phone-summer', PHONE, 'phone&noreplay&season=summer', settled);
await still('desktop-autumn', DESK, 'noreplay&season=autumn', settled);
await still('phone-sketch', PHONE, 'phone&sketch&season=autumn', settled);
await still('desktop-sketch', DESK, 'sketch&season=autumn', settled);
await still('phone-midreplay-ink', PHONE, 'phone&season=autumn', () => { window.__demo.replay(); return window.__demo.stepToBeat('trackBuilt', 0, 0.5, { mark: 'ink' }); });
await still('phone-midreplay-depot', PHONE, 'phone&season=autumn', () => { window.__demo.replay(); return window.__demo.stepToBeat('townDeveloped', 0, 0.3, { mark: 'rise' }); });
await still('phone-midreplay-ship', PHONE, 'phone&season=autumn', () => { window.__demo.replay(); return window.__demo.stepToBeat('shipmentDelivered', 0, 0.5, { mark: 'run' }); });
await still('phone-midreplay-winter', PHONE, 'phone&season=autumn', () => { window.__demo.replay(); return window.__demo.stepToBeat('roundOpened', 0, 0.35, { mark: 'fences' }); });
await still('desktop-midreplay-ink', DESK, 'season=autumn', () => { window.__demo.replay(); return window.__demo.stepToBeat('trackBuilt', 1, 0.6, { mark: 'ink' }); });
await still('phone-replay-end', PHONE, 'phone&season=autumn', async () => { const p = window.__demo.replay(); let g = 0; while (window.__board.playing && g++ < 4000) window.__board.stage.stepFixed(0.05, 60, { render: false }); window.__demo.step(3); await p; return { time: window.__board.stage.time }; });

await still('phone-reduced-motion-end', PHONE, 'phone&reduced&season=autumn', async () => { const p = window.__demo.replay(); let g = 0; while (window.__board.playing && g++ < 4000) window.__board.stage.stepFixed(0.05, 60, { render: false }); window.__demo.step(1); await p; const L = window.__board.layer.stats(); return { time: +window.__board.stage.time.toFixed(1), pieces: L.pieces, crews: L.crews }; });

// ---- metrics: draw calls on the settled board and through the whole replay (sampled), live frame time ----
if (!ONLY || ONLY.has('metrics')) {
  const { ctx, page, errors, loadMs } = await open(PHONE, 'phone&season=autumn');
  const m = errors.length ? null : await page.evaluate(async () => {
    const B = window.__board, st = B.stage, D = window.__demo;
    D.step(1.5); const settled = { calls: st.stats.calls, triangles: st.stats.triangles };
    // the replay, rendered every 1/8 s of board time; every rendered frame's calls count
    const p = D.replay(); const per = {}; let max = 0, maxAt = null, frames = 0, shadowFrames0 = st.stats.shadowFrames;
    let g = 0;
    while (B.playing && g++ < 2000) {
      st.stepFixed(1 / 4, 60);
      frames++;
      const type = B.replayer.run?.timeline.at(-1)?.type ?? 'end';
      const c = st.stats.calls; per[type] = Math.max(per[type] ?? 0, c);
      if (c > max) { max = c; maxAt = { type, time: +st.time.toFixed(2) }; }
    }
    await p;
    st.stepFixed(3, 60);
    const after = { calls: st.stats.calls, triangles: st.stats.triangles, layer: B.layer.stats() };
    // live loop through a second replay: wall clock per rendered frame (software GL: indicative)
    B.setState(D.state); st.stats.frameMs.length = 0; st.resume();
    const p2 = D.replay(); const f0 = st.stats.frames, t0 = performance.now();
    await new Promise((r) => setTimeout(r, 6000));
    const liveFrames = st.stats.frames - f0, wall = performance.now() - t0;
    B.skip(); await p2;
    const n1 = st.stats.frames; await new Promise((r) => setTimeout(r, 2500)); const idleFrames = st.stats.frames - n1;
    const ms = st.stats.frameMs.slice(1, liveFrames).filter((v) => v > 0 && v < wall).sort((a, b) => a - b);
    return { settled, replay: { maxCalls: max, maxAt, perBeat: per, framesSampled: frames, shadowFrames: st.stats.shadowFrames - shadowFrames0 }, afterReplay: after,
      live: { frames: liveFrames, wallMs: Math.round(wall), msPerFrame: +(wall / Math.max(1, liveFrames)).toFixed(1), p50: ms[Math.floor(ms.length / 2)] ?? null, p95: ms[Math.floor(ms.length * 0.95)] ?? null, cpuSubmitMs: +st.stats.cpuMs.toFixed(2) },
      idleFramesIn2_5s: idleFrames, canvas: [st.renderer.domElement.width, st.renderer.domElement.height], dpr: devicePixelRatio, timing: B.stats().timing, flaps: st.flapLog.length, flapKeys: [...new Set(st.flapLog.map((f) => f.key))].length };
  });
  results.metrics = { query: 'phone&season=autumn', loadMs, ...m };
  console.log('metrics:', JSON.stringify(m));
  if (errors.length) { console.log('  errors:\n  ' + errors.slice(0, 6).join('\n  ')); results.errors.push({ name: 'metrics', errors: errors.slice(0, 6) }); }
  await ctx.close();
}

await browser.close();
server.close();

// ---- the gate ----
const fails = [];
for (const [name, s] of Object.entries(results.stills)) if (s.calls == null || s.calls > BUDGET) fails.push(`${name}: ${s.calls ?? 'no render'} draw calls`);
if (results.metrics) {
  if (!results.metrics.settled || results.metrics.settled.calls > BUDGET) fails.push(`settled: ${results.metrics.settled?.calls} draw calls`);
  if (!results.metrics.replay || results.metrics.replay.maxCalls > BUDGET) fails.push(`mid-replay max: ${results.metrics.replay?.maxCalls} draw calls`);
}
for (const e of results.errors) fails.push(`${e.name}: page errors`);
results.pass = !fails.length; results.fails = fails;
await writeFile(join(OUT, 'metrics.json'), JSON.stringify(results, null, 2));
console.log(fails.length ? `FAIL\n  ${fails.join('\n  ')}` : `PASS: every capture and sampled replay frame within ${BUDGET} draw calls`);
process.exit(fails.length ? 1 : 0);
