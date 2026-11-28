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
