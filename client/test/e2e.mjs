// End-to-end: real server (wrangler dev of server/) + Vite dev server + two browser contexts on the system Chrome.
// Usage: node test/e2e.mjs <screenshot-dir>
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(here, '..');
const serverDir = path.resolve(clientDir, '../server');
const outDir = path.resolve(process.argv[2] ?? '');
if (!process.argv[2]) { console.error('usage: node test/e2e.mjs <screenshot-dir>'); process.exit(2); }
mkdirSync(outDir, { recursive: true });

const SERVER_PORT = process.env.WB_SERVER_PORT ?? '8791';
const CLIENT_PORT = process.env.WB_CLIENT_PORT ?? '5191';
const BASE = `http://localhost:${CLIENT_PORT}`;
const CHROME = process.env.WB_CHROME ?? '/usr/bin/google-chrome';
const PASSWORD = 'a long enough password';
const run = Math.random().toString(36).slice(2, 7);

const procs = [];
const state = mkdtempSync(path.join(tmpdir(), 'wb-e2e-'));
function start(cmd, args, cwd, env = {}) {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  p.stdout.on('data', (d) => { log += d; });
  p.stderr.on('data', (d) => { log += d; });
  p.getLog = () => log;
  procs.push(p);
  return p;
}
async function waitFor(url, what, proc) {
  const until = Date.now() + 120000;
  while (Date.now() < until) {
    if (proc.exitCode != null) throw new Error(`${what} exited early:\n${proc.getLog().slice(-2000)}`);
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`${what} did not start:\n${proc.getLog().slice(-2000)}`);
}
function cleanup() {
  for (const p of procs) { try { process.kill(-p.pid, 'SIGTERM'); } catch { try { p.kill('SIGTERM'); } catch { /* gone */ } } }
  try { rmSync(state, { recursive: true, force: true }); } catch { /* best effort */ }
}
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

const SIZES = [['390x844', { width: 390, height: 844 }], ['1440x900', { width: 1440, height: 900 }]];
async function shoot(page, name) {
  const keep = page.viewportSize();
  for (const [label, size] of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(750);   // let entrance animations settle
    await page.screenshot({ path: path.join(outDir, `${name}-${label}.png`) });
  }
  await page.setViewportSize(keep);
}

