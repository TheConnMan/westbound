import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyTurn, legalActions, activeSeat, EDGES, RULES_VERSION } from '../../src/app/engine.js';
import {
  toBoardState, replayFrom, lastSubmittedTurn, eventsFor, describeEvent, summarize, previewAction, crewOptions, contractRows,
  developOptions, ledgerOf, describeAction, sketchFor, loadDraft, saveDraft, clearDraft, reconcileDraft, standingsRows, seatName,
  signedMoney, seasonOf,
} from '../../src/app/play/model.js';

const ROUND_MONEY = /^[+-]?\$(0|[1-9]\d{0,2}(,\d{3})*)$/;
const isRoundMoney = (s) => ROUND_MONEY.test(s) && (s.endsWith('$0') || s.endsWith('0,000'));
const moneyIn = (text) => text.match(/[+-]?\$[\d,]+/g) ?? [];

const view = (seats, extra = {}) => ({
  yourSeat: 1, seats: seats.map((s, seat) => ({ seat, kind: 'human', userId: `u${seat}`, displayName: null, replayCursor: 0, ...s })), ...extra,
});

function opening() {
  const state = createGame({ seatCount: 2 }, 42);
  return { state, seat: activeSeat(state) };
}

test('engine state maps to the board view model: track, towns, crews, season, names', () => {
  const { state } = opening();
  const vm = toBoardState(state, (s) => ['Ann', 'Bob'][s]);
  assert.equal(vm.season, 'spring');
  assert.deepEqual(vm.seats, [{ seat: 0, name: 'Ann' }, { seat: 1, name: 'Bob' }]);
  assert.equal(vm.crews.length, 4);
  for (const s of state.seats) {
    assert.deepEqual(vm.crews.filter((c) => c.owner === s.seat).map((c) => [c.crewId, c.nodeId]), [[0, s.crews[0]], [1, s.crews[1]]]);
    assert.ok(vm.towns.some((t) => t.townId === s.homeCityId && t.owner === s.seat && t.improvement === 'office'), 'home office');
  }
  assert.equal(vm.track.length, 2, 'one owned spur each');
  assert.ok(vm.track.every((t) => EDGES.some((e) => e.id === t.edgeId)));
  // winter closures pass through
  assert.deepEqual(toBoardState({ ...state, season: 'winter', closedEdgeIds: ['a~b#1'] }).closedEdgeIds, ['a~b#1']);
});

test('replay starts after the later of the last submitted turn and the acknowledged cursor', () => {
  const turns = [
    { turn: 1, seat: 0, kind: 'human' }, { turn: 2, seat: 1, kind: 'human' }, { turn: 3, seat: 0, kind: 'ai' },
    { turn: 4, seat: 1, kind: 'timeout' }, { turn: 5, seat: 0, kind: 'human' },
  ];
  assert.equal(lastSubmittedTurn(turns, 1), 2, 'a timeout is not a submission');
  assert.equal(replayFrom(view([{}, {}]), turns), 2);
  assert.equal(replayFrom(view([{}, { replayCursor: 4 }]), turns), 4, 'cursor later than the last submission');
  assert.equal(replayFrom(view([{}, { replayCursor: 1 }]), turns), 2, 'submission later than the cursor');
  assert.equal(replayFrom(view([{}, {}]), []), 0);
});

test('a turn drawn here as a draft replays only from turnEnded; every event gets a key', () => {
  const t = { turn: 7, events: [{ type: 'trackBuilt' }, { type: 'ledgerChanged' }, { type: 'turnEnded' }, { type: 'turnOpened' }] };
  const u = { turn: 8, events: [{ type: 'turnEnded' }] };
  assert.deepEqual(eventsFor([t, u], { drawnTurn: 7 }).map((e) => [e.type, e.uiKey]), [['turnEnded', '7:2'], ['turnOpened', '7:3'], ['turnEnded', '8:0']]);
  assert.equal(eventsFor([t, u]).length, 5);
});

