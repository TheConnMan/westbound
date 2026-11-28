// Westbound board: replays. The engine's events (docs/RULES.md, Replay events) group into beats: one map or lifecycle
// event and the ledger events that follow it. A beat flies the camera to the action, animates it on the board clock
// (track inks from pencil to colour and its pieces fold up on hinges; crews roll along their path; towns add cards;
// a train runs a shipment; a printed ledger slip rises beside the action), then bakes what it added. The view model
// changes at each beat's start; skip() applies the rest and settles every piece at once.
import * as THREE from 'three';
import * as K from './pieces.js';
import { MAP, pathAlong, arcLength, along, laneFrom } from './map.js';
import { seatStyle } from './palette.js';
import { hinged } from './cards.js';
import { LEVELS, crewKey, normSeason } from './state.js';

const TAG = 'replay';
const clamp = THREE.MathUtils.clamp;
export const OVERVIEW = { x: 0, z: -8, dist: 236 };

// Contract template terminals in RULES order (local first, then regional): contract IDs are `${round}~${template}`.
// Part of the topology the engine will export; swap with it.
const CONTRACT_ENDS = [
  ['omaha', 'north_platte'], ['sacramento', 'san_francisco'], ['kansas_city', 'abilene'], ['los_angeles', 'san_diego'], ['fort_worth', 'dodge_city'], ['portland', 'seattle'],
  ['abilene', 'denver'], ['north_platte', 'ogden'], ['dodge_city', 'pueblo'], ['tucson', 'los_angeles'], ['sacramento', 'virginia_city'], ['pueblo', 'leadville'],
  ['bismarck', 'deadwood'], ['boise', 'portland'], ['spokane', 'seattle'], ['ogden', 'san_francisco'],
];
const REASONS = { build: 'Track laid', rightOfWay: 'Right of way', develop: 'Improvement', toll: 'Toll', shipment: 'Freight paid', issueBond: 'Bond issued', repayBond: 'Bond repaid', rent: 'Rent', interest: 'Interest' };
const money = (n) => `${n < 0 ? '-' : '+'}$${Math.abs(n)}`;

/** events -> beats: each map or lifecycle event carries the ledger events after it */
export function toBeats(events) {
  const beats = [];
  for (const ev of events) {
    if (ev.type === 'ledgerChanged' && beats.length) beats.at(-1).ledger.push(ev);
    else if (ev.type === 'ledgerChanged') beats.push({ main: null, ledger: [ev] });
    else beats.push({ main: ev, ledger: [] });
  }
  return beats;
}

/** the view model change an event makes (pure bookkeeping, no visuals) */
export function applyEvent(vm, ev) {
  switch (ev?.type) {
    case 'crewMoved': vm.crews.set(crewKey(ev.owner, ev.crewId), ev.toNodeId); break;
    case 'trackBuilt': vm.track.set(ev.edgeId, ev.owner); if (ev.crewId != null) vm.crews.set(crewKey(ev.owner, ev.crewId), ev.toNodeId); break;
    case 'townDeveloped': vm.towns.set(ev.townId, { owner: ev.owner, improvement: ev.improvement }); break;
    case 'roundOpened': if (ev.season) vm.season = normSeason(ev.season); if (ev.closedEdgeIds) vm.closed = new Set(ev.closedEdgeIds); break;
    case 'turnOpened': vm.activeSeat = ev.nextSeat; break;
    default: break;
  }
}

/** where a shipment runs: its edges from the contract's origin (or the end the first edge does not share) */
export function shipmentPath(ev) {
  const ids = (ev.edgeIds || []).filter((id) => MAP.edges.has(id));
  if (!ids.length) return null;
  const e0 = MAP.edges.get(ids[0]);
  const tpl = Number(String(ev.contractId ?? '').split('~')[1]), ends = CONTRACT_ENDS[tpl];
  let from = ends && (ends[0] === e0.a || ends[0] === e0.b) ? ends[0] : ends && (ends[1] === e0.a || ends[1] === e0.b) && ids.length === 1 ? ends[1] : null;
  if (!from) {
    if (ids.length > 1) { const e1 = MAP.edges.get(ids[1]); from = e1.a === e0.a || e1.b === e0.a ? e0.b : e0.a; } else from = e0.a;
  }
  return pathAlong(ids, from);
}

