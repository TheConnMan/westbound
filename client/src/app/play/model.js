// The turn UI's pure core: engine state and server records in, plain data out. No DOM, no network, no three.js.
// Every amount shown to players goes through the engine's formatMoney (round multiples of $10,000).
import {
  ACTION_BUDGET, BOND_AMOUNT, CONTRACT_TEMPLATES, EDGE_BY_ID, IMPROVEMENT_COST, MAX_BONDS, NODE_BY_ID, TOTAL_ROUNDS,
  computeAdjustedPayout, findBestFreightRoute, formatMoney, getBondInterest, previewTurn, score,
} from '../engine.js';

export { formatMoney };

export const IMPROVEMENT_LABEL = { office: 'Office', depot: 'Depot', grain_elevator: 'Grain Elevator', freight_yard: 'Freight Yard' };
export const SEASON_LABEL = { spring: 'Spring', summer: 'Summer', fall: 'Fall', winter: 'Winter' };
const CARGO_LABEL = { grain: 'Grain', cattle: 'Cattle', mail: 'Mail', timber: 'Timber', supplies: 'Supplies' };
const TIER_LABEL = { 1: 'Level grade', 2: 'Hill grade', 3: 'Mountain grade' };
const ACTION_KIND = { move: 'Move crew', build: 'Lay track', develop: 'Develop', ship: 'Ship freight', issueBond: 'Issue a bond', repayBond: 'Repay a bond' };

export const nodeName = (id) => NODE_BY_ID[id]?.name ?? String(id);
/** "+$20,000" for gains, "-$10,000" for costs, "$0" for nothing */
export const signedMoney = (units) => (units > 0 ? `+${formatMoney(units)}` : formatMoney(units));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const other = (edgeId, nodeId) => { const [a, b] = EDGE_BY_ID[edgeId].endpoints; return a === nodeId ? b : a; };

// ---- seats ------------------------------------------------------------------------------------------------------

/** The name players see for a seat: the occupant's display name, else a plain seat label. */
export function seatName(view, seat) {
  const s = view?.seats?.[seat];
  if (s?.displayName) return s.displayName;
  if (s?.kind === 'ai') return `AI seat ${seat + 1}`;
  return `Seat ${seat + 1}`;
}
/** "You" for the viewer's seat, else the seat's name: for sentences in replay lines. */
export const whoIs = (view, seat) => (seat === view?.yourSeat ? 'You' : seatName(view, seat));

/** Season and year of a state, "Fall 1867"; round as "3 of 16". */
export function seasonOf(state) {
  if (!state) return { season: '', year: '', round: '' };
  return { season: SEASON_LABEL[state.season] ?? state.season, year: String(state.year), round: `${Math.min(state.round + 1, TOTAL_ROUNDS)} of ${TOTAL_ROUNDS}` };
}

// ---- engine state -> board view model ------------------------------------------------------------------------------

/**
 * The board's setState input from an engine state. `names` maps seat -> display name.
 * @param {any} state engine GameState
 * @param {(seat: number) => string} [name]
 */
export function toBoardState(state, name = (seat) => `Seat ${seat + 1}`) {
  return {
    season: state.season,
    closedEdgeIds: [...state.closedEdgeIds],
    seats: state.seats.map((s) => ({ seat: s.seat, name: name(s.seat) })),
    track: Object.entries(state.trackOwners).filter(([, owner]) => owner !== null).map(([edgeId, owner]) => ({ edgeId, owner })),
    towns: Object.entries(state.towns).filter(([, t]) => t !== null).map(([townId, t]) => ({ townId, owner: t.owner, improvement: t.improvement })),
    crews: state.seats.flatMap((s) => s.crews.map((nodeId, crewId) => ({ owner: s.seat, crewId, nodeId }))),
  };
}

// ---- replay window ---------------------------------------------------------------------------------------------------

