/**
 * WebSocket adapter for the Live port. It reconnects with backoff and reports open/closed;
 * the polling fallback lives in the GameFeed so it is testable without a socket.
 * Server closes sockets older than an hour with code 4001; reconnecting re-validates the session.
 * @param {{ WebSocketImpl?: typeof WebSocket, location?: Location, setTimeoutImpl?: typeof setTimeout }} [opts]
 * @returns {import('../ports.js').Live}
 */
export function createWsLive({ WebSocketImpl, location: loc, setTimeoutImpl } = {}) {
  const WS = WebSocketImpl ?? globalThis.WebSocket;
  const where = loc ?? globalThis.location;
  const later = setTimeoutImpl ?? ((...a) => setTimeout(...a));
  return {
    subscribe(gameId, h) {
      let stopped = false, socket = null, attempt = 0, keepalive = null;
      const url = `${where.protocol === 'https:' ? 'wss:' : 'ws:'}//${where.host}/ws/games/${encodeURIComponent(gameId)}`;
      const connect = () => {
        if (stopped) return;
        try { socket = new WS(url); } catch { h.onStatus?.('closed'); later(connect, 5000); return; }
        socket.onopen = () => { attempt = 0; h.onStatus?.('open'); keepalive = setInterval(() => { try { socket.send('ping'); } catch { /* closing */ } }, 25000); };
        socket.onmessage = (ev) => {
          if (typeof ev.data !== 'string' || ev.data === 'pong') return;
          let f; try { f = JSON.parse(ev.data); } catch { return; }
          if (f.type === 'game.ready') h.onReady?.(f);
          else if (f.type === 'game.updated') h.onUpdated?.(f);
          else if (f.type === 'chat.message') h.onChat?.(f.message, f.revision);
        };
        socket.onclose = () => {
          clearInterval(keepalive);
          h.onStatus?.('closed');
          if (!stopped) later(connect, Math.min(15000, 1000 * 2 ** attempt++));
        };
        socket.onerror = () => { try { socket.close(); } catch { /* already closed */ } };
      };
      connect();
      return () => { stopped = true; clearInterval(keepalive); try { socket?.close(); } catch { /* ignore */ } };
    },
  };
}