const bboxOf = (pts) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, ext: Math.max(x1 - x0, (z1 - z0) * 1.25) }; };

export class Replayer {
  /** ctx: { stage, layer, ink (a Ribbons layer for track being laid), season() current shown season, prepareSeason(s),
   *  swapSeason(s) (synchronous), onEvent(ev, vm) } */
  constructor(ctx) { this.ctx = ctx; this.run = null; this.temps = new Set(); }
  get playing() { return !!this.run; }

  play(events, vm) {
    if (this.run) this.skip();
    const beats = toBeats(events || []);
    const { stage } = this.ctx;
    // the next season's scenery prints in the background while the replay runs
    let s = this.ctx.season();
    for (const ev of events || []) if (ev.type === 'roundOpened' && ev.season && normSeason(ev.season) !== s) { s = normSeason(ev.season); this.ctx.prepareSeason(s); }
    return new Promise((resolve) => {
      this.run = { beats, i: -1, vm, resolve, cleanups: [], timeline: [] };
      if (!beats.length) { this.finishRun(); return; }
      stage.after(0, () => this.next(), TAG);
    });
  }

  next() {
    const R = this.run; if (!R) return;
    this.endBeat();
    R.i++;
    if (R.i >= R.beats.length) { this.finishRun(); return; }
    const beat = R.beats[R.i], { stage } = this.ctx;
    const before = R.vm.season;
    applyEvent(R.vm, beat.main);
    R.cur = { beat, t0: stage.time, newKeys: [], crewMoved: false, marks: {} };
    for (const ev of [beat.main, ...beat.ledger]) if (ev) this.ctx.onEvent?.(ev, R.vm);
    const dur = this.beat(beat, before);
    R.timeline.push({ i: R.i, type: beat.main?.type ?? 'ledgerChanged', t0: stage.time, dur, marks: R.cur.marks });
    stage.after(dur, () => this.next(), TAG);
  }

  /** settle the beat that just ran: stop its movers, bake what it added */
  endBeat() {
    const R = this.run; if (!R?.cur) return;
    for (const f of R.cleanups.splice(0)) f();
    const { layer } = this.ctx;
    if (R.cur.newKeys.length) layer.bakeNew(R.cur.newKeys);
    if (R.cur.crewMoved) { layer.syncCrews(R.vm); layer.rebake({ crewsOnly: true }); }
    R.cur = null;
  }

  finishRun() {
    const R = this.run; if (!R) return;
    this.endBeat();
    this.run = null;
    R.resolve({ timeline: R.timeline, vm: R.vm });
  }

  /** jump to the settled end: apply the remaining events and put every piece where the final state wants it */
  skip() {
    const R = this.run; if (!R) return;
    const { stage, layer, ink } = this.ctx;
    stage.cancel(TAG);
    for (const f of R.cleanups.splice(0)) f();
    for (let i = R.i + 1; i < R.beats.length; i++) { const b = R.beats[i]; applyEvent(R.vm, b.main); for (const ev of [b.main, ...b.ledger]) if (ev) this.ctx.onEvent?.(ev, R.vm); }
    R.cur = null; R.i = R.beats.length;
    for (const h of this.temps) { stage.live.delete(h); h.group.parent?.remove(h.group); } this.temps.clear();
    ink.begin().end();
    if (this.ctx.season() !== R.vm.season) this.ctx.swapSeason(R.vm.season);
    stage.mixMood(R.vm.season, R.vm.season, 0);
    layer.sync(R.vm);
    stage.flyTo(stage.cam.x, stage.cam.z, stage.cam.dist, 0);
    this.run = null;
    R.resolve({ timeline: R.timeline, vm: R.vm, skipped: true });
  }