/** The last turn this seat submitted itself (timeouts and AI turns do not count). 0 when none. */
export function lastSubmittedTurn(turns, seat) {
  let last = 0;
  for (const t of turns) if (t.seat === seat && t.kind === 'human' && t.turn > last) last = t.turn;
  return last;
}
/** Replay starts after the later of the viewer's last submitted turn and their acknowledged replay cursor. */
export function replayFrom(view, turns) {
  if (view?.yourSeat == null) return turns.at(-1)?.turn ?? 0;
  const cursor = view.seats?.[view.yourSeat]?.replayCursor ?? 0;
  return Math.max(lastSubmittedTurn(turns, view.yourSeat), cursor);
}
export const latestTurnOf = (turns) => turns.at(-1)?.turn ?? 0;

/**
 * The events to animate for a run of turns. A turn this client already drew as a draft (submitted from here) plays
 * only from its turnEnded event: the actions are on the board already. Each event gets a `uiKey` for the list view.
 */
export function eventsFor(turns, { drawnTurn = null } = {}) {
  const out = [];
  for (const t of turns) {
    let from = 0;
    if (t.turn === drawnTurn) { from = t.events.findIndex((e) => e.type === 'turnEnded'); if (from < 0) from = t.events.length; }
    t.events.forEach((ev, i) => { if (i >= from) out.push({ ...ev, uiKey: `${t.turn}:${i}`, serverTurn: t.turn }); });
  }
  return out;
}

// ---- describing events -----------------------------------------------------------------------------------------------

/**
 * One plain sentence for an event, or null when another line already says it (a build's own cost, for instance).
 * @param {any} ev @param {(seat: number) => string} who  "You" or the seat's name
 */
export function describeEvent(ev, who) {
  switch (ev.type) {
    case 'crewMoved': return `${who(ev.owner)} moved a crew from ${nodeName(ev.fromNodeId)} to ${nodeName(ev.toNodeId)}`;
    case 'trackBuilt': return `${who(ev.owner)} laid track from ${nodeName(ev.fromNodeId)} to ${nodeName(ev.toNodeId)}`;
    case 'townDeveloped': return ev.previousImprovement
      ? `${who(ev.owner)} built a ${IMPROVEMENT_LABEL[ev.improvement]} in ${nodeName(ev.townId)}`
      : `${who(ev.owner)} opened an Office in ${nodeName(ev.townId)}`;
    case 'shipmentDelivered': {
      const tpl = CONTRACT_TEMPLATES[Number(String(ev.contractId).split('~')[1])];
      const cargo = tpl ? CARGO_LABEL[tpl.cargo].toLowerCase() : 'freight';
      const route = tpl ? ` from ${nodeName(tpl.origin)} to ${nodeName(tpl.destination)}` : '';
      const tolls = (ev.tolls ?? []).reduce((a, t) => a + t.amount, 0);
      return `${who(ev.shipper)} shipped ${cargo}${route} for ${formatMoney(ev.payout)}${tolls ? `, paying ${formatMoney(tolls)} in tolls` : ''}`;
    }
    case 'ledgerChanged':
      switch (ev.reason) {
        case 'rent': return `${who(ev.owner)} collected ${formatMoney(ev.cashDelta)} in rent`;
        case 'interest': return `${who(ev.owner)} paid ${formatMoney(-ev.cashDelta)} bond interest${ev.arrearsDelta > 0 ? `, ${formatMoney(ev.arrearsDelta)} left owing` : ''}`;
        case 'issueBond': return `${who(ev.owner)} issued a bond for ${formatMoney(ev.cashDelta)}`;
        case 'repayBond': return `${who(ev.owner)} repaid a bond for ${formatMoney(-ev.cashDelta)}`;
        case 'toll': return ev.cashDelta > 0 ? `${who(ev.owner)} earned ${formatMoney(ev.cashDelta)} in tolls` : null;
        case 'rightOfWay': return `${who(ev.owner)} paid a ${formatMoney(-ev.cashDelta)} right-of-way fee`;
        default: return null;
      }
    case 'turnEnded': return ev.actionsUsed === 0 ? `${who(ev.seat)} passed` : null;
    case 'roundOpened': {
      const s = `${SEASON_LABEL[ev.season] ?? ev.season} ${ev.year} began with ${plural(ev.contractIds.length, 'new contract')}`;
      return ev.closedEdgeIds.length ? `${s}; snow closes ${plural(ev.closedEdgeIds.length, 'high pass segment')}` : s;
    }
    case 'gameEnded': return 'The last turn of winter 1893 is done: the game is over';
    default: return null;
  }
}

