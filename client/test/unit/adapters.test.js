import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpApi } from '../../src/app/adapters/http-api.js';
import { createWsLive } from '../../src/app/adapters/ws-live.js';
import { ApiError } from '../../src/app/ports.js';

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('http adapter: sends JSON with the cookie session and unwraps responses', async () => {
  const calls = [];
  const api = createHttpApi({ fetchImpl: async (url, init) => { calls.push([url, init]); return reply(200, { games: [{ id: 'g' }], game: { id: 'g' }, message: { id: 1 }, user: { id: 'u' } }); } });
  assert.deepEqual(await api.listGames(), [{ id: 'g' }]);
  assert.equal((await api.sendMessage('g', 'hi')).id, 1);
  const polled = await api.poll('g', { since: 2, sinceId: 7 });
  assert.deepEqual(polled.view, { id: 'g' }, 'the server names the view `game`; the port calls it `view`');
  await api.startGame('g', { fillWithAi: true });
  await api.closeLobby('g');
  assert.equal(calls[0][1].credentials, 'same-origin');
  assert.equal(calls[1][0], '/api/games/g/messages');
  assert.equal(calls[1][1].body, JSON.stringify({ text: 'hi' }));
  assert.equal(calls[2][0], '/api/games/g/poll?since=2&sinceId=7');
  assert.equal(calls[3][1].body, JSON.stringify({ fillWithAi: true }));
  assert.equal(calls[4][1].method, 'DELETE');
});

test('http adapter: errors carry status and code; me() is null when signed out', async () => {
  const api = createHttpApi({ fetchImpl: async (url) => (url === '/api/me' ? reply(401, { code: 'unauthenticated', error: 'no' }) : reply(409, { code: 'lobby_closed', error: 'closed' })) });
  assert.equal(await api.me(), null);
  await assert.rejects(api.claimLobby('t'), (e) => e instanceof ApiError && e.status === 409 && e.code === 'lobby_closed' && e.message === 'closed');
  const down = createHttpApi({ fetchImpl: async () => { throw new TypeError('x'); } });
  await assert.rejects(down.listGames(), { code: 'network' });
});

class FakeSocket {
  static all = [];
  constructor(url) { this.url = url; this.sent = []; FakeSocket.all.push(this); }
  send(d) { this.sent.push(d); }
  close() { this.onclose?.(); }
}

test('ws adapter: maps frames, ignores pong and junk, reconnects after a close, stops on unsubscribe', () => {
  FakeSocket.all = [];
  const timeouts = [];
  const live = createWsLive({ WebSocketImpl: FakeSocket, location: { protocol: 'https:', host: 'x.test' }, setTimeoutImpl: (fn, ms) => timeouts.push([fn, ms]) });
  const got = [];
  const off = live.subscribe('g1', { onStatus: (s) => got.push(s), onReady: (f) => got.push(f.type), onUpdated: (f) => got.push(f.type), onChat: (m) => got.push(m.id) });
  const s = FakeSocket.all[0];
  assert.equal(s.url, 'wss://x.test/ws/games/g1');
  s.onopen();
  s.onmessage({ data: 'pong' }); s.onmessage({ data: 'not json' });
  s.onmessage({ data: JSON.stringify({ type: 'game.ready' }) });
  s.onmessage({ data: JSON.stringify({ type: 'game.updated' }) });
  s.onmessage({ data: JSON.stringify({ type: 'chat.message', message: { id: 4 } }) });
  s.onclose();
  assert.deepEqual(got, ['open', 'game.ready', 'game.updated', 4, 'closed']);
  assert.equal(timeouts.length, 1);
  timeouts[0][0]();
  assert.equal(FakeSocket.all.length, 2, 'reconnected');
  off();
  FakeSocket.all[1].onclose?.();
  assert.equal(timeouts.length, 1, 'no reconnect after unsubscribe');
});

test('http adapter: snapshot, turn submission and replay acknowledgement', async () => {
  const calls = [];
  const api = createHttpApi({ fetchImpl: async (url, init) => { calls.push([url, init]); return reply(200, { game: { id: 'g', revision: 3 }, turn: 2, rulesVersion: 'v', state: { round: 0 } }); } });
  assert.deepEqual(await api.snapshot('g', 2), { game: { id: 'g', revision: 3 }, turn: 2, rulesVersion: 'v', state: { round: 0 } });
  const turn = { expectedTurn: 4, actions: [{ type: 'issueBond' }], requestId: 'r-1', rulesVersion: 'v' };
  assert.deepEqual(await api.submitTurn('g', turn), { id: 'g', revision: 3 });
  assert.deepEqual(await api.replayAck('g', 3), { id: 'g', revision: 3 });
  assert.equal(calls[0][0], '/api/games/g/snapshot?turn=2');
  assert.deepEqual([calls[1][0], calls[1][1].method, JSON.parse(calls[1][1].body)], ['/api/games/g/turns', 'POST', turn]);
  assert.deepEqual([calls[2][0], calls[2][1].method, JSON.parse(calls[2][1].body)], ['/api/games/g/replay-ack', 'POST', { turn: 3 }]);
});

test('fake backend: names, real engine turns, stale turns, idempotent requests and a monotonic replay cursor', async () => {
  const { createFakeBackend } = await import('../../src/app/adapters/fake-api.js');
  const { legalActions, RULES_VERSION } = await import('../../src/app/engine.js');
  const be = createFakeBackend();
  const ann = await be.as(null).register({ username: 'ann', displayName: 'Ann', password: 'correct horse battery' });
  const bob = await be.as(null).register({ username: 'bob', displayName: 'Bob', password: 'correct horse battery' });
  const A = be.as(ann.id), B = be.as(bob.id);
  const { game, inviteUrl } = await A.createGame({ title: 'T', seatCount: 2 });
  await B.claimLobby(inviteUrl.split('/').at(-1));
  let v = await A.getGame(game.id);
  assert.deepEqual(v.seats.map((s) => s.displayName), ['Ann', 'Bob']);
  const [first, second] = v.currentSeat === 0 ? [A, B] : [B, A];
  v = await first.getGame(game.id);
  const build = legalActions(v.state, v.currentSeat).find((a) => a.type === 'build');
  const sent = { expectedTurn: v.expectedTurn, actions: [build], requestId: 'r1', rulesVersion: RULES_VERSION };
  const after = await first.submitTurn(game.id, sent);
  assert.equal(after.expectedTurn, 2);
  assert.deepEqual(await first.submitTurn(game.id, sent), after, 'a repeated request returns the committed view');
  await assert.rejects(second.submitTurn(game.id, { ...sent, requestId: 'r2' }), { status: 409, code: 'stale_turn' });
  const polled = await second.poll(game.id, { since: 0, sinceId: 0 });
  assert.deepEqual(polled.turns.map((t) => [t.turn, t.kind]), [[1, 'human']]);
  assert.equal((await second.snapshot(game.id, 0)).state.turn, 0);
  assert.equal((await second.snapshot(game.id, 1)).state.turn, 1);
  const seat = (await second.getGame(game.id)).yourSeat;
  assert.equal((await second.replayAck(game.id, 1)).seats[seat].replayCursor, 1);
  assert.equal((await second.replayAck(game.id, 0)).seats[seat].replayCursor, 1);
  await assert.rejects(second.replayAck(game.id, 9), { status: 400 });
});
