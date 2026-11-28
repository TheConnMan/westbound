import { ApiError } from '../ports.js';
import { activeSeat, applyTurn, createGame, RULES_VERSION, RuleError } from '../engine.js';

/**
 * In-memory fake of the Api and Live ports, for tests. It follows the server's documented behaviour:
 * seat 0 for the creator, auto-start when full, one reusable lobby token, message ids from 1, cursors exclusive.
 * `as(userId)` returns an Api acting as that user; `emitUpdated` / `emitChat` push to live subscribers.
 * Started games run the real rules engine (seed 1); AI seats pass. Turns are numbered from 1; snapshot 0 is the opening.
 */
export function createFakeBackend() {
  let n = 0;
  const users = new Map();      // username -> {id, username, displayName, password}
  const games = new Map();      // id -> game record
  const tokens = new Map();     // token -> gameId
  const subs = new Map();       // gameId -> Set<handlers>
  const next = (p) => `${p}${++n}`;

  const view = (g, userId) => {
    const you = g.seats.findIndex((s) => s.userId === userId);
    const current = g.status === 'active' ? activeSeat(g.state) : null;
    return {
      id: g.id, title: g.title, hostId: g.hostId, status: g.status, rulesVersion: RULES_VERSION, state: g.state,
      scores: null, seats: g.seats.map((s) => ({ ...s, displayName: s.userId ? users.get(s.userId).displayName : null, replayCursor: g.cursors[s.seat] ?? 0 })),
      yourSeat: you < 0 ? null : you,
      currentSeat: current, expectedTurn: current == null ? null : g.turns.length + 1, round: current == null ? null : g.state.round + 1,
      deadline: null, revision: g.revision, lastActivity: g.lastActivity, lobbyOpen: !!g.token,
    };
  };
  const play = (g, seat, kind, actions) => {
    const r = applyTurn(g.state, seat, actions, g.turns.length + 1);
    g.turns.push({ turn: g.turns.length + 1, round: g.state.round + 1, seat, kind, actions, seed: g.turns.length + 1, events: r.events, completedAt: Date.now() });
    g.state = r.state; g.snapshots.push(r.state);
    if (g.state.finished) g.status = 'completed';
  };
  const runAi = (g) => { while (g.status === 'active' && g.seats[activeSeat(g.state)].kind === 'ai') play(g, activeSeat(g.state), 'ai', []); };
  const maybeStart = (g) => {
    if (g.status === 'waiting' && g.seats.every((s) => s.kind === 'ai' || s.userId)) {
      g.status = 'active'; g.token = null;
      g.state = createGame({ seatCount: g.seats.length }, 1); g.snapshots = [g.state];
      runAi(g);
    }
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
          state: null, turns: [], snapshots: [], cursors: {},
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
        const turns = g.turns.filter((t) => t.turn > since);
        return { view: view(g, userId), turns: turns.slice(0, 100), hasMoreTurns: turns.length > 100, messages: g.messages.filter((m) => m.id > sinceId).slice(0, 100), hasMoreMessages: g.messages.filter((m) => m.id > sinceId).length > 100 };
      },
      async snapshot(id, turn) {
        const g = mine(id);
        if (!g.snapshots[turn]) throw new ApiError(404, 'not_found', 'Not found');
        return { turn, rulesVersion: RULES_VERSION, state: g.snapshots[turn] };
      },
      async submitTurn(id, { expectedTurn, actions, requestId, rulesVersion }) {
        const g = mine(id);
        const seat = g.seats.findIndex((s) => s.userId === userId);
        const key = `${userId}:${requestId}`;
        const done = g.receipts?.get(key);
        if (done) return done;
        if (rulesVersion !== RULES_VERSION) throw new ApiError(409, 'rules_version_mismatch', 'Refresh to load the game\'s rules version');
        if (g.status !== 'active' || expectedTurn !== g.turns.length + 1) throw new ApiError(409, 'stale_turn', 'The game advanced; refresh and try again');
        if (activeSeat(g.state) !== seat) throw new ApiError(409, 'out_of_turn', 'It is not your turn');
        try { play(g, seat, 'human', actions); } catch (e) { if (e instanceof RuleError) throw new ApiError(422, 'illegal_actions', e.message); throw e; }
        runAi(g); g.revision++; g.lastActivity = Date.now();
        const v = view(g, userId);
        (g.receipts ??= new Map()).set(key, v);
        emit(id, (h) => h.onUpdated?.({ revision: g.revision, latestTurn: g.turns.length }));
        return v;
      },
      async replayAck(id, turn) {
        const g = mine(id);
        const seat = g.seats.findIndex((s) => s.userId === userId);
        if (!Number.isInteger(turn) || turn < 0 || turn > g.turns.length) throw new ApiError(400, 'invalid_request', 'Bad turn');
        g.cursors[seat] = Math.max(g.cursors[seat] ?? 0, turn);
        return view(g, userId);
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