const errors = [];
async function newUser(browser, label) {
  const ctx = await browser.newContext({ viewport: SIZES[0][1], deviceScaleFactor: 2, hasTouch: true, isMobile: false, baseURL: BASE, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${label}: console ${m.text()}`); });
  pages[label] = page;
  return { ctx, page };
}
async function register(page, username, displayName) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Register' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Name shown to others').fill(displayName);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Your games' }).waitFor();
}

let browser;
const pages = {};
try {
  const server = start('npx', ['wrangler', 'dev', '--port', SERVER_PORT, '--persist-to', path.join(state, 'do'), '--var', `PUBLIC_ORIGIN:http://localhost:${SERVER_PORT}`], serverDir);
  const vite = start('npx', ['vite', '--port', CLIENT_PORT, '--strictPort'], clientDir, { WB_SERVER_PORT: SERVER_PORT, WB_CLIENT_PORT: CLIENT_PORT });
  await waitFor(`http://localhost:${SERVER_PORT}/api/health`, 'wrangler dev', server);
  await waitFor(`${BASE}/api/health`, 'vite proxy to the server', vite);
  console.log('servers up');

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const A = await newUser(browser, 'A');
  const B = await newUser(browser, 'B');
  const C = await newUser(browser, 'C');
  const ua = `ann${run}`, ub = `bob${run}`, uc = `cat${run}`;

  // Sign-in screen, then register A and B.
  await A.page.goto('/');
  await A.page.getByRole('heading', { name: 'Westbound' }).waitFor();
  await shoot(A.page, '01-sign-in');
  await register(A.page, ua, 'Ann');
  await register(B.page, ub, 'Bob');
  console.log('registered two accounts');

  // A creates a 3 seat game, seat 3 is an AI.
  await A.page.getByRole('link', { name: 'Start a new game' }).click();
  await A.page.getByRole('heading', { name: 'New game' }).waitFor();
  await A.page.getByLabel('Game title').fill('Pacific Extension');
  await shoot(A.page, '02-create');
  await A.page.getByRole('button', { name: '3 seats' }).click();
  assert.equal(await A.page.getByRole('button', { name: /Seat 3 is an AI/ }).count(), 1, 'seat 3 defaults to AI');
  await A.page.getByRole('button', { name: 'Create game' }).click();
  await A.page.getByRole('heading', { name: 'Pacific Extension' }).waitFor();
  const link = await A.page.getByLabel('Lobby link').inputValue();
  assert.match(link, new RegExp(`^${BASE}/join/[A-Za-z0-9_-]{43}$`), 'lobby link is on the browser origin');
  await A.page.getByRole('button', { name: 'Copy link' }).click();
  assert.equal(await A.page.evaluate(() => navigator.clipboard.readText()), link, 'copy puts the link on the clipboard');
  await shoot(A.page, '03-lobby');
  console.log('lobby created');

  // A visitor who is signed out sees the join page with sign in; B (signed in) sees the seat button.
  await C.page.goto(new URL(link).pathname);
  await C.page.getByRole('heading', { name: 'You are invited' }).waitFor();
  await C.page.getByRole('button', { name: 'Register' }).waitFor();
  await shoot(C.page, '04-join-signed-out');
  await B.page.goto(new URL(link).pathname);
  await B.page.getByRole('button', { name: 'Take a seat' }).waitFor();
  await shoot(B.page, '05-join-signed-in');
  await B.page.getByRole('button', { name: 'Take a seat' }).click();
  await B.page.locator('#board-mount').waitFor();
  // The link is spent now (game full and started). A sees the game appear without reloading.
  await A.page.locator('#board-mount').waitFor({ timeout: 20000 });
  await C.page.reload();
  await C.page.getByRole('heading', { name: 'Link not available' }).waitFor();
  console.log('B joined; both see the game screen');

  // Chat: A sends, B sees it live (including markup shown as text), B reloads and still sees it.
  await A.page.getByRole('button', { name: /^Chat/ }).click();
  await A.page.getByRole('textbox', { name: 'Message' }).fill('Meet at <b>Laramie</b> & dig in');
  await shoot(A.page, '06-game-chat-compose');
  await A.page.getByRole('button', { name: 'Send' }).click();
  await A.page.locator('.msg.me .body', { hasText: 'Laramie' }).waitFor();
  await B.page.getByRole('button', { name: /Chat\s*1/ }).waitFor({ timeout: 20000 });
  await shoot(B.page, '07-game-unread');
  await B.page.getByRole('button', { name: /^Chat/ }).click();
  const got = B.page.locator('.msg .body', { hasText: 'Laramie' });
  await got.waitFor();
  assert.equal(await got.textContent(), 'Meet at <b>Laramie</b> & dig in', 'markup is rendered as text');
  assert.equal(await B.page.locator('.msg .body b').count(), 0);
  await B.page.getByRole('textbox', { name: 'Message' }).fill('On my way');
  await B.page.getByRole('button', { name: 'Send' }).click();
  await A.page.locator('.msg .body', { hasText: 'On my way' }).waitFor({ timeout: 20000 });
  await shoot(B.page, '08-game-chat');
  await B.page.reload();
  await B.page.locator('#board-mount').waitFor();
  await B.page.getByRole('button', { name: /^Chat/ }).click();
  await B.page.locator('.msg .body', { hasText: 'Laramie' }).waitFor();
  await B.page.locator('.msg .body', { hasText: 'On my way' }).waitFor();
  console.log('chat live and persistent');

  // The 500 code point limit: 501 characters disables Send.
  await B.page.getByRole('textbox', { name: 'Message' }).fill('x'.repeat(501));
  assert.equal(await B.page.getByRole('button', { name: 'Send' }).isDisabled(), true);
  assert.match(await B.page.locator('.chat .count .n').textContent(), /501 \/ 500/);
  await B.page.getByRole('textbox', { name: 'Message' }).fill('');
  await B.page.getByRole('button', { name: 'Close' }).click();
  await shoot(A.page, '09-game-frame-A');
  await B.page.locator('.chat').waitFor({ state: 'detached' });
  await shoot(B.page, '10-game-frame');

  // Inbox with two games: A's turn first, and a lobby that is still gathering players.
  const mk = await A.ctx.request.post(`${BASE}/api/games`, { data: { title: 'Sierra Cutoff', seatCount: 4 }, headers: { origin: BASE } });
  assert.equal(mk.status(), 201);
  await A.page.goto('/');
  await A.page.getByRole('heading', { name: 'Your turn' }).waitFor();
  await A.page.getByRole('heading', { name: 'Waiting' }).waitFor();
  await shoot(A.page, '11-inbox');
  await B.page.goto('/');
  await B.page.getByRole('link', { name: /Pacific Extension/ }).waitFor();
  console.log('inbox groups render');

  // Host controls: rotate invalidates the old link; start fills seats with AI.
  await A.page.getByRole('link', { name: /Sierra Cutoff/ }).click();
  await A.page.getByRole('heading', { name: 'Sierra Cutoff' }).waitFor();
  await A.page.getByRole('button', { name: 'New link' }).click();
  await A.page.getByLabel('Lobby link').waitFor();
  await A.page.getByRole('button', { name: /fill 3 seats with AI/ }).click();
  await A.page.locator('#board-mount').waitFor();
  console.log('host start with AI fill works');

  assert.deepEqual(errors, [], `browser errors:\n${errors.join('\n')}`);
  console.log('e2e passed; screenshots in', outDir);
} catch (e) {
  console.error(e);
  for (const [k, pg] of Object.entries(pages)) { try { await pg.screenshot({ path: path.join(outDir, `FAIL-${k}.png`) }); console.error(`${k} url ${pg.url()}`); } catch { /* page gone */ } }
  if (errors.length) console.error('browser errors:', errors);
  for (const p of procs) console.error('--- process log tail ---\n', p.getLog().slice(-1500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  cleanup();
}
