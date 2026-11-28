import { ApiError } from '../ports.js';

/**
 * HTTP adapter for the Api port. Same-origin, cookie session.
 * @param {{ fetchImpl?: typeof fetch, base?: string }} [opts]
 * @returns {import('../ports.js').Api}
 */
export function createHttpApi({ fetchImpl, base = '' } = {}) {
  const doFetch = fetchImpl ?? ((...a) => fetch(...a));

  async function call(method, path, body) {
    const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await doFetch(base + path, init);
    } catch {
      throw new ApiError(0, 'network', 'Could not reach the server. Check your connection.');
    }
    let data = null;
    try { data = await res.json(); } catch { /* empty or non-JSON body */ }
    if (!res.ok) throw new ApiError(res.status, data?.code ?? 'error', data?.error ?? `Request failed (${res.status})`);
    return data;
  }
  const g = encodeURIComponent;

  return {
    async me() {
      try { return (await call('GET', '/api/me')).user; } catch (e) { if (e.status === 401) return null; throw e; }
    },
    async register(a) { return (await call('POST', '/api/auth/register', a)).user; },
    async login(a) { return (await call('POST', '/api/auth/login', a)).user; },
    async logout() { await call('POST', '/api/auth/logout', {}); },
    async listGames() { return (await call('GET', '/api/games')).games; },
    createGame: (a) => call('POST', '/api/games', a),
    getLobby: (t) => call('GET', `/api/lobbies/${g(t)}`),
    async claimLobby(t) { return (await call('POST', `/api/lobbies/${g(t)}/claim`, {})).game; },
    rotateLobby: (id) => call('POST', `/api/games/${g(id)}/lobby`, {}),
    async closeLobby(id) { return (await call('DELETE', `/api/games/${g(id)}/lobby`)).game; },
    async startGame(id, o = {}) { return (await call('POST', `/api/games/${g(id)}/start`, o)).game; },
    async getGame(id) { return (await call('GET', `/api/games/${g(id)}`)).game; },
    async poll(id, { since, sinceId }) {
      const r = await call('GET', `/api/games/${g(id)}/poll?since=${since | 0}&sinceId=${sinceId | 0}`);
      return { view: r.game, turns: r.turns ?? [], hasMoreTurns: !!r.hasMoreTurns, messages: r.messages ?? [], hasMoreMessages: !!r.hasMoreMessages };
    },
    async sendMessage(id, text) { return (await call('POST', `/api/games/${g(id)}/messages`, { text })).message; },
    snapshot: (id, turn) => call('GET', `/api/games/${g(id)}/snapshot?turn=${turn | 0}`),
    async submitTurn(id, t) { return (await call('POST', `/api/games/${g(id)}/turns`, t)).game; },
    async replayAck(id, turn) { return (await call('POST', `/api/games/${g(id)}/replay-ack`, { turn })).game; },
  };
}