test('a real turn summarizes into who built, shipped and earned what, all in round money', () => {
  const { state, seat } = opening();
  const legal = legalActions(state, seat);
  const build = legal.find((a) => a.type === 'build');
  const ship = legal.find((a) => a.type === 'ship');
  const r = applyTurn(state, seat, [build, ship], 7);
  const v = view([{ displayName: 'Ann' }, { displayName: 'Bob' }], { yourSeat: 1 });
  const sum = summarize([{ turn: 1, seat, kind: 'human', events: r.events }], v);
  const lines = sum.groups[0].lines.map((l) => l.text);
  assert.match(lines[0], /^Ann laid track from \w/);
  assert.ok(lines.some((l) => /^Ann shipped \w+ from .* for \$\d/.test(l)), lines.join('\n'));
  assert.ok(sum.totals.length >= 1);
  for (const text of [...lines, ...sum.totals.map((t) => t.text)]) for (const m of moneyIn(text)) assert.ok(isRoundMoney(m), `${m} in "${text}"`);
  const ann = sum.totals.find((t) => t.seat === seat);
  const cashChange = r.state.seats[seat].cash - state.seats[seat].cash;
  assert.equal(ann.delta, cashChange, 'net equals the cash change over the turn');
  // the viewer's own seat reads as "You"
  const mine = summarize([{ turn: 1, seat, kind: 'human', events: r.events }], { ...v, yourSeat: seat });
  assert.match(mine.groups[0].lines[0].text, /^You laid track/);
  // a timeout reads as one
  const pass = applyTurn(state, seat, [], 1);
  assert.ok(summarize([{ turn: 1, seat, kind: 'timeout', events: pass.events }], v).groups[0].lines.some((l) => l.text === 'Ann ran out of time and passed'));
  assert.equal(describeEvent({ type: 'turnEnded', seat: 0, actionsUsed: 0 }, () => 'Ann'), 'Ann passed');
});

test('previewing a draft action gives its new events, cost and the cash after', () => {
  const { state, seat } = opening();
  const legal = legalActions(state, seat);
  const build = legal.find((a) => a.type === 'build');
  const info = previewAction(state, seat, [], build);
  assert.equal(info.events[0].type, 'trackBuilt');
  assert.ok(info.cashDelta < 0);
  assert.equal(info.cashAfter, state.seats[seat].cash + info.cashDelta);
  const ship = legal.find((a) => a.type === 'ship');
  const second = previewAction(state, seat, [build], ship);
  assert.equal(second.events[0].type, 'shipmentDelivered', 'only the new action\'s events');
  assert.ok(second.payout > 0);
  assert.equal(previewAction(state, seat, [build], { type: 'repayBond' }), null, 'rejected actions preview as null');
  const sk = sketchFor(build, info, state, seat);
  assert.deepEqual(sk, [{ type: 'Build', crewId: build.crewId, edgeId: build.edgeId, cost: -info.cashDelta }]);
  const shipSketch = sketchFor(ship, previewAction(state, seat, [], ship), state, seat);
  assert.equal(shipSketch[0].type, 'Ship');
  assert.ok(isRoundMoney(shipSketch[0].label));
});

test('crew options group builds by segment and moves by destination, shortest path first', () => {
  const { state, seat } = opening();
  const legal = legalActions(state, seat);
  const opts = crewOptions(legal, state, seat);
  assert.equal(opts.length, 2);
  const home = state.seats[seat].crews[0];
  for (const c of opts) {
    assert.equal(c.nodeId, home);
    assert.ok(c.builds.length > 0 && c.moves.length > 0);
    assert.equal(new Set(c.moves.map((m) => m.toNodeId)).size, c.moves.length, 'one move per destination');
    for (const m of c.moves) {
      const longer = legal.filter((a) => a.type === 'move' && a.crewId === c.crewId && a.edgePath.length < m.edgePath.length);
      // no shorter legal path reaches the same place
      for (const a of longer) { let at = home; for (const id of a.edgePath) { const e = EDGES.find((x) => x.id === id); at = e.endpoints[0] === at ? e.endpoints[1] : e.endpoints[0]; } assert.notEqual(at, m.toNodeId); }
    }
    for (const b of c.builds) assert.notEqual(b.toNodeId, home);
  }
});

test('contract rows: payout for this seat, ready ones first, shipped ones last', () => {
  const { state, seat } = opening();
  const legal = legalActions(state, seat);
  const rows = contractRows(state, seat, legal);
  assert.equal(rows.length, state.contracts.length);
  assert.equal(rows[0].status, 'ready');
  assert.ok(rows[0].action);
  assert.ok(rows.every((r) => r.payout >= 0 && r.originName && r.destinationName));
  const ship = rows[0].action;
  const after = applyTurn(state, seat, [ship], 3).state;
  const shipped = contractRows(after, seat, []).find((r) => r.id === ship.contractId);
  assert.equal(shipped.status, 'shipped');
  assert.equal(contractRows(after, seat, []).at(-1).status, 'shipped');
});

