import { h, clear, seatMark, tearPath, countPoints } from './dom.js';
import { page } from './screens.js';
import { createGameFeed } from '../feed.js';

const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const MAX_CHAT = 500;

/** Season label from the view. Uses state.season / state.year when the rules provide them, else derives them from the round. */
export function seasonOf(view) {
  const st = view?.state ?? {};
  const round = view?.round ?? 1;
  const season = typeof st.season === 'string' ? st.season : SEASONS[(round - 1) % 4];
  const year = Number.isFinite(st.year) ? st.year : 1865 + Math.floor((round - 1) / 4);
  return { season: season.charAt(0).toUpperCase() + season.slice(1), year };
}

/** Cash for a seat from the view, if the rules expose it. Returns null otherwise. */
export function cashOf(view, seat) {
  if (seat == null) return null;
  const st = view?.state ?? {};
  const v = st.cash?.[seat] ?? st.players?.[seat]?.cash ?? st.seats?.[seat]?.cash;
  return Number.isFinite(v) ? v : null;
}

/** The invite link for display and sharing: the Worker's path on this browser's origin. */
export function localInvite(inviteUrl, loc = window.location) {
  try { const u = new URL(inviteUrl); return `${loc.origin}${u.pathname}`; } catch { return null; }
}

function turnLine(view) {
  if (view.status === 'completed') return { who: 'Game over', what: 'final scores in' };
  if (view.currentSeat == null) return { who: '', what: '' };
  if (view.currentSeat === view.yourSeat) return { who: 'Your turn', what: 'make your move' };
  const s = view.seats[view.currentSeat];
  return { who: `Seat ${view.currentSeat + 1}`, what: s?.kind === 'ai' ? 'the AI is building' : 'is building' };
}

/** @param {import('./screens.js').Ctx} ctx @param {string} id */
export function gameScreen(ctx, id) {
  const feed = createGameFeed({ api: ctx.api, live: ctx.live, gameId: id });
  const mount = h('div');
  const root = h('div', {}, mount);
  let frame = null, lobby = null, mode = null, chatOpen = false, lastSeen = 0, dead = false;

  const render = () => {
    const { view } = feed.state;
    if (dead) return;
    if (!view) {
      if (feed.state.error && !mount.firstChild?.dataset.err) {
        document.body.classList.remove('in-game');
        clear(mount).append(page(ctx, h('section', { class: 'sheet', 'data-err': '1' }, h('h1', { text: 'Game not found' }), h('p', { class: 'lede', text: feed.state.error }),
          h('hr', { class: 'rule' }), h('a', { class: 'btn block', href: '/', text: 'Your games' }))));
      }
      return;
    }
    if (view.status === 'waiting') {
      if (mode !== 'lobby') { document.body.classList.remove('in-game'); clear(mount); lobby = lobbyView(ctx, feed); mount.append(lobby.el); mode = 'lobby'; frame = null; }
      lobby.update(view);
    } else {
      if (mode !== 'game') {
        document.body.classList.add('in-game'); clear(mount);
        frame = frameView(ctx, feed, { isOpen: () => chatOpen, setOpen: (v) => { chatOpen = v; if (v) lastSeen = maxId(); frame.update(); }, seen: () => lastSeen });
        mount.append(frame.el); mode = 'game'; lobby = null;
      }
      frame.update();
    }
  };
  const maxId = () => feed.state.messages.at(-1)?.id ?? 0;
  feed.subscribe(render);
  feed.start();
  return { el: root, destroy() { dead = true; feed.stop(); document.body.classList.remove('in-game'); } };
}

// ---- lobby -------------------------------------------------------------------------------------------------------