/**
 * "Since your last turn": per turn, who did what, with the event key of each line (to reveal lines as the replay
 * reaches them), and every seat's net cash change over the whole run.
 */
export function summarize(turns, view) {
  const who = (seat) => whoIs(view, seat);
  const groups = [];
  const net = new Map();
  for (const t of turns) {
    const lines = [];
    t.events.forEach((ev, i) => {
      if (ev.type === 'ledgerChanged') net.set(ev.owner, (net.get(ev.owner) ?? 0) + ev.cashDelta);
      let text = describeEvent(ev, who);
      if (ev.type === 'turnEnded' && ev.actionsUsed === 0 && t.kind === 'timeout') text = `${who(t.seat)} ran out of time and passed`;
      if (text) lines.push({ key: `${t.turn}:${i}`, text });
    });
    groups.push({ turn: t.turn, seat: t.seat, kind: t.kind, name: seatName(view, t.seat), you: t.seat === view?.yourSeat, lines });
  }
  const totals = [...net].filter(([, d]) => d !== 0).sort((a, b) => a[0] - b[0])
    .map(([seat, delta]) => ({ seat, name: whoIs(view, seat), delta, text: signedMoney(delta) }));
  return { groups, totals, count: groups.reduce((a, g) => a + g.lines.length, 0) };
}

// ---- planning ---------------------------------------------------------------------------------------------------------

/** Preview a draft; null if the engine rejects it. */
export function tryPreview(state, seat, actions) {
  try { return previewTurn(state, seat, actions); } catch { return null; }
}

/**
 * What adding `action` to `draft` does: the new events (to ink in), this seat's cash change, payout and tolls.
 * Returns null when the engine rejects it.
 */
export function previewAction(state, seat, draft, action) {
  const before = tryPreview(state, seat, draft);
  const after = before && tryPreview(state, seat, [...draft, action]);
  if (!after) return null;
  const events = after.events.slice(before.events.length);
  let cashDelta = 0, payout = 0, tolls = 0, rightOfWay = 0;
  for (const ev of events) {
    if (ev.type === 'ledgerChanged' && ev.owner === seat) {
      cashDelta += ev.cashDelta;
      if (ev.reason === 'rightOfWay') rightOfWay -= ev.cashDelta;
    }
    if (ev.type === 'shipmentDelivered') { payout = ev.payout; tolls = ev.tolls.reduce((a, t) => a + t.amount, 0); }
  }
  return { events, cashDelta, payout, tolls, rightOfWay, cashAfter: after.state.seats[seat].cash, preview: after };
}

/** Per crew: where it stands and what it may do next (builds by segment, moves by destination, shortest path first). */
export function crewOptions(legal, state, seat) {
  const crews = state.seats[seat].crews;
  const out = crews.map((nodeId, crewId) => ({ crewId, nodeId, builds: [], moves: [] }));
  const seen = out.map(() => new Map());
  for (const a of legal) {
    const c = out[a.crewId];
    if (a.type === 'build' && c) c.builds.push({ action: a, edgeId: a.edgeId, toNodeId: other(a.edgeId, c.nodeId) });
    if (a.type === 'move' && c) {
      let at = c.nodeId;
      for (const id of a.edgePath) at = other(id, at);
      const prev = seen[a.crewId].get(at);
      if (!prev || a.edgePath.length < prev.action.edgePath.length) seen[a.crewId].set(at, { action: a, toNodeId: at, edgePath: a.edgePath });
    }
  }
  out.forEach((c, i) => { c.moves = [...seen[i].values()]; });
  return out;
}