  // ---- beats: each schedules its animation from now and returns its duration ----
  beat(beat, prevSeason) {
    const ev = beat.main, rm = this.ctx.stage.reducedMotion;
    let d = 0, focus = null;
    switch (ev?.type) {
      case 'trackBuilt': [d, focus] = this.trackBeat(ev); break;
      case 'crewMoved': [d, focus] = this.crewBeat(ev); break;
      case 'townDeveloped': [d, focus] = this.townBeat(ev); break;
      case 'shipmentDelivered': [d, focus] = this.shipBeat(ev); break;
      case 'roundOpened': [d, focus] = this.roundBeat(ev, prevSeason); break;
      case 'turnOpened': [d, focus] = this.turnBeat(ev); break;
      case 'gameEnded': d = this.flyEnd(OVERVIEW.x, OVERVIEW.z, OVERVIEW.dist) + (rm ? 0.6 : 1.2); focus = OVERVIEW; break;
      default: d = 0; break;
    }
    if (beat.ledger.length) d = Math.max(d, this.ledgerTags(beat.ledger, focus, d) + (rm ? 0.5 : 0.8));
    return d;
  }
  /** fly and return how long the flight takes from now */
  flyEnd(x, z, dist, dur = null) { const s = this.ctx.stage; return s.flyTo(x, z, dist, dur) - s.time; }
  /** run fn(k) every step from t0 to t0 + T (seconds from now), k eased 0..1; stops on cleanup */
  tween(t0, T, fn, ease = true) {
    const s = this.ctx.stage, a = s.time + t0;
    const hook = (time) => { const k = T <= 0 ? 1 : clamp((time - a) / T, 0, 1); if (time >= a) fn(ease ? s.ease(k) : k); if (k >= 1) s.stepHooks.delete(hook); };
    s.stepHooks.add(hook);
    const busy = (time) => time < a + T + 0.05; s.busyHooks.add(busy);
    this.run.cleanups.push(() => { s.stepHooks.delete(hook); s.busyHooks.delete(busy); });
    if (T <= 0 && t0 <= 0) fn(1);
  }
  rise(h, delay, key, { up = true } = {}) {
    const s = this.ctx.stage;
    s.live.add(h);
    if (s.reducedMotion) { h.open = up ? 1 : 0; s.after(delay, () => { h.reset(up ? 1 : 0); s.invalidateShadows(); }, TAG); return; }
    h.set(up ? 1 : 0, delay);
    h.onStart = () => { s.flap(h.group, { size: h.size ?? 0.4, up, key }); h.onStart = null; };
  }
  liveDone(hs) { const s = this.ctx.stage; this.run.cleanups.push(() => { for (const h of hs) { h.reset(h.open); s.live.delete(h); } }); }

  trackBeat(ev) {
    const { stage, layer, ink } = this.ctx, R = this.run, rm = stage.reducedMotion;
    const e = MAP.edges.get(ev.edgeId); if (!e) return [0, null];
    const fly = this.flyEnd(e.mid[0], e.mid[1], clamp(40 + e.length * 1.5, 58, 120));
    // the printed track holds back this lane until the ink reaches its end
    layer.printTrack(R.vm, { except: ev.edgeId });
    const key = `track:${ev.edgeId}`;
    layer.remove(key);
    const p = layer.create(key, { kind: 'track', id: ev.edgeId, owner: ev.owner }, 0, { from: ev.fromNodeId });
    R.cur.newKeys.push(key);
    const line = laneFrom(e, ev.fromNodeId);
    ink.begin(); const pc = ink.strip(line, layer.atlas.rows.pencil).count; const sc = ink.strip(line, layer.atlas.rows[`seat${((ev.owner % 6) + 6) % 6}`]).count; ink.end(); ink.reveal(0);
    const tPencil = fly + (rm ? 0 : 0.1), tInk = tPencil + (rm ? 0.1 : 0.45), T = rm ? 0.15 : clamp(e.length / 9, 1.5, 2.8);
    R.cur.marks.ink = [stage.time + tInk, stage.time + tInk + T];
    stage.after(tPencil, () => { ink.reveal(pc); stage.requestRender(); }, TAG);
    for (const h of p.hinges) this.rise(h, tInk + T * clamp(h.along, 0, 1) + 0.06, key);
    this.liveDone(p.hinges);
    this.tween(tInk, T, (k) => { ink.reveal(pc + k * sc); stage.requestRender(); }, false);
    // the building crew rides the ink head across
    if (ev.crewId != null) this.rideCrew(ev.owner, ev.crewId, ev.fromNodeId, line, tInk, T);
    const end = tInk + T + (rm ? 0.2 : 1.0);
    this.run.cleanups.push(() => { ink.begin().end(); layer.printTrack(R.vm); });
    return [end, { x: e.mid[0], z: e.mid[1] }];
  }