function lobbyView(ctx, feed) {
  const id = feed.state.view.id;
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const seatsEl = h('ul', { class: 'seatlist', 'aria-label': 'Seats' });
  const linkSlot = h('div', { class: 'linkbox' });
  const actions = h('div', { class: 'stack tight' });
  const titleEl = h('h1');
  const lede = h('p', { class: 'lede' });
  let inviteBusy = false;

  const run = async (fn) => {
    err.hidden = true;
    try { await fn(); await feed.poll(); } catch (e) { err.textContent = e.message; err.hidden = false; }
  };
  const copy = async (url, btn) => {
    try { await navigator.clipboard.writeText(url); } catch {
      const t = linkSlot.querySelector('input'); t?.select(); try { document.execCommand('copy'); } catch { /* user can copy by hand */ }
    }
    const old = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = old; }, 1600);
  };

  function update(view) {
    const host = view.hostId === ctx.user?.id;
    titleEl.textContent = view.title;
    const open = view.seats.filter((s) => s.kind === 'human' && !s.userId).length;
    lede.textContent = open ? `${open} ${open === 1 ? 'seat' : 'seats'} still open. The game starts when every seat is filled.` : 'All seats are filled.';
    clear(seatsEl);
    for (const s of view.seats) {
      const vacant = s.kind === 'human' && !s.userId;
      const you = s.seat === view.yourSeat;
      const tag = s.kind === 'ai' ? 'AI' : vacant ? 'open' : s.userId === view.hostId ? 'host' : 'joined';
      seatsEl.append(h('li', { class: vacant ? 'open' : '' }, seatMark(s.seat, 24),
        h('span', { class: 'name', text: vacant ? `Seat ${s.seat + 1}, waiting` : you ? `Seat ${s.seat + 1}, you` : `Seat ${s.seat + 1}` }), h('span', { class: 'tag', text: tag })));
    }
    // link
    clear(linkSlot);
    const stored = ctx.invites.get(id);
    const url = view.lobbyOpen && stored ? localInvite(stored) : null;
    if (host || view.lobbyOpen) {
      linkSlot.append(h('span', { class: 'label', text: 'Lobby link' }));
      if (url) {
        const field = h('input', { class: 'input', readOnly: true, value: url, 'aria-label': 'Lobby link', onFocus: (e) => e.target.select() });
        const copyBtn = h('button', { class: 'btn', type: 'button', text: 'Copy link', onClick: (e) => copy(url, e.currentTarget) });
        const row = [copyBtn];
        if (typeof navigator.share === 'function') row.push(h('button', { class: 'btn', type: 'button', text: 'Share', onClick: async () => {
          try { await navigator.share({ title: view.title, text: `Join my Westbound game: ${view.title}`, url }); } catch { /* cancelled */ }
        } }));
        linkSlot.append(field, h('div', { class: 'cluster' }, row));
      } else if (view.lobbyOpen && host) {
        linkSlot.append(h('p', { class: 'hint', text: 'The link is only shown when it is made. Make a fresh one to share it.' }));
      } else if (!view.lobbyOpen) {
        linkSlot.append(h('p', { class: 'hint', text: 'The link is closed. Nobody can join with it.' }));
      }
    }
    // host actions
    clear(actions);
    if (host) {
      const regen = view.lobbyOpen ? 'New link' : 'Reopen link';
      actions.append(h('div', { class: 'cluster' },
        h('button', { class: 'btn small', type: 'button', text: regen, onClick: () => run(async () => {
          if (inviteBusy) return; inviteBusy = true;
          try { const r = await ctx.api.rotateLobby(id); if (r.inviteUrl) ctx.invites.set(id, r.inviteUrl); } finally { inviteBusy = false; }
        }) }),
        view.lobbyOpen && h('button', { class: 'btn small', type: 'button', text: 'Close link', onClick: () => run(async () => { await ctx.api.closeLobby(id); ctx.invites.clear(id); }) })));
      actions.append(h('hr', { class: 'rule' }),
        open > 0
          ? h('button', { class: 'btn primary block', type: 'button', text: `Start now, fill ${open} ${open === 1 ? 'seat' : 'seats'} with AI`, onClick: () => run(() => ctx.api.startGame(id, { fillWithAi: true })) })
          : h('button', { class: 'btn primary block', type: 'button', text: 'Start game', onClick: () => run(() => ctx.api.startGame(id)) }));
    } else {
      actions.append(h('p', { class: 'hint', text: 'Waiting for the host. This page updates by itself.' }));
    }
  }
  const el = page(ctx,
    h('section', { class: 'sheet stack' }, h('div', {}, h('h2', { text: 'Lobby' }), titleEl, lede), seatsEl),
    h('section', { class: 'sheet stack' }, linkSlot, err, actions),
    h('a', { class: 'link-btn', href: '/', text: 'Back to your games' }));
  return { el, update };
}

// ---- game frame --------------------------------------------------------------------------------------------------