/** This round's contracts for the tray: route, cargo, the payout this seat would get, and whether it can ship now. */
export function contractRows(state, seat, legal) {
  const rows = state.contracts.map((c) => {
    const tpl = CONTRACT_TEMPLATES[c.templateIndex];
    const action = legal.find((a) => a.type === 'ship' && a.contractId === c.id) ?? null;
    const route = c.fulfilled ? null : findBestFreightRoute(state, seat, tpl.origin, tpl.destination);
    let status = 'ready';
    if (c.fulfilled) status = 'shipped';
    else if (!action) status = route ? 'blocked' : 'no-route';
    return {
      id: c.id, kind: tpl.kind, cargo: tpl.cargo, cargoLabel: CARGO_LABEL[tpl.cargo], origin: tpl.origin, destination: tpl.destination,
      originName: nodeName(tpl.origin), destinationName: nodeName(tpl.destination),
      payout: computeAdjustedPayout(state, seat, c.templateIndex), fulfilled: c.fulfilled, action, status,
      routeEdgeIds: route?.edgeIds ?? [], tolls: route?.totalTolls ?? 0,
    };
  });
  const order = { ready: 0, blocked: 1, 'no-route': 2, shipped: 3 };
  return rows.sort((a, b) => order[a.status] - order[b.status]);
}
export const CONTRACT_STATUS = {
  ready: 'Ready to ship',
  blocked: 'Needs your track or town at one end',
  'no-route': 'No open track joins them yet',
  shipped: 'Shipped this season',
};

/** Develop choices from the legal list: town, improvement, price. */
export function developOptions(legal, state) {
  return legal.filter((a) => a.type === 'develop').map((a) => ({
    action: a, townId: a.townId, townName: nodeName(a.townId), improvement: a.improvement, label: IMPROVEMENT_LABEL[a.improvement],
    from: state.towns[a.townId]?.improvement ?? null, cost: IMPROVEMENT_COST[a.improvement],
  }));
}

/** The seat's books for the ledger sheet. */
export function ledgerOf(state, seat, legal) {
  const s = state.seats[seat];
  return {
    cash: s.cash, bonds: s.bonds, maxBonds: MAX_BONDS, arrears: s.arrears, interest: getBondInterest(s.bonds), bondAmount: BOND_AMOUNT,
    issue: legal.find((a) => a.type === 'issueBond') ?? null, repay: legal.find((a) => a.type === 'repayBond') ?? null,
  };
}

/** A paper card's words for an action: what kind, what exactly, and the notes a player needs to decide. */
export function describeAction(action, state, seat) {
  const kind = ACTION_KIND[action.type] ?? action.type;
  const crews = state.seats[seat].crews;
  switch (action.type) {
    case 'build': {
      const e = EDGE_BY_ID[action.edgeId], from = crews[action.crewId], to = other(action.edgeId, from);
      const notes = [TIER_LABEL[e.tier]];
      if (e.bridge) notes.push(state.season === 'spring' ? 'Bridge, dearer in the spring floods' : 'Bridge');
      if (e.winterClosed) notes.push('Snow closes it in winter');
      if (e.rightOfWay === 'L') notes.push('Crosses Lakota treaty lands: a right-of-way fee leaves the game');
      if (e.rightOfWay === 'S') notes.push('Crosses Eastern Shoshone lands: a right-of-way fee leaves the game');
      if (e.doubleTrack) notes.push('A second lane stays open to rivals');
      return { kind, title: `${nodeName(from)} to ${nodeName(to)}`, notes };
    }
    case 'move': {
      let at = crews[action.crewId];
      for (const id of action.edgePath) at = other(id, at);
      return { kind, title: `Crew ${action.crewId + 1} to ${nodeName(at)}`, notes: [`${plural(action.edgePath.length, 'segment')}, no charge`] };
    }
    case 'develop': {
      const notes = [];
      if (action.improvement === 'office') notes.push('Claims the town for the game');
      else notes.push(`Pays ${formatMoney(1)} rent at the start of each of your turns`);
      if (action.improvement === 'grain_elevator') notes.push(`Adds ${formatMoney(2)} to your grain shipments to or from here`);
      if (action.improvement === 'freight_yard') notes.push(`Adds ${formatMoney(2)} to your other freight to or from here`);
      return { kind, title: `${IMPROVEMENT_LABEL[action.improvement]} in ${nodeName(action.townId)}`, notes };
    }
    case 'ship': {
      const c = state.contracts.find((x) => x.id === action.contractId);
      const tpl = c && CONTRACT_TEMPLATES[c.templateIndex];
      return { kind, title: tpl ? `${CARGO_LABEL[tpl.cargo]}, ${nodeName(tpl.origin)} to ${nodeName(tpl.destination)}` : action.contractId, notes: ['Runs on open track; rivals earn their tolls'] };
    }
    case 'issueBond': return { kind, title: `${formatMoney(BOND_AMOUNT)} now`, notes: [`${formatMoney(1)} interest at each of your turns`, `Counts ${formatMoney(-BOND_AMOUNT)} against your final score until repaid`] };
    case 'repayBond': return { kind, title: `Pay back ${formatMoney(BOND_AMOUNT)}`, notes: [`Saves ${formatMoney(1)} interest a turn`] };
    default: return { kind, title: '', notes: [] };
  }
}

