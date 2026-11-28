// GameFeed: the app core's view of one game. It combines the Api (cursor polling) and the Live port (push hints)
// into one state: latest view, turn records, deduplicated chat. The WebSocket is a hint to poll sooner; polling is
// the source of truth, and runs every 30 seconds while the socket is down.

/** @typedef {{ view: import('./ports.js').GameView|null, turns: import('./ports.js').TurnRecord[], messages: import('./ports.js').ChatMessage[], live: boolean, error: string|null }} FeedState */

/**
 * @param {{ api: import('./ports.js').Api, live: import('./ports.js').Live, gameId: string, pollMs?: number,
 *   timers?: { setInterval: typeof setInterval, clearInterval: typeof clearInterval } }} o
 */
export function createGameFeed({ api, live, gameId, pollMs = 30000, timers = { setInterval: (...a) => setInterval(...a), clearInterval: (...a) => clearInterval(...a) } }) {
  /** @type {FeedState} */
  const state = { view: null, turns: [], messages: [], live: false, error: null };
  const listeners = new Set();
  const seen = new Set();
  let lastTurn = 0, lastMsg = 0, stopped = false, polling = null, again = false, fallback = null, unsub = null;

  const emit = () => { for (const l of listeners) l(state); };

  function addMessage(m) {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    state.messages.push(m);
    state.messages.sort((a, b) => a.id - b.id);
    return true;
  }
  function applyView(view) {
    if (!state.view || view.revision >= state.view.revision) state.view = view;
  }

  async function runPoll() {
    for (let guard = 0; guard < 50; guard++) {
      const r = await api.poll(gameId, { since: lastTurn, sinceId: lastMsg });
      applyView(r.view);
      for (const t of r.turns) if (t.turn > lastTurn) { state.turns.push(t); lastTurn = t.turn; }
      for (const m of r.messages) { addMessage(m); if (m.id > lastMsg) lastMsg = m.id; }
      if (!r.hasMoreTurns && !r.hasMoreMessages) return;
    }
  }

  /** Poll now; overlapping calls coalesce into one follow-up poll. */
  async function poll() {
    if (stopped) return;
    if (polling) { again = true; return polling; }
    polling = (async () => {
      try {
        do {
          again = false;
          await runPoll();
          state.error = null;
        } while (again && !stopped);
      } catch (e) {
        state.error = e?.message ?? 'Could not refresh';
      } finally {
        polling = null;
        emit();
      }
    })();
    return polling;
  }

  function setLive(open) {
    if (state.live === open) return;
    state.live = open;
    if (open) { if (fallback) { timers.clearInterval(fallback); fallback = null; } poll(); }
    else if (!fallback && !stopped) fallback = timers.setInterval(() => poll(), pollMs);
    emit();
  }

  return {
    state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    poll,
    async start() {
      unsub = live.subscribe(gameId, {
        onStatus: (s) => setLive(s === 'open'),
        onReady: () => poll(),
        onUpdated: () => poll(),
        onChat: (m) => {
          if (addMessage(m)) {
            if (m.id === lastMsg + 1) lastMsg = m.id; else poll();   // a gap: let the cursor fill it
            emit();
          }
        },
      });
      // the socket may never open (offline, blocked): poll on a timer until it does
      if (!state.live && !fallback) fallback = timers.setInterval(() => poll(), pollMs);
      await poll();
    },
    /** Send chat; the stored message is added immediately and deduplicated against the live echo. */
    async send(text) {
      const m = await api.sendMessage(gameId, text);
      if (addMessage(m)) { if (m.id === lastMsg + 1) lastMsg = m.id; else poll(); }
      emit();
      return m;
    },
    stop() {
      stopped = true;
      unsub?.();
      if (fallback) timers.clearInterval(fallback);
      listeners.clear();
    },
  };
}
