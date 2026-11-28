// Headless captures of the mock with playwright-core and a system Chrome. Serve client/ first (npm run serve).
// Usage: node mock/capture.mjs <outDir> [stills|metrics|video|all] [--chrome=/usr/bin/google-chrome] [--base=http://localhost:8890/mock/]\n//   [--ffmpeg=ffmpeg] [--convert=convert]
import { chromium } from 'playwright-core';
import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2), flag = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const OUT = args.find((a) => !a.startsWith('--')) || 'frames';
const WHAT = args.filter((a) => !a.startsWith('--'))[1] || 'all';
const BASE = flag('base', 'http://localhost:8890/mock/');
const CHROME = flag('chrome', '/usr/bin/google-chrome');
const FFMPEG = flag('ffmpeg', 'ffmpeg');
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

async function open(ctxOpts, query) {
  const ctx = await browser.newContext(ctxOpts), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  const t0 = Date.now();
  await page.goto(BASE + query, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__papercraft?.ready && window.__westbound, null, { timeout: 180000 });
  const loadMs = Date.now() - t0;
  return { ctx, page, errors, loadMs };
}
const at = (page, t) => page.evaluate((t) => { const P = window.__papercraft; P.restart(); P.step(t, 60); return P.stats; }, t);

async function still(name, ctxOpts, query, t, extra = null) {
  const { ctx, page, errors, loadMs } = await open(ctxOpts, query);
  const stats = await at(page, t);
  if (extra) await page.evaluate(extra);   // after at(): restart() drops a look() framing
  // the UI's CSS transitions start on the first composited frame, which waits for the software GL: two frames, then settle
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(1600);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  const wb = await page.evaluate(() => window.__westbound);
  console.log(`${name}: t=${t} calls=${stats.calls} tris=${stats.triangles} load=${loadMs}ms build=${await page.evaluate(() => window.__papercraft.buildMs)}ms baked=${JSON.stringify(wb.baked)}`);
  if (errors.length) console.log('  errors:', errors.slice(0, 8).join('\n  '));
  await ctx.close();
}

if (WHAT === 'stills' || WHAT === 'all') {
  await still('phone-autumn', PHONE, '?season=autumn', 7.5);
  await still('desktop-autumn', DESK, '?season=autumn', 7.5);
  await still('phone-winter', PHONE, '?season=winter', 7.5);
  await still('phone-summer', PHONE, '?season=summer', 7.5);
  await still('phone-midreplay', PHONE, '?season=autumn', 2.45);
  await still('phone-midreplay-depot', PHONE, '?season=autumn', 3.55);
  await still('closeup-town-pass', DESK, '?season=autumn&noreplay&noui', 0.1, () => { const P = window.__papercraft; P.look(4.6, -1.5, 52, 1.2); P.render(); });
}

if (WHAT === 'metrics' || WHAT === 'all') {
  for (const q of ['?season=autumn', '?season=autumn&nobake']) {
    const { ctx, page, errors, loadMs } = await open(PHONE, q);
    const m = await page.evaluate(async () => {
      const P = window.__papercraft;
      P.restart(); P.step(8, 60); const idle = { ...P.stats };
      P.restart(); P.step(3.55, 60); const replay = { ...P.stats };
      // live loop: frames rendered per second of wall clock during the replay (render on demand keeps rendering while busy)
      P.restart(); P.resume();
      const n0 = P.stats.frames, t0 = performance.now(); let cpu = 0, k = 0;
      await new Promise((res) => { const tick = () => { cpu += P.stats.cpuMs; k++; if (performance.now() - t0 < 4000) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
      const frames = P.stats.frames - n0, wall = performance.now() - t0;
      // idle: after the replay nothing moves, so nothing renders
      const n1 = P.stats.frames; await new Promise((r) => setTimeout(r, 2500)); const idleFrames = P.stats.frames - n1;
      return { idle, replay, liveFrameMs: +(wall / Math.max(1, frames)).toFixed(1), frames, cpuSubmitMs: +(cpu / Math.max(1, k)).toFixed(2), idleFramesIn2_5s: idleFrames,
        canvas: [P.renderer.domElement.width, P.renderer.domElement.height], dpr: devicePixelRatio, build: P.buildMs, baked: window.__westbound.baked };
    });
    console.log(`metrics ${q}: load=${loadMs}ms`, JSON.stringify(m));
    if (errors.length) console.log('  errors:', errors.slice(0, 8).join('\n  '));
    await writeFile(join(OUT, `metrics${q.includes('nobake') ? '-nobake' : ''}.json`), JSON.stringify({ query: q, loadMs, ...m }, null, 2));
    await ctx.close();
  }
}

if (WHAT === 'video' || WHAT === 'all') {
  // frames are JPEG, concatenated into one MJPEG stream file read as image2pipe: playwright's minimal ffmpeg build (WebM/VP9
  // only, file protocol only, no PNG decoder) reads that.
  // The GIF goes through ImageMagick (--convert=), since that build has no GIF encoder.
  const fps = 30, dur = 7.4, dir = join(OUT, 'replay-frames');
  await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
  const { ctx, page } = await open(PHONE, '?season=autumn');
  await page.evaluate(() => { window.__papercraft.restart(); window.__papercraft.step(1 / 60); });
  const frames = [];
  for (let i = 0; i < Math.round(fps * dur); i++) {
    await page.evaluate((dt) => window.__papercraft.step(dt, 60), i === 0 ? 0.0001 : 1 / fps);
    const f = join(dir, `f${String(i).padStart(4, '0')}.jpg`);
    await page.screenshot({ path: f, type: 'jpeg', quality: 94 }); frames.push(f);
  }
  await ctx.close();
  const all = join(dir, 'all.mjpeg');
  await writeFile(all, Buffer.concat(await Promise.all(frames.map((f) => readFile(f)))));
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', all,
    '-vf', 'scale=780:-2', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-row-mt', '1', join(OUT, 'replay-phone.webm')]);
  console.log('video: replay-phone.webm');
  const CONVERT = flag('convert', 'convert');
  try {
    // 15 fps at 390 px, one shared palette and fuzzed frame diffs keep the GIF near 6 MB and inside ImageMagick's memory
    const small = join(dir, 'small'); await mkdir(small, { recursive: true });
    const picks = frames.filter((_, i) => i % 2 === 0).map((f, i) => { const o = join(small, `g${String(i).padStart(4, '0')}.png`); execFileSync(CONVERT, [f, '-resize', '390x', o]); return o; });
    const pal = join(small, 'pal.png'); execFileSync(CONVERT, [picks.at(-1), '-colors', '128', '-unique-colors', pal]);
    execFileSync(CONVERT, ['-limit', 'memory', '512MiB', '-delay', '7', '-loop', '0', ...picks, '+dither', '-remap', pal, '-fuzz', '3%', '-layers', 'OptimizeTransparency', join(OUT, 'replay-phone.gif')]);
    console.log('video: replay-phone.gif');
  } catch (e) { console.log('gif skipped:', String(e.message).split('\n')[0]); }
}
await browser.close();
