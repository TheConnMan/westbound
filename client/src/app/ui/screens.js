import { h, clear, seatMark, ago } from './dom.js';
import { authForm } from './auth.js';

/** @typedef {{ api: import('../ports.js').Api, live: import('../ports.js').Live, user: any, navigate: (p: string, o?: any) => void, setUser: (u: any) => void, invites: { get(id: string): string|null, set(id: string, url: string): void, clear(id: string): void }, drafts: { get(k: string): string|null, set(k: string, v: string): void, remove(k: string): void } }} Ctx */

/** Common page frame: masthead over a single column. */
export function page(ctx, ...kids) {
  const bar = h('div', { class: 'masthead' }, h('a', { class: 'brand', href: '/', text: 'Westbound' }));
  if (ctx.user) {
    bar.append(h('span', { class: 'who', text: ctx.user.displayName }),
      h('button', { class: 'link-btn', type: 'button', text: 'Sign out', onClick: async () => { try { await ctx.api.logout(); } catch { /* signed out anyway */ } ctx.setUser(null); ctx.navigate('/', { replace: true }); } }));
  }
  return h('div', { class: 'desk' }, h('div', { class: 'col' }, bar, ...kids));
}

export function signInScreen(ctx, afterPath) {
  const el = h('div', { class: 'desk' }, h('div', { class: 'col' },
    authForm({ api: ctx.api, onDone: (u) => { ctx.setUser(u); ctx.navigate(afterPath, { replace: true }); } })));
  return { el };
}

export function notFoundScreen(ctx) {
  return { el: page(ctx, h('section', { class: 'sheet' }, h('h1', { text: 'No such page' }), h('p', { class: 'lede', text: 'That address is not on the map.' }), h('hr', { class: 'rule' }), h('a', { class: 'btn block', href: '/', text: 'Your games' }))) };
}

// ---- inbox -------------------------------------------------------------------------------------------------------

export function groupGames(rows) {
  const mine = [], waiting = [], done = [];
  for (const g of rows) {
    if (g.status === 'completed') done.push(g);
    else if (g.status === 'active' && g.currentSeat != null && g.currentSeat === g.yourSeat) mine.push(g);
    else waiting.push(g);
  }
  const recent = (a, b) => b.lastActivity - a.lastActivity;
  return { mine: mine.sort(recent), waiting: waiting.sort(recent), done: done.sort(recent) };
}

function statusLine(g) {
  if (g.status === 'completed') return `Finished ${ago(g.lastActivity)}`;
  if (g.status === 'waiting') return `Gathering players, ${ago(g.lastActivity)}`;
  if (g.currentSeat != null && g.currentSeat === g.yourSeat) return `Your move, since ${ago(g.lastActivity)}`;
  return `Seat ${(g.currentSeat ?? 0) + 1} is playing, ${ago(g.lastActivity)}`;
}

/** @param {Ctx} ctx */
export function inboxScreen(ctx) {
  const body = h('div', { class: 'stack' }, h('p', { class: 'hint', text: 'Loading your games' }));
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  let dead = false, timer = null;

  const group = (title, rows, mine) => h('section', { class: 'group' }, h('h2', {}, title, h('span', { class: 'num', text: `(${rows.length})` })),
    rows.map((g) => h('a', { class: `row${mine ? ' mine' : ''}`, href: `/games/${g.id}` },
      seatMark(g.yourSeat ?? 0, 24), h('span', {}, h('div', { class: 't', text: g.title }), h('div', { class: 's', text: statusLine(g) })),
      h('span', { class: 'go', text: mine ? 'Play' : 'Open' }))));

  async function load() {
    try {
      const rows = await ctx.api.listGames();
      if (dead) return;
      err.hidden = true;
      const g = groupGames(rows);
      clear(body);
      if (!rows.length) {
        body.append(h('section', { class: 'sheet empty' }, h('h2', { text: 'No games yet' }),
          h('p', { class: 'lede', text: 'Start a game and send the lobby link to friends, or open a link someone sent you.' })));
      } else {
        if (g.mine.length) body.append(group('Your turn', g.mine, true));
        if (g.waiting.length) body.append(group('Waiting', g.waiting, false));
        if (g.done.length) body.append(group('Finished', g.done, false));
      }
    } catch (e) { if (!dead) { err.textContent = e.message; err.hidden = false; } }
  }
  const onVis = () => { if (document.visibilityState === 'visible') load(); };
  document.addEventListener('visibilitychange', onVis);
  timer = setInterval(load, 30000);
  load();
  const el = page(ctx,
    h('div', { class: 'stack' }, h('h1', { text: 'Your games' }), err, body),
    h('div', { class: 'footbar' }, h('a', { class: 'btn primary block', href: '/new', text: 'Start a new game' })));
  return { el, destroy() { dead = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); } };
}

// ---- create ------------------------------------------------------------------------------------------------------