  /** take a crew token out of its bake (creating it if new) so it can move */
  liveCrew(owner, crewId, atNode) {
    const { layer, stage } = this.ctx, k = crewKey(owner, crewId);
    let c = layer.crews.get(k);
    if (!c) { c = { owner, crewId, hinge: layer.crewToken(owner, crewId), nodeId: atNode }; layer.crews.set(k, c); const n = MAP.nodes.get(atNode); if (n) c.hinge.group.position.set(n.x, 0.03, n.z); }
    layer.rebake({ crewsOnly: true, exceptCrews: [k] });
    stage.live.add(c.hinge);
    this.run.cur.crewMoved = true;
    this.run.cleanups.push(() => { stage.live.delete(c.hinge); c.hinge.group.position.y = 0.03; c.hinge.pivot.scale.x = 1; });
    return c;
  }
  rideCrew(owner, crewId, fromNode, pts, t0, T) {
    const c = this.liveCrew(owner, crewId, fromNode), S = arcLength(pts), L = S.at(-1), g = c.hinge.group, piv = c.hinge.pivot, s = this.ctx.stage;
    const start = g.position.clone();
    const first = along(pts, S, 0);
    this.tween(0, Math.max(0.01, t0), (k) => { g.position.x = start.x + (first.x - start.x) * k; g.position.z = start.z + (first.z + 0.3 - start.z) * k; });
    this.tween(t0, T, (k) => {
      const p = along(pts, S, k * L);
      g.position.x = p.x; g.position.z = p.z + 0.3;
      g.position.y = 0.03 + (s.reducedMotion ? 0 : Math.abs(Math.sin(k * L * 1.6)) * 0.08 * (k > 0 && k < 1 ? 1 : 0));
      if (k > 0 && k < 1) piv.scale.x = p.dx > 0 ? -1 : 1;
      s.invalidateShadows();
    });
  }

  crewBeat(ev) {
    const { stage } = this.ctx, rm = stage.reducedMotion;
    const path = pathAlong(ev.edgeIds || [], ev.fromNodeId);
    if (path.pts.length < 2) return [0.3, null];
    const b = bboxOf(path.pts);
    const fly = this.flyEnd(b.x, b.z, clamp(36 + b.ext * 1.4, 58, 140));
    const L = arcLength(path.pts).at(-1), T = rm ? 0.2 : clamp(L / 13, 1.1, 2.8);
    this.rideCrew(ev.owner, ev.crewId, ev.fromNodeId, path.pts, fly + 0.15, T);
    return [fly + 0.15 + T + (rm ? 0.2 : 0.5), b];
  }

