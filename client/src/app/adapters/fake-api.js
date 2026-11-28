import { ApiError } from '../ports.js';

/**
 * In-memory fake of the Api and Live ports, for tests. It follows the server's documented behaviour:
 * seat 0 for the creator, auto-start when full, one reusable lobby token, message ids from 1, cursors exclusive.
 * `as(userId)` returns an Api acting as that user; `emitUpdated` / `emitChat` push to live subscribers.
 */
export function createFakeBackend() {
  let n = 0;
  const users = new Map();      // username -> {id, username, displayName, password}
  const games = new Map();      // id -> game record
  const tokens = new Map();     // token -> gameId
  const subs = new Map();       // gameId -> Set<handlers>
  const next = (p) => `${p}${++n}`;

  const view = (g, userId) => ({
    id: g.id, title: g.title, hostId: g.hostId, status: g.status, rulesVersion: 'fake-v1', state: { totals: g.seats.map(() => 0) },
    scores: null, seats: g.seats.map((s) => ({ ...s })), yourSeat: g.seats.findIndex((s) => s.userId === userId) < 0 ? null : g.seats.findIndex((s) => s.userId === userId),
    currentSeat: g.status === 'active' ? 0 : null, expectedTurn: g.status === 'active' ? 1 : null, round: g.status === 'active' ? 1 : null,
    deadline: null, revision: g.revision, lastActivity: g.lastActivity, lobbyOpen: !!g.token,
  });
  const maybeStart = (g) => {
    if (g.status === 'waiting' && g.seats.every((s) => s.kind === 'ai' || s.userId)) { g.status = 'active'; g.token = null; }
    g.revision++;
  };
  const emit = (gameId, fn) => { for (const h of subs.get(gameId) ?? []) fn(h); };

  function api(userId) {
    const need = () => { if (!userId) throw new ApiError(401, 'unauthenticated', 'Sign in first'); return users.get(userId); };
    const mine = (id) => { const g = games.get(id); if (!g || !g.seats.some((s) => s.userId === userId)) throw new ApiError(404, 'not_found', 'Not found'); return g; };
    const host = (id) => { const g = mine(id); if (g.hostId !== userId) throw new ApiError(403, 'forbidden', 'Only the host can do that'); return g; };
    return {
      async me() { return userId ? { id: userId, username: users.get(userId).username, displayName: users.get(userId).displayName } : null; },
      async register({ username, displayName, password }) {
        if (password.length < 12) throw new ApiError(400, 'invalid_request', 'Password must be at least 12 characters');
        if (users.has(username)) throw new ApiError(409, 'username_taken', 'That username is taken');
        const u = { id: next('u'), username, displayName, password }; users.set(username, u); users.set(u.id, u);
        return { id: u.id, username, displayName };
      },
      async login({ username, password }) {
        const u = users.get(username);
        if (!u || u.password !== password) throw new ApiError(401, 'invalid_credentials', 'Wrong username or password');
        return { id: u.id, username, displayName: u.displayName };
      },
      async logout() {},
      async listGames() {
        need();
        return [...games.values()].filter((g) => g.seats.some((s) => s.userId === userId)).map((g) => ({
          id: g.id, title: g.title, status: g.status, currentSeat: g.status === 'active' ? 0 : null,
          yourSeat: g.seats.findIndex((s) => s.userId === userId), lastActivity: g.lastActivity }));
      },
      async createGame({ title, seatCount, aiSeats = [] }) {
        const me = need();
        const g = { id: next('g'), title, hostId: userId, status: 'waiting', revision: 1, lastActivity: Date.now(), token: next('tok'), messages: [],
          seats: Array.from({ length: seatCount }, (_, seat) => ({ seat, kind: 'human', userId: null, aiLevel: null, status: 'vacant', missedTurns: 0, reclaimPending: false })) };
        g.seats[0].userId = me.id; g.seats[0].status = 'present';
        for (const a of aiSeats) Object.assign(g.seats[a.seat], { kind: 'ai', aiLevel: a.level ?? 'standard', status: 'ai' });
        games.set(g.id, g); tokens.set(g.token, g.id); maybeStart(g);
        return { game: view(g, userId), inviteUrl: g.token ? `http://fake.test/join/${g.token}` : null };
      },
      async getLobby(token) {
        const g = games.get(tokens.get(token));
        if (!g || g.token !== token) throw new ApiError(404, 'not_found', 'Not found');
        return { gameId: g.id, title: g.title, openSeats: g.seats.filter((s) => s.kind === 'human' && !s.userId).length, seatCount: g.seats.length };
      },
      async claimLobby(token) {
        const me = need();
        const g = games.get(tokens.get(token));
        if (!g || g.token !== token) throw new ApiError(409, 'lobby_closed', 'This lobby link is no longer available');
        if (g.seats.some((s) => s.userId === me.id)) throw new ApiError(409, 'already_seated', 'You already have a seat');
        const s = g.seats.find((x) => x.kind === 'human' && !x.userId);
        if (!s) throw new ApiError(409, 'lobby_full', 'No seats left');
        s.userId = me.id; s.status = 'present'; maybeStart(g);
        return view(g, userId);
      },
      async rotateLobby(id) { const g = host(id); tokens.delete(g.token); g.token = next('tok'); tokens.set(g.token, g.id); g.revision++; return { game: view(g, userId), inviteUrl: `http://fake.test/join/${g.token}` }; },
      async closeLobby(id) { const g = host(id); tokens.delete(g.token); g.token = null; g.revision++; return view(g, userId); },
      async startGame(id, { fillWithAi } = {}) {
        const g = host(id);
        if (g.status !== 'waiting') throw new ApiError(409, 'not_waiting', 'Game already started');
        const open = g.seats.filter((s) => s.kind === 'human' && !s.userId);
        if (open.length && !fillWithAi) throw new ApiError(409, 'seats_open', 'Seats are still open');
        for (const s of open) Object.assign(s, { kind: 'ai', aiLevel: 'standard', status: 'ai' });
        maybeStart(g); emit(id, (h) => h.onUpdated?.({ revision: g.revision, latestTurn: 0 }));
        return view(g, userId);
      },
      async getGame(id) { return view(mine(id), userId); },
      async poll(id, { since, sinceId }) {
        const g = mine(id);
        return { view: view(g, userId), turns: [], hasMoreTurns: false, messages: g.messages.filter((m) => m.id > sinceId).slice(0, 100), hasMoreMessages: g.messages.filter((m) => m.id > sinceId).length > 100 };
      },
      async sendMessage(id, text) {
        const g = mine(id);
        if (![...text].length || [...text].length > 500) throw new ApiError(400, 'invalid_request', 'Messages are 1 to 500 characters');
        const m = { id: g.messages.length + 1, seat: g.seats.findIndex((s) => s.userId === userId), userId, text, sentAt: Date.now() };
        g.messages.push(m); g.revision++;
        emit(id, (h) => h.onChat?.(m, g.revision));
        return m;
      },
    };
  }

  const live = {
    subscribe(gameId, h) {
      if (!subs.has(gameId)) subs.set(gameId, new Set());
      subs.get(gameId).add(h);
      queueMicrotask(() => h.onStatus?.('open'));
      return () => subs.get(gameId)?.delete(h);
    },
  };
  return {
    as: api,
    live,
    games,
    /** Drop every live subscriber's socket, as if the network went away. */
    dropLive(gameId) { for (const h of subs.get(gameId) ?? []) h.onStatus?.('closed'); },
    pushMessage(gameId, m) { emit(gameId, (h) => h.onChat?.(m, 0)); },
    /** Append a stored message without telling live subscribers (a missed frame). */
    storeSilently(gameId, text, userId) { const g = games.get(gameId); const m = { id: g.messages.length + 1, seat: 0, userId, text, sentAt: Date.now() }; g.messages.push(m); return m; },
  };
}