/** @param {Ctx} ctx */
export function createScreen(ctx) {
  let count = 3;
  const ai = new Set([2]);
  let busy = false;
  const title = h('input', { class: 'input', maxLength: 60, placeholder: 'Pacific Extension', autocomplete: 'off', value: '', name: 'title' });
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const segBtns = [2, 3, 4, 5, 6].map((n) => h('button', { class: 'btn', type: 'button', text: String(n), 'aria-label': `${n} seats`, onClick: () => { count = n; for (const s of [...ai]) if (s >= n) ai.delete(s); draw(); } }));
  const seats = h('ul', { class: 'seatlist', 'aria-label': 'Seats' });
  const submit = h('button', { class: 'btn primary block', type: 'submit', text: 'Create game' });

  function draw() {
    segBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i + 2 === count)));
    clear(seats);
    for (let s = 0; s < count; s++) {
      if (s === 0) { seats.append(h('li', {}, seatMark(0, 24), h('span', { class: 'name', text: 'You' }), h('span', { class: 'tag', text: 'host' }))); continue; }
      const isAi = ai.has(s);
      seats.append(h('li', {}, seatMark(s, 24), h('span', { class: `name`, text: `Seat ${s + 1}` }),
        h('button', { class: `btn small${isAi ? ' on' : ''}`, type: 'button', 'aria-pressed': String(isAi), 'aria-label': `Seat ${s + 1} is ${isAi ? 'an AI' : 'open for a friend'}. Toggle.`,
          text: isAi ? 'AI' : 'Friend', onClick: () => { if (isAi) ai.delete(s); else ai.add(s); draw(); } })));
    }
  }
  draw();
  const form = h('form', { class: 'stack', onSubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true; submit.disabled = true; err.hidden = true;
    try {
      const { game, inviteUrl } = await ctx.api.createGame({ title: title.value.trim() || 'Westbound game', seatCount: count, aiSeats: [...ai].sort().map((seat) => ({ seat })) });
      if (inviteUrl) ctx.invites.set(game.id, inviteUrl);
      ctx.navigate(`/games/${game.id}`);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; busy = false; submit.disabled = false; }
  } },
    h('label', { class: 'field' }, h('span', { text: 'Game title' }), title),
    h('div', { class: 'field' }, h('span', { class: 'label', text: 'Seats' }), h('div', { class: 'seg', role: 'group', 'aria-label': 'Number of seats' }, segBtns)),
    h('div', { class: 'field' }, h('span', { class: 'label', text: 'Who sits where' }), seats,
      h('p', { class: 'hint', text: 'Friends join with the lobby link. You can fill empty seats with AIs before you start.' })),
    err, submit);
  return { el: page(ctx, h('section', { class: 'sheet' }, h('h1', { text: 'New game' }), h('hr', { class: 'rule' }), form), h('a', { class: 'link-btn', href: '/', text: 'Back to your games' })) };
}

// ---- join --------------------------------------------------------------------------------------------------------

/** @param {Ctx} ctx @param {string} token */
export function joinScreen(ctx, token) {
  const slot = h('div', { class: 'stack' }, h('p', { class: 'hint', text: 'Looking up the lobby' }));
  const root = page(ctx, slot);
  let info = null, dead = false;

  function showSeat() {
    clear(slot);
    const err = h('p', { class: 'error', role: 'alert', hidden: true });
    const btn = h('button', { class: 'btn primary block', type: 'button', text: 'Take a seat', onClick: claim });
    async function claim() {
      btn.disabled = true; err.hidden = true;
      try {
        const game = await ctx.api.claimLobby(token);
        ctx.navigate(`/games/${game.id}`, { replace: true });
      } catch (e) {
        btn.disabled = false; err.hidden = false;
        err.textContent = e.message;
        if (e.status === 409 && info) err.append(' ', h('a', { href: `/games/${info.gameId}`, text: 'Open the game.' }));
      }
    }
    slot.append(sheet(), h('section', { class: 'sheet' }, h('h2', { text: `Playing as ${ctx.user.displayName}` }), h('hr', { class: 'rule' }), err, btn));
    return claim;
  }
  function sheet() {
    return h('section', { class: 'sheet' }, h('h2', { text: 'You are invited' }), h('p', { class: 'lede', text: info.title }),
      h('p', { class: 'hint', text: `${info.openSeats} of ${info.seatCount} seats still open.` }));
  }
  async function load() {
    try { info = await ctx.api.getLobby(token); } catch (e) {
      if (dead) return;
      clear(slot).append(h('section', { class: 'sheet' }, h('h1', { text: 'Link not available' }),
        h('p', { class: 'lede', text: e.status === 404 || e.status === 409 ? 'This lobby link has been closed or replaced. Ask the host for a new one.' : e.message }),
        h('hr', { class: 'rule' }), h('a', { class: 'btn block', href: '/', text: 'Your games' })));
      return;
    }
    if (dead) return;
    if (ctx.user) { showSeat(); return; }
    clear(slot).append(sheet(), authForm({
      api: ctx.api, heading: 'Sign in to join', lede: 'Sign in or make an account, and you will take your seat straight away.',
      onDone: async (u) => {
        ctx.setUser(u);
        try { const game = await ctx.api.claimLobby(token); ctx.navigate(`/games/${game.id}`, { replace: true }); } catch { ctx.navigate(`/join/${token}`, { replace: true }); }
      },
    }));
  }
  load();
  return { el: root, destroy() { dead = true; } };
}