test('develop options, the ledger and action descriptions', () => {
  const { state, seat } = opening();
  const legal = legalActions(state, seat);
  const dev = developOptions(legal, state);
  assert.ok(dev.length >= 1);
  assert.equal(dev[0].from, 'office');
  assert.equal(dev[0].label, 'Depot');
  const led = ledgerOf(state, seat, legal);
  assert.equal(led.cash, 5);
  assert.ok(led.issue && !led.repay);
  const d = describeAction(legal.find((a) => a.type === 'build'), state, seat);
  assert.equal(d.kind, 'Lay track');
  assert.match(d.title, /^\w[\w ]+ to \w/);
  for (const a of legal) { const x = describeAction(a, state, seat); assert.ok(x.kind && x.title, JSON.stringify(a)); for (const n of x.notes) for (const m of moneyIn(n)) assert.ok(isRoundMoney(m)); }
});

test('drafts persist per game and turn, and drop when the turn, seat or rules change', () => {
  const mem = new Map();
  const store = { get: (k) => mem.get(k) ?? null, set: (k, v) => mem.set(k, v), remove: (k) => mem.delete(k) };
  const draft = { turn: 4, seat: 1, rulesVersion: RULES_VERSION, actions: [{ type: 'issueBond' }], requestId: null };
  saveDraft(store, 'g1', draft);
  assert.deepEqual(loadDraft(store, 'g1', { turn: 4, seat: 1, rulesVersion: RULES_VERSION }), draft);
  assert.equal(loadDraft(store, 'g1', { turn: 6, seat: 1, rulesVersion: RULES_VERSION }), null, 'the turn changed');
  assert.equal(loadDraft(store, 'g1', { turn: 4, seat: 0, rulesVersion: RULES_VERSION }), null);
  assert.equal(loadDraft(store, 'g1', { turn: 4, seat: 1, rulesVersion: 'other' }), null);
  assert.equal(loadDraft(store, 'g2', { turn: 4, seat: 1, rulesVersion: RULES_VERSION }), null);
  mem.set('wb.draft.g1', '{not json');
  assert.equal(loadDraft(store, 'g1', { turn: 4, seat: 1, rulesVersion: RULES_VERSION }), null);
  saveDraft(store, 'g1', { ...draft, actions: [] });
  assert.equal(mem.size, 0, 'an empty draft is not stored');
  saveDraft(store, 'g1', draft); clearDraft(store, 'g1');
  assert.equal(mem.size, 0);
});

test('a draft survives the game moving only if it is still your turn and still legal', () => {
  const { state, seat } = opening();
  const build = legalActions(state, seat).find((a) => a.type === 'build');
  assert.deepEqual(reconcileDraft(state, seat, [build], true), { keep: true, actions: [build] });
  assert.deepEqual(reconcileDraft(state, seat, [build], false), { keep: false, actions: [] });
  const taken = applyTurn(state, seat, [build], 1).state;   // the same segment is now owned
  const back = { ...taken, round: 0, slot: 0, turn: 0 };      // pretend it is this seat's turn again
  assert.equal(reconcileDraft(back, seat, [build], true).keep, false);
});

test('standings carry names and every component as round money', () => {
  const { state } = opening();
  const v = view([{ displayName: 'Ann' }, { kind: 'ai', userId: null }], { yourSeat: 0 });
  const rows = standingsRows(state, v);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.rank).sort(), [1, 2]);
  assert.ok(rows.find((r) => r.seat === 0).you);
  assert.equal(rows.find((r) => r.seat === 1).name, 'AI seat 2');
  for (const r of rows) for (const m of Object.values(r.money)) assert.ok(isRoundMoney(m), m);
  assert.equal(seatName(v, 5), 'Seat 6');
  assert.equal(signedMoney(2), '+$20,000');
  assert.equal(signedMoney(-1), '-$10,000');
  assert.deepEqual(seasonOf(state), { season: 'Spring', year: '1867', round: '1 of 16' });
});