function frameView(ctx, feed, chatCtl) {
  const strip = h('div', { class: 'strip' });
  const seasonName = h('span', { class: 'name' }), seasonYear = h('span', { class: 'year' });
  const who = h('span', { class: 'who' }), what = h('span', { class: 'what' }), flag = h('span');
  const cash = h('span', { class: 'num' }), roundEl = h('span', { class: 'num' }), connEl = h('span', { class: 'conn' });
  const cashWrap = h('span', {}, h('span', { class: 'lbl', text: 'Cash' }), cash);
  const top = h('header', { class: 'topline' }, strip,
    h('div', { class: 'row1' }, h('a', { class: 'home', href: '/', 'aria-label': 'Your games', text: '‹' }),
      h('div', { class: 'season' }, seasonName, seasonYear),
      h('div', { class: 'turn' }, flag, h('span', {}, who, what))),
    h('div', { class: 'row2' }, cashWrap, h('span', {}, h('span', { class: 'lbl', text: 'Round' }), roundEl), h('span', { class: 'right' }, connEl)));
  const applyTear = () => { strip.style.clipPath = tearPath(); };
  applyTear();

  // The board mounts into #board-mount later; for now a printed placeholder plate.
  const plate = h('div', { class: 'plate' }, h('h2', { text: 'The map is being printed' }), h('p', { text: 'The board will appear on this sheet.' }), h('div', { class: 'lines' }));
  const boardMount = h('div', { id: 'board-mount', 'data-board-mount': '' }, plate);
  const chatBtn = h('button', { class: 'btn', type: 'button', onClick: () => open(true) });
  const dock = h('div', { class: 'dock' }, chatBtn);
  const layer = h('div');
  const el = h('main', { class: 'game' }, boardMount, top, dock, layer);
  let sheet = null;

  function open(v) {
    chatCtl.setOpen(v);
    if (v && !sheet) { sheet = chatSheet(ctx, feed, () => open(false)); layer.append(sheet.scrim, sheet.el); sheet.update(); sheet.input.focus({ preventScroll: true }); }
    if (!v && sheet) { sheet.scrim.remove(); sheet.el.remove(); sheet = null; chatBtn.focus({ preventScroll: true }); }
  }

  function update() {
    const view = feed.state.view;
    const { season, year } = seasonOf(view);
    seasonName.textContent = season; seasonYear.textContent = String(year);
    const t = turnLine(view);
    who.textContent = t.who; what.textContent = t.what;
    clear(flag).append(view.currentSeat != null ? seatMark(view.currentSeat, 22) : '');
    const c = cashOf(view, view.yourSeat);
    cash.textContent = c == null ? '—' : `$${c}k`;
    roundEl.textContent = view.round ?? '—';
    connEl.textContent = feed.state.live ? '' : 'reconnecting';
    const unread = feed.state.messages.filter((m) => m.id > chatCtl.seen() && m.userId !== ctx.user?.id).length;
    clear(chatBtn).append('Chat', unread && !chatCtl.isOpen() ? h('span', { class: 'badge', text: String(unread), 'aria-label': `${unread} unread` }) : '');
    const lines = plate.querySelector('.lines');
    clear(lines);
    view.seats.forEach((s) => lines.append(h('div', {}, h('span', { text: `Seat ${s.seat + 1}${s.seat === view.yourSeat ? ' (you)' : ''}${s.kind === 'ai' ? ', AI' : ''}` }),
      h('span', { class: 'num', text: scoreText(view, s.seat) }))));
    sheet?.update();
  }
  return { el, update };
}

function scoreText(view, seat) {
  const sc = view.scores ?? view.state?.totals;
  return Array.isArray(sc) && sc[seat] != null ? String(sc[seat]) : '';
}

// ---- chat sheet --------------------------------------------------------------------------------------------------

function chatSheet(ctx, feed, close) {
  const view = () => feed.state.view;
  const log = h('div', { class: 'log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const input = h('textarea', { class: 'input', rows: 1, placeholder: 'Say something to the table', 'aria-label': 'Message', enterKeyHint: 'send', autocomplete: 'off', onInput: () => { grow(); counter(); },
    onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } } });
  const send = h('button', { class: 'btn primary', type: 'submit', text: 'Send' });
  const count = h('div', { class: 'count' }, h('span', { class: 'err' }), h('span', { class: 'n' }));
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 110)}px`; };
  let sending = false;
  const counter = () => {
    const n = countPoints(input.value);
    count.querySelector('.n').textContent = `${n} / ${MAX_CHAT}`;
    count.classList.toggle('over', n > MAX_CHAT);
    send.disabled = sending || n === 0 || n > MAX_CHAT || !input.value.trim();
  };
  const form = h('form', { onSubmit: async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || countPoints(text) > MAX_CHAT || sending) return;
    sending = true; counter(); count.querySelector('.err').textContent = '';
    try { await feed.send(text); input.value = ''; grow(); }
    catch (ex) { count.querySelector('.err').textContent = ex.message; }
    finally { sending = false; counter(); input.focus({ preventScroll: true }); }
  } }, input, send, count);
  const scrim = h('div', { class: 'scrim', onClick: close });
  const el = h('section', { class: 'chat', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Table chat', onKeydown: (e) => { if (e.key === 'Escape') close(); } },
    h('header', {}, h('h2', { text: 'Table chat' }), h('button', { class: 'btn small', type: 'button', text: 'Close', onClick: close })),
    log, form);
  let rendered = 0;
  function update() {
    const msgs = feed.state.messages;
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 40;
    if (!msgs.length) { if (!log.querySelector('.empty-log')) clear(log).append(h('p', { class: 'empty-log', text: 'No messages yet. Only people seated at this table can read this.' })); rendered = 0; }
    else {
      if (log.querySelector('.empty-log')) { clear(log); rendered = 0; }
      if (rendered > msgs.length || (log.children.length && Number(log.lastElementChild.dataset.id) > msgs.at(-1).id)) { clear(log); rendered = 0; }
      const have = new Set([...log.children].map((c) => Number(c.dataset.id)));
      for (const m of msgs) {
        if (have.has(m.id)) continue;
        const mine = m.userId === ctx.user?.id;
        log.append(h('div', { class: `msg${mine ? ' me' : ''}`, 'data-id': String(m.id) }, seatMark(m.seat, 22),
          h('div', {}, h('div', { class: 'by', text: mine ? 'You' : `Seat ${m.seat + 1}` }), h('div', { class: 'body', text: m.text }))));
      }
      rendered = msgs.length;
      // keep ids in order if a gap-fill arrives late
      [...log.children].sort((a, b) => a.dataset.id - b.dataset.id).forEach((c) => log.append(c));
    }
    if (stick) log.scrollTop = log.scrollHeight;
  }
  counter();
  return { el, scrim, input, update };
}