  townBeat(ev) {
    const { stage, layer } = this.ctx, R = this.run, rm = stage.reducedMotion;
    const n = MAP.nodes.get(ev.townId); if (!n) return [0, null];
    const fly = this.flyEnd(n.x, n.z + 2, 50);
    const had = new Set(ev.previousImprovement ? LEVELS[ev.previousImprovement] || [] : []);
    const all = [];
    let i = 0;
    for (const lv of LEVELS[ev.improvement] || []) {
      const key = `town:${ev.townId}:${lv}`;
      if (had.has(lv) && layer.pieces.get(key)?.owner === ev.owner) continue;
      layer.remove(key);
      const p = layer.create(key, { kind: 'town', id: ev.townId, level: lv, owner: ev.owner }, 0);
      R.cur.newKeys.push(key);
      for (const h of p.hinges) { this.rise(h, fly + 0.1 + i * (rm ? 0 : 0.2), `town:${ev.townId}`); all.push(h); i++; }
      R.cur.marks.rise = [stage.time + fly + 0.1, stage.time + fly + 0.1 + i * 0.2 + 0.6];
    }
    this.liveDone(all);
    return [fly + 0.1 + i * (rm ? 0 : 0.2) + (rm ? 0.3 : 1.1), { x: n.x, z: n.z }];
  }

  shipBeat(ev) {
    const { stage, layer, ink } = this.ctx, rm = stage.reducedMotion;
    const path = shipmentPath(ev); if (!path || path.pts.length < 2) return [0.3, null];
    const b = bboxOf(path.pts);
    const fly = this.flyEnd(b.x, b.z, clamp(34 + b.ext * 1.3, 60, 200));
    // the route prints as a pencil line under the train, then the train runs it
    ink.begin(); const pc = ink.strip(path.pts, layer.atlas.rows.pencil).count; ink.end(); ink.reveal(0);
    const S = arcLength(path.pts), L = S.at(-1), T = rm ? 0.2 : clamp(L / 20, 1.4, 3.4);
    const seat = seatStyle(ev.shipper);
    const h = hinged(layer.C.card(...K.trainPiece(seat)), { x: path.pts[0][0], z: path.pts[0][1], open: 0, scale: 1.6, size: 0.3 });
    layer.root.add(h.group); this.temps.add(h);
    this.rise(h, fly, `ship:${ev.contractId}`);
    this.tween(fly, rm ? 0.01 : 0.5, (k) => { ink.reveal(pc * k); stage.requestRender(); }, false);
    const t1 = fly + (rm ? 0 : 0.35);
    this.run.cur.marks.run = [stage.time + t1, stage.time + t1 + T];
    this.tween(t1, T, (k) => {
      const p = along(path.pts, S, k * L); h.group.position.x = p.x; h.group.position.z = p.z + 0.35;
      h.group.rotation.y = Math.atan2(-p.dz, p.dx); stage.invalidateShadows();
    });
    stage.after(t1 + T + 0.2, () => { if (rm) h.reset(0); else h.set(0); }, TAG);
    const gone = () => { stage.live.delete(h); h.group.parent?.remove(h.group); this.temps.delete(h); };
    stage.after(t1 + T + 1.0, gone, TAG);
    this.run.cleanups.push(() => ink.begin().end());
    return [t1 + T + (rm ? 0.2 : 0.6), { x: path.pts.at(-1)[0], z: path.pts.at(-1)[1] }];
  }

