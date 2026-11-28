// Composition root: the only place that picks adapters for the ports.
import './ui/styles.css';
import { createHttpApi } from './adapters/http-api.js';
import { createWsLive } from './adapters/ws-live.js';
import { createRouter } from './router.js';
import { signInScreen, notFoundScreen, inboxScreen, createScreen, joinScreen } from './ui/screens.js';
import { gameScreen } from './ui/game.js';

const api = createHttpApi();
const live = createWsLive();

// The lobby link is only returned when it is made (the server keeps a hash), so the host's browser remembers it.
const invites = {
  get(id) { try { return localStorage.getItem(`wb.invite.${id}`); } catch { return null; } },
  set(id, url) { try { localStorage.setItem(`wb.invite.${id}`, url); } catch { /* private mode */ } },
  clear(id) { try { localStorage.removeItem(`wb.invite.${id}`); } catch { /* private mode */ } },
};

// The turn draft lives in this browser until the turn changes, so a reload keeps it.
const drafts = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

const appEl = document.getElementById('app');
let user = null, current = null, booted = false;

const ctx = {
  api, live, invites, drafts,
  get user() { return user; },
  setUser(u) { user = u; },
  navigate: (p, o) => router.navigate(p, o),
};

function show(screen) {
  current?.destroy?.();
  current = screen;
  appEl.replaceChildren(screen.el);
  window.scrollTo(0, 0);
}

const router = createRouter((route) => {
  if (!booted) return;
  if (route.name === 'notfound') return show(notFoundScreen(ctx));
  if (route.name === 'join') return show(joinScreen(ctx, route.params.token));
  if (!user) return show(signInScreen(ctx, route.path));
  if (route.name === 'inbox') return show(inboxScreen(ctx));
  if (route.name === 'new') return show(createScreen(ctx));
  if (route.name === 'game') return show(gameScreen(ctx, route.params.id));
});

(async () => {
  try { user = await api.me(); } catch { user = null; }
  booted = true;
  router.start();
})();

// A 401 anywhere means the session ended; go back to sign in.
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.status === 401 && user) { user = null; router.navigate(window.location.pathname, { replace: true }); }
});
