// The game screen's play layer: the papercraft board plus the paper overlay for replay, planning and results.
//
// On open it replays every turn since your last look (the later of your last submitted turn and your acknowledged
// replay cursor), then shows "since your last turn". On your turn you plan on the live board: tap a crew, its legal
// moves and builds are inked as targets, tap one and a pencil sketch with its cost appears with an action card;
// confirm inks it in. Two actions make a turn; End Turn sends it. While others play, their turns replay live.
// The engine runs here too: legal actions and previews come from the server's snapshot through previewTurn.
import { h, append, clear, seatMark } from './dom.js';
import * as M from '../play/model.js';
import { cardIcon } from './icons.js';
import { perfRequested } from '../../board/perf-flag.js';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const newRequestId = () => (globalThis.crypto?.randomUUID?.() ?? `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

/**
 * @param {{ ctx: any, feed: any, mount: HTMLElement, layer: HTMLElement, loadBoard?: () => Promise<any>, onChange?: () => void }} o
 */
export function createPlay({ ctx, feed, mount, layer, loadBoard, onChange = () => {} }) {
  const gameId = () => feed.state.view.id;
  const view = () => feed.state.view;
  const seat = () => view().yourSeat;
  const name = (s) => M.seatName(view(), s);

  // ---- elements ----
  const canvas = h('div', { class: 'board-canvas', 'aria-label': 'Game board', role: 'img' });
  const plate = h('div', { class: 'plate loading' }, h('h2', { text: 'The map is being printed' }), h('p', { text: 'Laying out the West, one sheet at a time.' }));
  mount.append(canvas, plate);

  const since = h('aside', { class: 'since', hidden: true, 'aria-label': 'Since your last turn' });
  const banner = h('div', { class: 'banner slip', role: 'status', hidden: true });
  const hint = h('p', { class: 'hint-chip', role: 'status', hidden: true });
  const plan = h('nav', { class: 'plan', 'aria-label': 'Your turn', hidden: true });
  const actcard = h('section', { class: 'actcard', role: 'dialog', 'aria-label': 'Action', hidden: true });
  const wait = h('div', { class: 'wait slip', role: 'status', hidden: true });
  const notices = h('div', { class: 'notices', 'aria-live': 'assertive' });
  const sheetLayer = h('div');
  layer.append(since, hint, banner, wait, plan, actcard, notices, sheetLayer);

  // ---- state ----
  let board = null, boardLoading = null, dead = false, unperf = null;
  let mode = 'loading';                 // loading | replay | plan | wait | over
  let shown = null, base = null;        // the server turn the board shows, and the engine state at it
  let draft = { turn: null, seat: null, rulesVersion: null, actions: [], requestId: null };
  let boardHasDraft = false, submittedHere = null;
  let pending = null, selected = null, busy = false;
  let summaryTurns = [];
  let summary = null, sinceOpen = false, revealed = new Set(), replayInfo = null, overShown = false;
  let sheet = null;

  const store = ctx.drafts;
  const save = () => M.saveDraft(store, gameId(), draft);

  // ---- board ----
  async function ensureBoard() {
    if (board) return board;
    boardLoading ??= (async () => {
      const { createBoard } = await (loadBoard ? loadBoard() : import('../../board/board.js'));
      const v = view();
      const b = await createBoard(canvas, {
        state: M.toBoardState(v.state, name),
        onEvent: (ev) => onReplayEvent(ev),
      });
      if (dead) { b.dispose(); return null; }
      b.onTap((hit) => tap(hit));
      board = b;
      if (perfRequested()) import('../../board/perf.js').then((m) => { if (dead) return; unperf = m.mountPerf(b, { host: layer }); }).catch((e) => console.error(e));
      try { window.__westboundBoard = b; window.__westboundPlay = testHooks; } catch { /* no window */ }
      plate.remove();
      return b;
    })();
    return boardLoading;
  }

  // ---- sync with the feed: one pass at a time, repeated while the feed moves on ----
  let working = false, again = false;
  async function sync() {
    if (working) { again = true; return; }
    working = true;
    try {
      do { again = false; await step(); } while (again && !dead);
      if (!dead && mode === 'plan' && draft.actions.length) {
        const p = M.tryPreview(base, seat(), draft.actions);
        if (p) { board.setState(M.toBoardState(p.state, name)); boardHasDraft = true; }
      }
    } catch (e) {
      console.error(e);
      notice(`Could not update the board: ${e.message ?? e}`);
    } finally { working = false; }
  }

  async function step() {
    const v = view();
    if (!v || v.status === 'waiting' || !v.state) return;
    if (!(await ensureBoard()) || dead) return;
    const turns = feed.state.turns;
    const latest = M.latestTurnOf(turns);
    const held = mode === 'plan' && draft.actions.length ? { ...draft, actions: [...draft.actions] } : null;
    if (shown === null) {
      const from = Math.min(M.replayFrom(v, turns), latest);
      const run = turns.filter((t) => t.turn > from);
      if (run.length) {
        const snap = await ctx.api.snapshot(v.id, from);
        if (dead) return;
        board.setState(M.toBoardState(snap.state, name));
        await replay(run, { first: true });
      }
      shown = latest; await settleBoardAt(latest);
    } else if (latest > shown) {
      const run = turns.filter((t) => t.turn > shown);
      const drawn = boardHasDraft && submittedHere != null && run[0].turn === submittedHere ? submittedHere : null;
      if (boardHasDraft && drawn == null) board.setState(M.toBoardState(base, name));
      boardHasDraft = false; clearPending(); select(null);
      await replay(run, { drawnTurn: drawn });
      shown = latest; submittedHere = null;
      await settleBoardAt(latest);
    }
    settle(held);
  }

  /** Put the board and planning base at `turn`. A feed update that arrived mid-replay must not be drawn here:
   *  the next pass replays it, so the board has to stop at the turn just shown. */
  async function settleBoardAt(turn) {
    if (M.latestTurnOf(feed.state.turns) === turn) base = view().state;
    else {
      const snap = await ctx.api.snapshot(gameId(), turn);
      if (dead) return;
      base = snap.state;
    }
    board.setState(M.toBoardState(base, name));
  }

  /** after any sync: pick the mode for the current view, reconciling a draft the game moved under */
  function settle(held) {
    const v = view();
    if (v.status === 'completed') {
      mode = 'over';
      if (!overShown) { overShown = true; openSheet('over'); }
    } else if (v.currentSeat === v.yourSeat && v.currentSeat != null) {
      if (mode !== 'plan' || draft.turn !== v.expectedTurn) startPlanning(held);
    } else {
      if (held && held.turn !== v.expectedTurn) {
        M.clearDraft(store, gameId());
        notice('The game moved on before your turn was sent. Your draft was cleared.');
      }
      mode = 'wait';
      draft = { ...draft, actions: [], requestId: null };
    }
    render();
  }

  function startPlanning(held) {
    const v = view(), s = v.yourSeat;
    base = v.state;
    const stored = M.loadDraft(store, v.id, { turn: v.expectedTurn, seat: s, rulesVersion: v.rulesVersion });
    let actions = stored?.actions ?? [];
    let requestId = stored?.requestId ?? null;
    if (held && held.turn !== v.expectedTurn) {
      const r = M.reconcileDraft(base, s, held.actions, true);
      actions = r.actions; requestId = null;
      notice(r.keep ? 'The game moved on while you planned. Your draft still fits this turn, so it is kept.'
        : 'The game moved on before your turn was sent. Your draft no longer fits and was cleared.');
    }
    if (actions.length && !M.tryPreview(base, s, actions)) {
      actions = []; requestId = null;
      notice('Your saved draft no longer fits this turn and was cleared.');
    }
    draft = { turn: v.expectedTurn, seat: s, rulesVersion: v.rulesVersion, actions, requestId };
    save();
    pending = null; selected = null;
    board.clearSketch(); board.highlight(null);
    if (actions.length) { board.setState(M.toBoardState(M.tryPreview(base, s, actions).state, name)); boardHasDraft = true; }
    mode = 'plan';
    board.focusSeat(s, { animate: !reducedMotion() });
  }

  // ---- replay ----
  async function replay(run, { first = false, drawnTurn = null } = {}) {
    const others = run.filter((t) => t.turn !== drawnTurn);
    const events = M.eventsFor(run, { drawnTurn });
    const yours = run.filter((t) => t.seat === view().yourSeat).at(-1);
    summaryTurns = first ? [...others]
      : yours ? others.filter((t) => t.turn > yours.turn) : [...summaryTurns, ...others];
    if (others.length) {
      summary = M.summarize(summaryTurns, view());
      revealed = new Set();
      sinceOpen = true;
    }
    replayInfo = { turns: others, index: 0, first };
    const prev = mode;
    mode = 'replay';
    render();
    const result = await board.play(events);
    if (dead) return;
    const last = run.at(-1).turn;
    ctx.api.replayAck(gameId(), last).catch(() => { /* best effort; the next open replays a little more */ });
    if (summary) for (const g of summary.groups) for (const l of g.lines) revealed.add(l.key);
    replayInfo = null;
    mode = prev === 'replay' ? 'wait' : prev;
    if (others.length) sinceOpen = first || !isPhone();
    return result;
  }

  function onReplayEvent(ev) {
    if (!ev?.uiKey) return;
    revealed.add(ev.uiKey);
    if (replayInfo) {
      const i = replayInfo.turns.findIndex((t) => t.turn === ev.serverTurn);
      if (i >= 0) replayInfo.index = i;
    }
    renderSince(); renderBanner();
  }

  function skipReplay() { board?.skip(); }

  // ---- planning ----
  function current() {
    const s = seat();
    const p = M.tryPreview(base, s, draft.actions);
    const state = p?.state ?? base;
    const legal = p?.legalActions ?? [];
    return { s, state, legal, remaining: p?.remainingPoints ?? 0, crews: M.crewOptions(legal, state, s) };
  }

  function select(crewId) {
    selected = crewId;
    if (!board) return;
    if (crewId == null) { board.highlight(null); hintText(''); return; }
    const c = current().crews[crewId];
    board.highlight({ nodeIds: c.moves.map((m) => m.toNodeId), edgeIds: c.builds.map((b) => b.edgeId) });
    board.flyTo(c.nodeId, null, { lift: isPhone() ? 0.12 : 0 });   // keep its targets clear of the cards below
    const parts = [];
    if (c.builds.length) parts.push('tap a dashed segment to lay track');
    if (c.moves.length) parts.push('a ringed place to move there');
    hintText(parts.length ? `Crew ${crewId + 1} at ${M.nodeName(c.nodeId)}: ${parts.join(', or ')}.` : `Crew ${crewId + 1} has nothing to do this turn.`);
  }

  function tap(hit) {
    if (mode !== 'plan' || busy || !board) return;
    const { s, crews, legal, remaining } = current();
    if (remaining <= 0) { hintText('Both actions are drafted. End your turn, or undo one.'); return; }
    if (!hit) { if (!pending) select(null); return; }
    if (hit.kind === 'crew' && hit.owner === s) { clearPending(); select(hit.crewId); return; }
    if (hit.kind === 'edge') {
      const b = findBuild(crews, hit.edgeId);
      if (b) { propose(b.action); return; }
    }
    if (hit.kind === 'node') {
      if (selected != null) { const m = crews[selected].moves.find((x) => x.toNodeId === hit.nodeId); if (m) { propose(m.action); return; } }
      const mine = crews.find((c) => c.nodeId === hit.nodeId && c.crewId !== selected && (c.builds.length || c.moves.length));
      if (mine) { clearPending(); select(mine.crewId); return; }
      const dev = legal.find((a) => a.type === 'develop' && a.townId === hit.nodeId);
      if (dev) { propose(dev); return; }
      if (selected == null) {
        const anyMove = crews.flatMap((c) => c.moves).find((m) => m.toNodeId === hit.nodeId);
        if (anyMove) { propose(anyMove.action); return; }
      }
    }
    if (!pending) select(null);
  }

  function findBuild(crews, edgeId) {
    const order = selected == null ? crews : [crews[selected], ...crews.filter((c) => c.crewId !== selected)];
    const corridor = edgeId.split('#')[0];
    for (const c of order) { const b = c.builds.find((x) => x.edgeId === edgeId); if (b) return b; }
    for (const c of order) { const b = c.builds.find((x) => x.edgeId.split('#')[0] === corridor); if (b) return b; }
    return null;
  }

  function propose(action) {
    const { s, state } = current();
    const info = M.previewAction(base, s, draft.actions, action);
    if (!info) { notice('That is not allowed this turn.'); return; }
    pending = { action, info, desc: M.describeAction(action, state, s) };
    board.highlight(null);
    board.sketch(M.sketchFor(action, info, state, s), { seat: s });
    if (action.type === 'ship') { const ev = info.events.find((e) => e.type === 'shipmentDelivered'); if (ev) flyToEdges(ev.edgeIds); }
    if (action.type === 'develop') board.flyTo(action.townId);
    hintText('');
    closeSheet();
    render();
  }

  function clearPending() {
    if (!pending) return;
    pending = null;
    board?.clearSketch();
  }
  function cancel() {
    clearPending();
    select(selected);
    render();
  }

  async function confirm() {
    if (!pending) return;
    const { action, info } = pending;
    pending = null; selected = null;
    board.clearSketch(); board.highlight(null); hintText('');
    draft.actions.push(action); draft.requestId = null; save();
    boardHasDraft = true;
    render();
    await board.play(info.events.map((e) => ({ ...e })));
  }

  function undo() {
    if (!draft.actions.length || busy) return;
    clearPending(); select(null);
    draft.actions.pop(); draft.requestId = null; save();
    const p = M.tryPreview(base, seat(), draft.actions);
    board.setState(M.toBoardState(p.state, name));
    boardHasDraft = draft.actions.length > 0;
    render();
  }

  async function endTurn() {
    if (busy || mode !== 'plan') return;
    busy = true; clearPending(); select(null); render();
    draft.requestId ??= newRequestId(); save();
    const v = view();
    try {
      await ctx.api.submitTurn(v.id, { expectedTurn: draft.turn, actions: draft.actions, requestId: draft.requestId, rulesVersion: v.rulesVersion });
      submittedHere = draft.turn; boardHasDraft = true;
      M.clearDraft(store, v.id);
      draft = { ...draft, actions: [], requestId: null };
      mode = 'wait';
      busy = false; render();
      await feed.poll();
    } catch (e) {
      busy = false;
      if (e.status === 409 && e.code === 'rules_version_mismatch') { notice('This game uses a newer version of the rules. Reloading.'); setTimeout(() => location.reload(), 1200); return; }
      if (e.status === 409) {
        // the game moved: refresh, replay what happened, then keep or drop the draft (settle decides)
        const sentFor = draft.turn;
        if (e.code === 'request_id_reused') draft.requestId = null;
        save(); render();
        await feed.poll();
        const now = view();
        if (now && now.currentSeat === now.yourSeat && now.expectedTurn === sentFor) {
          notice(`${e.message}. Your turn was not sent.`);
        } else {
          draft.requestId = null; save();
        }
        return;
      }
      if (e.status === 422) notice(`The rules refused this turn: ${e.message}. Undo an action and try again.`);
      else notice(`${e.message} Your turn was not sent; try End Turn again.`);
      render();
    }
  }

  /** look at the middle of a route: the shared node of its middle segment */
  function flyToEdges(edgeIds, opts) {
    if (!board || !edgeIds.length) return;
    board.flyTo(edgeIds[Math.floor(edgeIds.length / 2)].split('#')[0].split('~')[0], null, opts);
  }

  // ---- cards ----
  function pickCrewFor(kind) {
    const { crews } = current();
    const able = crews.filter((c) => (kind === 'build' ? c.builds.length : c.moves.length));
    if (!able.length) { notice(kind === 'build' ? 'No crew can lay track from where it stands. Move a crew first.' : 'No crew can move this turn.'); return; }
    const spots = new Set(able.map((c) => c.nodeId));
    if (able.length === 1 || spots.size === 1) { select(able[0].crewId); return; }
    selected = null;
    board.highlight({ nodeIds: [...spots], edgeIds: [] });
    hintText(kind === 'build' ? 'Tap the crew that should lay track.' : 'Tap the crew that should move.');
  }

  // ---- sheets ----
  function openSheet(kind) {
    closeSheet();
    const close = () => closeSheet();
    const body = h('div', { class: 'body' });
    const titles = { contracts: 'Open contracts', develop: 'Develop a town', ledger: 'Your ledger', standings: 'Standings', over: 'Final standings' };
    const el = h('section', { class: `sheet-panel ${kind}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': titles[kind], onKeydown: (e) => { if (e.key === 'Escape') close(); } },
      h('header', {}, h('h2', { text: titles[kind] }), h('button', { class: 'btn small', type: 'button', text: 'Close', onClick: close })), body);
    const scrim = h('div', { class: `scrim${kind === 'contracts' ? ' clear' : ''}`, onClick: close });
    sheet = { kind, el, scrim, body };
    fillSheet();
    sheetLayer.append(scrim, el);
    el.querySelector('button')?.focus({ preventScroll: true });
  }
  function closeSheet() {
    if (!sheet) return;
    if (sheet.kind === 'contracts' && !pending) select(selected);
    sheet.el.remove(); sheet.scrim.remove(); sheet = null;
  }
  function fillSheet() {
    if (!sheet) return;
    const { kind, body } = sheet;
    clear(body);
    const v = view(), state = mode === 'plan' ? current().state : v.state;
    if (kind === 'standings' || kind === 'over') body.append(standingsTable(M.standingsRows(v.state, v), kind === 'over'));
    if (kind === 'contracts') body.append(contractsList(state));
    if (kind === 'develop') body.append(developList());
    if (kind === 'ledger') body.append(ledgerBody(state));
  }

  function standingsTable(rows, final) {
    const wrap = h('div', { class: 'standings' });
    if (final) {
      const top = rows.filter((r) => r.rank === 1);
      wrap.append(h('p', { class: 'lede', text: top.length > 1 ? `A tie at the top: ${top.map((r) => r.name).join(' and ')}, at ${top[0].money.total}.` : `${top[0].you ? 'You win' : `${top[0].name} wins`} with a net worth of ${top[0].money.total}.` }));
    }
    const list = h('ol', { class: 'rank-list' });
    for (const r of rows) {
      list.append(h('li', { class: r.you ? 'you' : '' },
        h('span', { class: 'rank', text: String(r.rank) }), seatMark(r.seat, 22),
        h('span', { class: 'who' }, h('span', { class: 'nm', text: r.you ? `${r.name} (you)` : r.name }),
          h('span', { class: 'parts', text: `Cash ${r.money.cash} · cities ${r.money.cityValue} · towns ${r.money.townLevels}${r.bonds ? ` · bonds ${r.money.bondPenalty}` : ''}${r.arrears ? ` · owing ${r.money.arrears}` : ''}` })),
        h('span', { class: 'total', text: r.money.total })));
    }
    wrap.append(list, h('p', { class: 'hint', text: 'Net worth: cash, plus the value of every city your track reaches, plus your town buildings, less bonds and money owed.' }));
    if (final) wrap.append(h('div', { class: 'cluster' }, h('a', { class: 'btn primary', href: '/', text: 'Your games' }), h('button', { class: 'btn', type: 'button', text: 'Look at the map', onClick: () => closeSheet() })));
    return wrap;
  }

  function contractsList(state) {
    const planning = mode === 'plan';
    const { s, legal } = planning ? current() : { s: seat(), legal: [] };
    const rows = M.contractRows(state, s, legal);
    const list = h('ul', { class: 'contract-list' });
    for (const r of rows) {
      const preview = () => { for (const x of list.children) x.classList.toggle('on', x === li); previewRoute(r); };
      const li = h('li', { class: `c-${r.status}` },
        h('button', { class: 'c-main', type: 'button', onClick: preview, 'aria-label': `${r.cargoLabel} from ${r.originName} to ${r.destinationName}, pays ${M.formatMoney(r.payout)}. ${M.CONTRACT_STATUS[r.status]}. Show the route.` },
          h('span', { class: 'cargo', text: r.cargoLabel }),
          h('span', { class: 'route', text: `${r.originName} to ${r.destinationName}` }),
          h('span', { class: 'pay', text: M.formatMoney(r.payout) }),
          h('span', { class: 'status', text: M.CONTRACT_STATUS[r.status] + (r.tolls && r.status !== 'shipped' ? `, tolls ${M.formatMoney(r.tolls)}` : '') })),
        r.action && planning ? h('button', { class: 'btn small primary', type: 'button', text: 'Ship', onClick: () => propose(r.action) }) : null);
      list.append(li);
    }
    if (!rows.length) list.append(h('li', { class: 'hint', text: 'No open contracts.' }));
    return h('div', {}, list, h('p', { class: 'hint', text: 'Tap a contract to see its route on the map. Shipped regional contracts refill after each turn; local contracts post in spring.' }));
  }

  function previewRoute(r) {
    if (!board) return;
    board.highlight({ nodeIds: [r.origin, r.destination], edgeIds: r.routeEdgeIds });
    // the tray covers the lower part of a phone screen: keep the route in the open part above it
    const lift = isPhone() ? 0.22 : 0;
    if (r.routeEdgeIds.length) flyToEdges(r.routeEdgeIds, { lift }); else board.flyTo(r.origin, null, { lift });
  }

  function developList() {
    const { state, legal } = current();
    const opts = M.developOptions(legal, state);
    if (!opts.length) return h('p', { class: 'lede', text: 'No town to develop. A crew must stand in a city: an unowned one with your track for an Office, or one of your towns to build it up.' });
    const list = h('ul', { class: 'choice-list' });
    for (const o of opts) list.append(h('li', {}, h('button', { class: 'btn block', type: 'button', onClick: () => propose(o.action) },
      h('span', { text: `${o.label} in ${o.townName}` }), h('span', { class: 'num', text: M.formatMoney(o.cost) }))));
    return list;
  }

  function ledgerBody(state) {
    const planning = mode === 'plan';
    const { s, legal } = planning ? current() : { s: seat(), legal: [] };
    const L = M.ledgerOf(state, s, legal);
    const dl = h('dl', { class: 'ledger' },
      h('dt', { text: 'Cash' }), h('dd', { text: M.formatMoney(L.cash) }),
      h('dt', { text: 'Bonds' }), h('dd', { text: `${L.bonds} of ${L.maxBonds}, ${M.formatMoney(L.bonds * L.bondAmount)}` }),
      h('dt', { text: 'Interest a turn' }), h('dd', { text: M.formatMoney(L.interest) }),
      h('dt', { text: 'Owing' }), h('dd', { text: M.formatMoney(L.arrears) }));
    const btns = h('div', { class: 'cluster' });
    if (planning) {
      btns.append(h('button', { class: 'btn', type: 'button', disabled: !L.issue, text: `Issue a bond, ${M.signedMoney(L.bondAmount)}`, onClick: () => L.issue && propose(L.issue) }),
        h('button', { class: 'btn', type: 'button', disabled: !L.repay, text: `Repay a bond, ${M.formatMoney(-L.bondAmount)}`, onClick: () => L.repay && propose(L.repay) }));
    }
    return h('div', {}, dl, btns, h('p', { class: 'hint', text: 'A bond pays out now and costs interest at each of your turns. One bond a turn, six at most. Each counts against your final score until repaid.' }));
  }

  // ---- notices and hints ----
  function notice(text) {
    const n = h('div', { class: 'notice slip', role: 'alert' }, h('span', { text }), h('button', { class: 'link-btn', type: 'button', text: 'OK', onClick: () => n.remove() }));
    notices.append(n);
    setTimeout(() => n.remove(), 12000);
  }
  function hintText(t) { hint.textContent = t; hint.hidden = !t; }

  const isPhone = () => typeof innerWidth === 'number' && innerWidth < 700;

  // ---- render ----
  function render() {
    if (dead) return;
    renderSince(); renderBanner(); renderPlan(); renderCard(); renderWait();
    if (sheet && sheet.kind !== 'over') fillSheet();
    onChange();
  }

  function renderSince() {
    if (!summary || !summary.groups.length) { since.hidden = true; return; }
    since.hidden = mode === 'loading';
    clear(since);
    since.classList.toggle('folded', !sinceOpen);
    const count = summary.count;
    since.append(h('button', { class: 'since-head', type: 'button', 'aria-expanded': String(sinceOpen), onClick: () => { sinceOpen = !sinceOpen; renderSince(); } },
      h('h2', {}, 'Since your last turn', h('span', { class: 'n', text: ` (${count})` }))));
    if (!sinceOpen) return;
    const list = h('div', { class: 'since-list', role: 'log', 'aria-live': 'polite' });
    for (const g of summary.groups) {
      const sec = h('section', { class: replayInfo?.turns[replayInfo.index]?.turn === g.turn ? 'now' : '' });
      sec.append(h('h3', {}, seatMark(g.seat, 15), h('span', { text: g.you ? 'You' : g.name }), g.kind === 'ai' ? h('span', { class: 'tag', text: 'AI' }) : null));
      const ol = h('ol');
      for (const l of g.lines) ol.append(h('li', { class: revealed.has(l.key) ? '' : 'blind', text: l.text }));
      if (!g.lines.length) ol.append(h('li', { text: 'No changes' }));
      sec.append(ol);
      list.append(sec);
    }
    since.append(list);
    if (summary.totals.length && mode !== 'replay') {
      since.append(h('p', { class: 'foot' }, 'Cash since then: ', summary.totals.map((t, i) => [i ? ', ' : '', h('b', { text: t.name }), ` ${t.text}`])));
    }
    if (mode !== 'replay') since.append(h('button', { class: 'btn small', type: 'button', text: 'Got it', onClick: () => { sinceOpen = false; renderSince(); } }));
  }

  function renderBanner() {
    if (mode !== 'replay' || !replayInfo) { banner.hidden = true; return; }
    banner.hidden = false;
    clear(banner);
    const t = replayInfo.turns[replayInfo.index];
    const who = t ? (t.seat === seat() ? 'Your turn' : `${name(t.seat)}'s turn`) : 'The season turns';
    banner.append(t ? seatMark(t.seat, 22) : '',
      h('span', { class: 'txt' }, h('span', { class: 'who', text: `Replaying ${who}` }),
        h('span', { class: 'what', text: replayInfo.turns.length > 1 ? `${replayInfo.index + 1} of ${replayInfo.turns.length}` : 'since your last look' })),
      h('button', { class: 'btn small', type: 'button', text: 'List', 'aria-label': 'Show the list of events', onClick: () => { sinceOpen = true; renderSince(); since.querySelector('.since-list')?.focus?.(); } }),
      h('button', { class: 'btn small primary', type: 'button', text: 'Skip', 'aria-label': 'Skip the replay', onClick: skipReplay }));
  }

  function renderPlan() {
    plan.hidden = mode !== 'plan' || !!pending;
    if (plan.hidden) return;
    clear(plan);
    const { s, state, legal, remaining, crews } = current();
    const used = draft.actions.length;
    const cash = state.seats[s].cash, before = base.seats[s].cash;
    const bar = h('div', { class: 'draftbar slip' });
    const lines = h('ol', { class: 'drafted' });
    draft.actions.forEach((a, i) => lines.append(h('li', { text: M.draftLine(a, i === 0 ? base : M.tryPreview(base, s, draft.actions.slice(0, i)).state, s) })));
    append(bar, [h('div', { class: 'meta' },
      h('span', { class: 'pts', text: remaining > 0 ? `${remaining} ${remaining === 1 ? 'action' : 'actions'} left` : 'No actions left' }),
      h('span', { class: 'num', text: used ? `${M.signedMoney(cash - before)} · ${M.formatMoney(cash)} cash` : `${M.formatMoney(cash)} cash` })),
    used ? lines : null,
    h('div', { class: 'cluster' },
      h('button', { class: 'btn small', type: 'button', text: 'Undo', disabled: !used || busy, onClick: undo }),
      h('button', { class: 'btn small primary', type: 'button', text: busy ? 'Sending' : used ? 'End turn' : 'Pass', disabled: busy, onClick: endTurn }))]);
    const builds = crews.flatMap((c) => c.builds), moves = crews.flatMap((c) => c.moves);
    const cheapest = builds.length ? Math.min(...builds.map((b) => M.previewAction(base, s, draft.actions, b.action)?.cashDelta ?? 0).map((d) => -d)) : null;
    const devs = M.developOptions(legal, state);
    const ships = legal.filter((a) => a.type === 'ship').length;
    const open = state.contracts.filter((c) => !c.fulfilled).length;
    const card = (key, label, sub, on, extra = {}) => h('button', { class: `card${extra.primary ? ' primary' : ''}`, type: 'button', 'data-card': key, disabled: !on || remaining <= 0 || busy, style: extra.style, onClick: extra.onClick },
      cardIcon(key), h('span', { class: 'lbl', text: label }), h('span', { class: 'cost', text: sub }));
    const cards = h('div', { class: 'cards' },
      card('track', 'Lay Track', cheapest != null ? `from ${M.formatMoney(cheapest)}` : 'no segment in reach', builds.length > 0, { primary: true, style: '--r:-4deg;--y:6px', onClick: () => pickCrewFor('build') }),
      card('develop', 'Develop', devs.length ? `${devs[0].label} ${M.formatMoney(devs[0].cost)}` : 'no town in reach', devs.length > 0, { style: '--r:-1.3deg;--y:0px', onClick: () => (devs.length === 1 ? propose(devs[0].action) : openSheet('develop')) }),
      card('crew', 'Move Crew', moves.length ? '1 or 2 segments' : 'no move', moves.length > 0, { style: '--r:1.3deg;--y:0px', onClick: () => pickCrewFor('move') }),
      card('ship', 'Ship Freight', ships ? `${ships} ready of ${open}` : `${open} open`, true, { style: '--r:4deg;--y:6px', onClick: () => openSheet('contracts') }));
    plan.append(bar, cards);
  }

  function renderCard() {
    actcard.hidden = !pending || mode !== 'plan';
    if (actcard.hidden) return;
    clear(actcard);
    const { desc, info } = pending;
    const money = pending.action.type === 'ship'
      ? [['Payout', M.formatMoney(info.payout)], info.tolls ? ['Tolls to rivals', M.formatMoney(-info.tolls)] : null]
      : pending.action.type === 'issueBond' ? [['You receive', M.signedMoney(info.cashDelta)]]
        : [['Cost', M.formatMoney(-info.cashDelta)], info.rightOfWay ? ['Includes right of way', M.formatMoney(info.rightOfWay)] : null];
    actcard.append(
      h('p', { class: 'kind', text: desc.kind }),
      h('h2', { text: desc.title }),
      h('ul', { class: 'notes' }, desc.notes.map((n) => h('li', { text: n }))),
      h('dl', { class: 'money' }, money.filter(Boolean).map(([k, val]) => [h('dt', { text: k }), h('dd', { text: val })]),
        h('dt', { text: 'Cash after' }), h('dd', { text: M.formatMoney(info.cashAfter) })),
      h('div', { class: 'cluster' },
        h('button', { class: 'btn', type: 'button', text: 'Cancel', onClick: cancel }),
        h('button', { class: 'btn primary', type: 'button', text: 'Confirm', onClick: confirm })));
  }

  function renderWait() {
    const v = view();
    wait.hidden = mode !== 'wait' || v.status !== 'active' || v.currentSeat == null;
    if (wait.hidden) return;
    clear(wait);
    const cs = v.currentSeat, ai = v.seats[cs]?.kind === 'ai';
    wait.append(seatMark(cs, 22), h('span', { class: 'txt' },
      h('span', { class: 'who', text: `${name(cs)} ${ai ? 'is planning' : 'is planning their turn'}` }),
      h('span', { class: 'what', text: v.deadline && !ai ? `Their turn ends ${timeLeft(v.deadline)}. You will see it replayed here.` : 'You will see it replayed here.' })));
  }

  // ---- test hooks: read-only views of what the planner offers ----
  const testHooks = {
    get mode() { return mode; },
    options() {
      if (mode !== 'plan') return null;
      const { crews } = current();
      return { crews: crews.map((c) => ({ crewId: c.crewId, nodeId: c.nodeId, builds: c.builds.map((b) => b.edgeId), moves: c.moves.map((m) => m.toNodeId) })), selected };
    },
    get draft() { return draft.actions.map((a) => ({ ...a })); },
    get pending() { return pending ? { ...pending.action } : null; },
  };

  return {
    update() { if (!dead) { sync(); render(); } },
    openSheet, get mode() { return mode; },
    destroy() { dead = true; closeSheet(); unperf?.(); board?.dispose(); try { if (window.__westboundBoard === board) { delete window.__westboundBoard; delete window.__westboundPlay; } } catch { /* ignore */ } },
  };
}

function timeLeft(deadline, now = Date.now()) {
  const m = Math.max(0, Math.round((deadline - now) / 60000));
  if (m < 60) return `in ${m} min`;
  return `in ${Math.round(m / 60)} hr`;
}
