// End-to-end: real server (wrangler dev of server/) + Vite dev server + browser contexts on the system Chrome.
// Usage: node test/e2e.mjs <screenshot-dir>      captures every step at 390x844 and 1440x900
//        node test/e2e.mjs --no-captures         the same run without screenshots, for a fast check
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
const args = process.argv.slice(2);
const NO_CAPTURES = args.includes('--no-captures') || process.env.WB_E2E_NO_CAPTURES === '1';
const outArg = args.find((a) => !a.startsWith('--'));
if (!outArg && !NO_CAPTURES) { console.error('usage: node test/e2e.mjs <screenshot-dir> | --no-captures'); process.exit(2); }
const outDir = outArg ? path.resolve(outArg) : null;
if (outDir) mkdirSync(outDir, { recursive: true });

const SERVER_PORT = process.env.WB_SERVER_PORT ?? '8791';
const CLIENT_PORT = process.env.WB_CLIENT_PORT ?? '5191';
const BASE = `http://localhost:${CLIENT_PORT}`;
const CHROME = process.env.WB_CHROME ?? '/usr/bin/google-chrome';
const PASSWORD = 'a long enough password';
const run = Math.random().toString(36).slice(2, 7);

const procs = [];
const state = mkdtempSync(path.join(tmpdir(), 'wb-e2e-'));
function start(cmd, args, cwd, env = {}) {
  const p = spawn(cmd, args, { cwd, detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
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
const hasBoard = (page) => page.evaluate(() => !!window.__westboundBoard).catch(() => false);
/** both viewport sizes of the same moment (the page is resized between them) */
async function shoot(page, name) {
  if (NO_CAPTURES) return;
  const keep = page.viewportSize();
  const board = await hasBoard(page);
  for (const [label, size] of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(board ? 2500 : 750);   // let entrance animations settle and the board redraw at the new size
    await page.screenshot({ path: path.join(outDir, `${name}-${label}.png`) });
  }
  await page.setViewportSize(keep);
}
/** one capture at the page's own size */
async function shootOne(page, name) {
  if (NO_CAPTURES) return;
  const { width, height } = page.viewportSize();
  await page.screenshot({ path: path.join(outDir, `${name}-${width}x${height}.png`) });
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

// Money on screen is always a round multiple of $10,000 (or $0).
const ROUND_MONEY = /^[+-]?\$(0|(\d{1,3},)*\d{0,2}0,000)$/;
const moneyIn = (text) => text.match(/[+-]?\$[\d,]+/g) ?? [];

/** wait until the play layer is planning this seat's turn and the board has settled */
async function waitPlanning(page) {
  await page.waitForFunction(() => window.__westboundPlay?.mode === 'plan', null, { timeout: 120000 });
  await page.getByRole('button', { name: /Lay Track/ }).waitFor();
  await page.waitForTimeout(1800);   // the camera flies to your crews
}
/** wait for a condition, skipping any replay on the way (only the replay under test plays out in full) */
async function skipping(page, until, what, ms = 180000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await until()) return;
    const skip = page.getByRole('button', { name: 'Skip the replay' });
    if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => { /* the replay just ended */ });
    await page.waitForTimeout(400);
  }
  throw new Error(`timed out waiting for ${what}`);
}
/** tap the board where a node, crew or segment sits */
async function tapBoard(page, target) {
  const p = await page.evaluate((t) => window.__westboundBoard.screenPoint(t), target);
  assert.ok(p, `on screen: ${JSON.stringify(target)}`);
  const box = await page.locator('.board-canvas canvas').boundingBox();
  await page.mouse.click(box.x + p.x, box.y + p.y);
}
/** tap a segment this crew may build, choosing one in open view (not under the top line or the cards) */
async function tapBuild(page, crewId) {
  await page.waitForTimeout(1500);   // selecting the crew flies the camera to it
  const pick = await page.evaluate((c) => {
    const o = window.__westboundPlay.options(), canvas = document.querySelector('.board-canvas canvas').getBoundingClientRect();
    for (const edgeId of o.crews[c].builds) {
      const p = window.__westboundBoard.screenPoint({ edgeId });
      if (!p) continue;
      const x = canvas.left + p.x, y = canvas.top + p.y;
      if (y < 150 || y > innerHeight - 280 || x < 20 || x > innerWidth - 20) continue;
      if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS') continue;
      return { edgeId, x, y };
    }
    return null;
  }, crewId);
  assert.ok(pick, 'a buildable segment in open view');
  await page.mouse.click(pick.x, pick.y);
  await page.waitForFunction((id) => window.__westboundPlay.pending?.edgeId?.split('#')[0] === id.split('#')[0], pick.edgeId);
  return pick.edgeId;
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


  // ---- Turns ---------------------------------------------------------------------------------------------------------
  // A plays turn 1 of Pacific Extension: tap a crew, tap a segment, see the pencil sketch and its cost on an action
  // card, confirm (it inks in), ship a contract from the tray, and end the turn.
  await A.page.goto('/');
  await A.page.getByRole('link', { name: /Pacific Extension/ }).click();
  const gamePath = new URL(A.page.url()).pathname;
  await waitPlanning(A.page);
  assert.match(await A.page.locator('.cashbtn .num').textContent(), ROUND_MONEY, 'cash in the top line is round money');
  await tapBoard(A.page, { crew: [0, 0] });
  await A.page.waitForFunction(() => window.__westboundPlay.options()?.selected === 0);
  await A.page.locator('.hint-chip').waitFor();
  await shoot(A.page, '12-planning-crew');
  await tapBuild(A.page, 0);
  const card = A.page.getByRole('dialog', { name: 'Action' });
  await card.waitFor();
  assert.match(await card.textContent(), /Lay track/);
  for (const m of moneyIn(await card.textContent())) assert.match(m, ROUND_MONEY, `money on the action card: ${m}`);
  await shoot(A.page, '13-planning-sketch');
  await card.getByRole('button', { name: 'Confirm' }).click();
  await A.page.locator('.draftbar', { hasText: '1 action left' }).waitFor();
  await A.page.getByRole('button', { name: /Ship Freight/ }).click();
  const tray = A.page.getByRole('dialog', { name: 'Open contracts' });
  await tray.waitFor();
  await tray.locator('.c-ready .c-main').first().click();
  await A.page.waitForTimeout(1500);   // the camera flies to the route
  for (const m of moneyIn(await tray.textContent())) assert.match(m, ROUND_MONEY, `money in the tray: ${m}`);
  await shoot(A.page, '14-contracts-tray');
  await tray.locator('.c-ready').first().getByRole('button', { name: 'Ship', exact: true }).click();
  await card.waitFor();
  assert.match(await card.textContent(), /Ship freight[\s\S]*Payout/);
  await shoot(A.page, '15-action-card');
  await card.getByRole('button', { name: 'Confirm' }).click();
  await A.page.locator('.draftbar', { hasText: 'No actions left' }).waitFor();
  assert.equal(await A.page.evaluate(() => window.__westboundPlay.draft.length), 2);
  await A.page.getByRole('button', { name: 'End turn' }).click();
  await A.page.locator('.wait', { hasText: 'Bob' }).waitFor({ timeout: 60000 });
  console.log('A drafted a build and a shipment and ended the turn');

  // B opens the game and watches A's turn replay (phone, and a desktop browser signed in as B), then reads the
  // "since your last turn" sheet.
  const Bd = await browser.newContext({ viewport: SIZES[1][1], deviceScaleFactor: 1, baseURL: BASE, storageState: await B.ctx.storageState() });
  const BdPage = await Bd.newPage();
  BdPage.on('pageerror', (e) => errors.push(`Bd: ${e.message}`));
  pages.Bd = BdPage;
  await BdPage.goto(gamePath);
  await B.page.goto('/');
  await B.page.getByRole('link', { name: /Pacific Extension/ }).click();
  for (const pg of [B.page, BdPage]) await pg.locator('.banner', { hasText: 'Replaying' }).waitFor({ timeout: 90000 });
  await Promise.all([B.page.waitForTimeout(2500), BdPage.waitForTimeout(2500)]);
  await shootOne(B.page, '16-replay');
  await shootOne(BdPage, '16-replay');
  assert.ok(await B.page.getByRole('button', { name: 'Skip the replay' }).isVisible(), 'skip is always offered');
  // The desktop watcher skips (skip settles the board at once); the phone watcher plays the replay out. Headless Chrome
  // renders through software GL, where the board clock (capped at 50 ms a frame) runs well behind real time.
  await BdPage.getByRole('button', { name: 'Skip the replay' }).click();
  for (const pg of [BdPage, B.page]) {
    await pg.locator('.banner').waitFor({ state: 'hidden', timeout: 300000 });
    await pg.locator('.since .since-list', { hasText: 'Ann laid track' }).waitFor();
    await pg.locator('.since .since-list', { hasText: 'Ann shipped' }).waitFor();
  }
  await waitPlanning(B.page);
  await shootOne(B.page, '17-turn-summary');
  await waitPlanning(BdPage);
  await shootOne(BdPage, '17-turn-summary');
  await Bd.close();
  delete pages.Bd;
  console.log('B saw the replay and the turn summary');

  // B drafts a build and reloads: the draft is kept, and the replay is not shown again (it was acknowledged).
  await B.page.getByRole('button', { name: 'Got it' }).click();
  await tapBoard(B.page, { crew: [1, 0] });
  await B.page.waitForFunction(() => window.__westboundPlay.options()?.selected === 0);
  await tapBuild(B.page, 0);
  await B.page.getByRole('dialog', { name: 'Action' }).getByRole('button', { name: 'Confirm' }).click();
  await B.page.locator('.draftbar', { hasText: '1 action left' }).waitFor();
  const drafted = await B.page.evaluate(() => window.__westboundPlay.draft);
  // This tab stops hearing live updates from here on, so it learns the game moved only when it tries to send.
  await B.page.routeWebSocket(/\/ws\/games\//, () => { /* mocked: open, but silent */ });
  await B.page.reload();
  await waitPlanning(B.page);
  assert.deepEqual(await B.page.evaluate(() => window.__westboundPlay.draft), drafted, 'the draft survives a reload');
  await B.page.locator('.draftbar', { hasText: '1 action left' }).waitFor();
  assert.equal(await B.page.locator('.banner').isVisible(), false, 'no replay after it was acknowledged');
  console.log('a reload kept the draft');

  // B's second tab loads the same draft and sends it; the AI plays turn 3, A passes turn 4, and turn 5 is B's again.
  const B2 = await B.ctx.newPage();
  B2.on('pageerror', (e) => errors.push(`B2: ${e.message}`));
  pages.B2 = B2;
  await B2.goto(gamePath);
  await waitPlanning(B2);
  assert.deepEqual(await B2.evaluate(() => window.__westboundPlay.draft), drafted, 'the second tab picks up the draft');
  await B2.getByRole('button', { name: 'End turn' }).click();
  await skipping(A.page, () => A.page.evaluate(() => window.__westboundPlay.mode === 'plan'), 'A to plan turn 4');
  await A.page.getByRole('button', { name: 'Pass' }).click();
  await skipping(B2, () => B2.evaluate(() => window.__westboundPlay.mode === 'plan' && window.__westboundPlay.draft.length === 0), 'the second tab to plan turn 5');
  await B2.close();
  delete pages.B2;

  // The first tab still holds the old draft. Sending it is refused (the game moved); it refreshes, replays what
  // happened, and drops the draft because its segment is now taken.
  await B.page.getByRole('button', { name: 'End turn' }).click();
  await skipping(B.page, () => B.page.getByRole('alert').filter({ hasText: 'The game moved on' }).isVisible(), 'the moved-on notice');
  assert.match(await B.page.getByRole('alert').filter({ hasText: 'The game moved on' }).textContent(), /no longer fits and was cleared/);
  await waitPlanning(B.page);
  assert.equal(await B.page.evaluate(() => window.__westboundPlay.draft.length), 0);
  console.log('a stale draft was refused, replayed and cleared');

  // Standings: every seat by name, every amount round money.
  await B.page.getByRole('button', { name: 'Standings' }).click();
  const standings = B.page.getByRole('dialog', { name: 'Standings' });
  await standings.waitFor();
  const st = await standings.innerText();   // innerText keeps the row breaks between amounts
  for (const who of ['Ann', 'Bob (you)', 'AI seat 3']) assert.ok(st.includes(who), `standings list ${who}`);
  const amounts = moneyIn(st);
  assert.ok(amounts.length >= 12, 'totals and components');
  for (const m of amounts) assert.match(m, ROUND_MONEY, `standings money: ${m}`);
  await shoot(B.page, '18-standings');
  await standings.getByRole('button', { name: 'Close' }).click();
  console.log('standings read');

  assert.deepEqual(errors, [], `browser errors:\n${errors.join('\n')}`);
  console.log(NO_CAPTURES ? 'e2e passed (no captures)' : `e2e passed; screenshots in ${outDir}`);
} catch (e) {
  console.error(e);
  for (const [k, pg] of Object.entries(pages)) { try { if (outDir) await pg.screenshot({ path: path.join(outDir, `FAIL-${k}.png`) }); console.error(`${k} url ${pg.url()}`); } catch { /* page gone */ } }
  if (errors.length) console.error('browser errors:', errors);
  for (const p of procs) console.error('--- process log tail ---\n', p.getLog().slice(-1500));
  process.exitCode = 1;
} finally {
  await browser?.close();
  cleanup();
}