  roundBeat(ev, prevSeason) {
    const { stage, layer } = this.ctx, R = this.run, rm = stage.reducedMotion, to = normSeason(ev.season ?? prevSeason);
    const fly = this.flyEnd(OVERVIEW.x, OVERVIEW.z, OVERVIEW.dist);
    const T = rm ? 0 : 1.6, swap = fly + T * 0.5;
    R.cur.marks.light = [stage.time + fly, stage.time + fly + T]; R.cur.marks.fences = [stage.time + fly + T, stage.time + fly + T + 1.2];
    if (to !== prevSeason) this.tween(fly, T, (k) => stage.mixMood(prevSeason, to, k));
    // the page turns at the middle of the light change: the season's scenery and ground, the closures' hatch
    const fresh = [...R.vm.closed].filter((id) => !layer.pieces.has(`fence:${id}`) && MAP.edges.has(id));
    stage.after(swap, () => {
      if (this.ctx.season() !== to) this.ctx.swapSeason(to);
      for (const [k, p] of [...layer.pieces]) if (p.kind === 'fence' && !R.vm.closed.has(p.id)) layer.remove(k);
      layer.rebake();
      layer.printTrack(R.vm);
      stage.mixMood(prevSeason, to, rm ? 1 : 0.5);
    }, TAG);
    // then the snow fences of closed segments stand up across the map
    const all = [];
    fresh.forEach((id, i) => {
      const key = `fence:${id}`, p = layer.create(key, { kind: 'fence', id }, 0);
      R.cur.newKeys.push(key);
      for (const h of p.hinges) { this.rise(h, fly + T + 0.1 + i * (rm ? 0 : 0.06), `fence${Math.floor(i / 4)}`); all.push(h); }
    });
    this.liveDone(all);
    if (rm) stage.after(swap + 0.01, () => stage.mixMood(to, to, 0), TAG);
    return [fly + T + 0.1 + fresh.length * (rm ? 0 : 0.06) + (rm ? 0.4 : 1.2), OVERVIEW];
  }

  turnBeat(ev) {
    const { stage } = this.ctx, R = this.run;
    const pts = [...R.vm.crews].filter(([k]) => Number(k.split(':')[0]) === ev.nextSeat).map(([, id]) => MAP.nodes.get(id)).filter(Boolean).map((n) => [n.x, n.z]);
    if (!pts.length) return [0.3, null];
    const b = bboxOf(pts);
    const fly = this.flyEnd(b.x, b.z, clamp(70 + b.ext * 1.2, 80, 150));
    return [fly + (stage.reducedMotion ? 0.3 : 0.6), b];
  }

  /** the ledger as printed slips: one per seat, a line per change, rising beside the action and folding away */
  ledgerTags(ledger, focus, at) {
    const { stage, layer } = this.ctx, rm = stage.reducedMotion;
    const by = new Map();
    for (const ev of ledger) {
      if (!by.has(ev.owner)) by.set(ev.owner, []);
      const lines = by.get(ev.owner), label = REASONS[ev.reason] || ev.reason;
      if (ev.cashDelta) lines.push([label, money(ev.cashDelta)]);
      else if (ev.bondDelta) lines.push([label, `${ev.bondDelta > 0 ? '+' : '-'}${Math.abs(ev.bondDelta)} bond`]);
      if (ev.arrearsDelta) lines.push(['Arrears', money(-ev.arrearsDelta)]);
    }
    const f = focus || { x: stage.cam.x, z: stage.cam.z };
    const scale = clamp(stage.cam.dist / 46, 1.4, 3.2);
    let i = 0;
    const t = Math.max(0, at - (rm ? 0.1 : 0.5));
    for (const [owner, lines] of by) {
      if (!lines.length) continue;
      const rows = lines.slice(0, 4), w = 2.9, h = 0.5 + rows.length * 0.3;
      const card = layer.C.card(K.tagOutline(w, h), K.paintTag(seatStyle(owner), rows), { scale, back: 'kraft' });
      const x = f.x + 4.5 * scale / 1.6 + i * (w + 0.4) * scale, z = f.z + 1.5 + i * 0.8;
      const hg = hinged(card, { x, z, open: 0, scale, size: 0.25, yaw: -0.08 + i * 0.05 });
      layer.root.add(hg.group); this.temps.add(hg);
      hg.group.visible = false; stage.after(t + i * 0.12, () => { hg.group.visible = true; }, TAG);
      this.rise(hg, t + i * 0.12, 'ledger');
      stage.after(t + 2.0 + i * 0.1, () => { if (rm) hg.reset(0); else hg.set(0); }, TAG);
      stage.after(t + 2.9 + i * 0.1, () => { stage.live.delete(hg); hg.group.parent?.remove(hg.group); this.temps.delete(hg); }, TAG);
      i++;
    }
    return t + (rm ? 0.3 : 1.2);
  }
}
