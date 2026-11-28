import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBackend } from '../../src/app/adapters/fake-api.js';
import { createGameFeed } from '../../src/app/feed.js';
import { matchRoute } from '../../src/app/router.js';
import { groupGames } from '../../src/app/ui/screens.js';
import { seasonOf, cashOf, localInvite } from '../../src/app/ui/game.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const fakeTimers = () => {
  const jobs = new Map(); let n = 0;
  return { setInterval: (fn, ms) => { jobs.set(++n, { fn, ms }); return n; }, clearInterval: (id) => jobs.delete(id), jobs, fire() { for (const j of [...jobs.values()]) j.fn(); } };
};

async function twoPlayers() {
  const be = createFakeBackend();
  const a = be.as(null), regA = await a.register({ username: 'ann', displayName: 'Ann', password: 'correct horse battery' });
  const apiA = be.as(regA.id);
  const regB = await a.register({ username: 'bob', displayName: 'Bob', password: 'correct horse battery' });
  const apiB = be.as(regB.id);
  return { be, apiA, apiB, regA, regB };
}

test('fake: creator sits at seat 0, link claims next seat, full game auto-starts', async () => {
  const { apiA, apiB } = await twoPlayers();
  const { game, inviteUrl } = await apiA.createGame({ title: 'T', seatCount: 3, aiSeats: [{ seat: 2 }] });
  assert.equal(game.status, 'waiting');
  assert.equal(game.yourSeat, 0);
  const token = inviteUrl.split('/join/')[1];
  assert.deepEqual(await apiB.getLobby(token), { gameId: game.id, title: 'T', openSeats: 1, seatCount: 3 });
  const joined = await apiB.claimLobby(token);
  assert.equal(joined.status, 'active');
  assert.equal(joined.yourSeat, 1);
  await assert.rejects(apiB.claimLobby(token), { status: 409 });
});

test('feed: chat is deduplicated by id between the live frame, the send echo and polling', async () => {
  const { be, apiA, apiB } = await twoPlayers();
  const { game, inviteUrl } = await apiA.createGame({ title: 'T', seatCount: 2 });
  await apiB.claimLobby(inviteUrl.split('/join/')[1]);
  const feed = createGameFeed({ api: apiB, live: be.live, gameId: game.id, timers: fakeTimers() });
  await feed.start();
  await apiA.sendMessage(game.id, 'hello <b>there</b>');
  await tick();
  assert.equal(feed.state.messages.length, 1);
  await feed.poll();
  assert.equal(feed.state.messages.length, 1);
  await feed.send('reply');
  await feed.poll();
  assert.deepEqual(feed.state.messages.map((m) => m.text), ['hello <b>there</b>', 'reply']);
  feed.stop();
});

test('feed: a missed live frame is filled by cursor polling, and the 30 second fallback runs only while disconnected', async () => {
  const { be, apiA, apiB } = await twoPlayers();
  const { game, inviteUrl } = await apiA.createGame({ title: 'T', seatCount: 2 });
  await apiB.claimLobby(inviteUrl.split('/join/')[1]);
  const timers = fakeTimers();
  const feed = createGameFeed({ api: apiB, live: be.live, gameId: game.id, pollMs: 30000, timers });
  await feed.start(); await tick();
  assert.equal(feed.state.live, true);
  assert.equal(timers.jobs.size, 0, 'no polling timer while the socket is up');
  be.dropLive(game.id);
  assert.equal(feed.state.live, false);
  assert.equal([...timers.jobs.values()][0].ms, 30000);
  be.storeSilently(game.id, 'missed one', apiA && (await apiA.me()).id);
  timers.fire(); await tick(); await tick();
  assert.deepEqual(feed.state.messages.map((m) => m.text), ['missed one']);
  // a live frame that skips an id triggers a poll that fills the gap
  be.storeSilently(game.id, 'two', (await apiA.me()).id);
  const third = be.storeSilently(game.id, 'three', (await apiA.me()).id);
  be.pushMessage(game.id, third);
  await tick(); await tick();
  assert.deepEqual(feed.state.messages.map((m) => m.id), [1, 2, 3]);
  feed.stop();
});

test('feed: an older view never replaces a newer one', async () => {
  const { be, apiA } = await twoPlayers();
  const { game } = await apiA.createGame({ title: 'T', seatCount: 2 });
  const feed = createGameFeed({ api: apiA, live: be.live, gameId: game.id, timers: fakeTimers() });
  await feed.start();
  const rev = feed.state.view.revision;
  const stale = { ...feed.state.view, revision: rev - 1, title: 'old' };
  const orig = apiA.poll; apiA.poll = async () => ({ view: stale, turns: [], hasMoreTurns: false, messages: [], hasMoreMessages: false });
  await feed.poll();
  assert.equal(feed.state.view.title, 'T');
  apiA.poll = orig; feed.stop();
});

test('router: matches the four routes and decodes params', () => {
  assert.deepEqual(matchRoute('/'), { name: 'inbox', params: {} });
  assert.deepEqual(matchRoute('/new'), { name: 'new', params: {} });
  assert.deepEqual(matchRoute('/games/abc-123'), { name: 'game', params: { id: 'abc-123' } });
  assert.deepEqual(matchRoute('/join/Tok_en-9'), { name: 'join', params: { token: 'Tok_en-9' } });
  assert.equal(matchRoute('/nope/x').name, 'notfound');
});

test('inbox: your turn first, then waiting, then finished', () => {
  const g = groupGames([
    { id: 'a', status: 'completed', currentSeat: null, yourSeat: 0, lastActivity: 5 },
    { id: 'b', status: 'active', currentSeat: 1, yourSeat: 0, lastActivity: 4 },
    { id: 'c', status: 'active', currentSeat: 0, yourSeat: 0, lastActivity: 3 },
    { id: 'd', status: 'waiting', currentSeat: null, yourSeat: 0, lastActivity: 2 },
  ]);
  assert.deepEqual(g.mine.map((x) => x.id), ['c']);
  assert.deepEqual(g.waiting.map((x) => x.id), ['b', 'd']);
  assert.deepEqual(g.done.map((x) => x.id), ['a']);
});

test('game helpers: season, cash and invite rebasing', () => {
  assert.deepEqual(seasonOf({ round: 6, state: {} }), { season: 'Summer', year: 1866 });
  assert.deepEqual(seasonOf({ round: 1, state: { season: 'winter', year: 1870 } }), { season: 'Winter', year: 1870 });
  assert.equal(cashOf({ state: { cash: [10, 20] } }, 1), 20);
  assert.equal(cashOf({ state: { totals: [1] } }, 0), null);
  assert.equal(localInvite('http://localhost:8787/join/abc', { origin: 'http://localhost:5173' }), 'http://localhost:5173/join/abc');
});