/** Board sketch items for a pending action (the board prints the cost slips). */
export function sketchFor(action, info, state, seat) {
  switch (action.type) {
    case 'build': return [{ type: 'Build', crewId: action.crewId, edgeId: action.edgeId, cost: -info.cashDelta }];
    case 'move': return [{ type: 'Move', crewId: action.crewId, edgePath: action.edgePath, label: 'Move' }];
    case 'develop': return [{ type: 'Develop', townId: action.townId, improvement: action.improvement, cost: -info.cashDelta }];
    case 'ship': {
      const ev = info.events.find((e) => e.type === 'shipmentDelivered');
      const c = state.contracts.find((x) => x.id === action.contractId);
      const tpl = c && CONTRACT_TEMPLATES[c.templateIndex];
      return ev ? [{ type: 'Ship', contractId: action.contractId, edgeIds: ev.edgeIds, fromNodeId: tpl?.origin, label: signedMoney(info.cashDelta) }] : [];
    }
    default: return [];
  }
}

/** A short line for a drafted action in the draft bar. */
export function draftLine(action, state, seat) {
  const d = describeAction(action, state, seat);
  return `${d.kind}: ${d.title}`;
}

// ---- drafts kept across reloads ------------------------------------------------------------------------------------------

export const draftKey = (gameId) => `wb.draft.${gameId}`;
/**
 * The stored draft for this turn, or null. A draft is kept only for the turn, seat and rules version it was made in.
 * @param {{ get(k: string): string|null }} store
 */
export function loadDraft(store, gameId, { turn, seat, rulesVersion }) {
  let rec = null;
  try { rec = JSON.parse(store.get(draftKey(gameId)) ?? 'null'); } catch { rec = null; }
  if (!rec || !Array.isArray(rec.actions)) return null;
  if (rec.turn !== turn || rec.seat !== seat || rec.rulesVersion !== rulesVersion) return null;
  return { turn: rec.turn, seat: rec.seat, rulesVersion: rec.rulesVersion, actions: rec.actions.slice(0, ACTION_BUDGET), requestId: typeof rec.requestId === 'string' ? rec.requestId : null };
}
/** @param {{ set(k: string, v: string): void, remove(k: string): void }} store */
export function saveDraft(store, gameId, draft) {
  if (!draft.actions.length && !draft.requestId) { store.remove(draftKey(gameId)); return; }
  store.set(draftKey(gameId), JSON.stringify(draft));
}
export function clearDraft(store, gameId) { store.remove(draftKey(gameId)); }

/**
 * After the game moved under a draft: keep it if it is still this seat's turn and the engine still accepts every
 * action from the new state; otherwise drop it. Returns { keep, actions }.
 */
export function reconcileDraft(state, seat, actions, isYourTurn) {
  if (!actions.length) return { keep: true, actions: [] };
  if (!isYourTurn) return { keep: false, actions: [] };
  return tryPreview(state, seat, actions) ? { keep: true, actions } : { keep: false, actions: [] };
}

// ---- standings --------------------------------------------------------------------------------------------------------

/** Standings with names and every score component as money. */
export function standingsRows(state, view) {
  return score(state).standings.map((s) => ({
    ...s, name: seatName(view, s.seat), you: s.seat === view?.yourSeat,
    money: {
      total: formatMoney(s.total), cash: formatMoney(s.cash), cityValue: formatMoney(s.cityValue), townLevels: formatMoney(s.townLevels),
      bondPenalty: formatMoney(-s.bondPenalty), arrears: formatMoney(-s.arrears),
    },
  }));
}
