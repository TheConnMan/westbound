// Westbound board: the module the game client uses. createBoard(container, opts) builds the stage, prints the map for
// the season, bakes it, and returns the board API:
//
//   board.setState({ season, closedEdgeIds, seats: [{ seat, name }], track: [{ edgeId, owner }],
//                    towns: [{ townId, owner, improvement }], crews: [{ owner, crewId, nodeId }] })
//   board.play(events) -> Promise<{ timeline, vm }>     replay engine events (docs/RULES.md, Replay events)
//   board.skip()                                        jump to the settled end of the running replay
//   board.sketch(draftActions, { seat })                pencil sketch of a draft (Move, Build, Develop, Ship) with costs
//   board.clearSketch(); board.commitSketch() -> Promise ink the sketch in (plays it as events)
//   board.pick(x, y) -> { kind: 'crew'|'node'|'edge', ... } | null    x, y in CSS px from the canvas's top left
//   board.onTap(fn(hit, x, y))                          taps (not drags) on the board
//   board.highlight({ nodeIds, edgeIds }) / board.highlight(null)    inked dashed rings and dashes on legal targets
//   board.screenPoint(nodeId | { crew: [owner, crewId] } | { edgeId }) -> { x, y } | null    where it sits on screen
//   board.flyTo(target, dist, { lift }) / board.overview()   camera; target is a node ID or { x, z }
//   board.reducedMotion (get, set), board.stats(), board.dispose()
//
// The view model is the board's own; it is not the engine's state. The map is the engine's map data (see map.js).
// Costs and payouts are engine units; every label prints them through the engine's formatMoney.
import { createStage } from './stage.js';
import { SEASONS, SEASON_ORDER } from './palette.js';
import { buildScenery } from './scenery.js';
import { printGround } from './ground.js';
import { bake, disposeCards } from './bake.js';
import { StateLayer, toVM, emptyVM, crewKey, normSeason, LEVELS } from './state.js';
import { Replayer, OVERVIEW } from './replay.js';
import { Ribbons, overlayMaterial, makeSketchAtlas, labelQuad } from './overlay.js';
import { MAP, pathAlong, laneFrom, distTo, along, arcLength } from './map.js';
import { formatMoney } from '../../../packages/engine/src/money.ts';

const IMPROVEMENT_NAMES = { office: 'Office', depot: 'Depot', grain_elevator: 'Grain elevator', freight_yard: 'Freight yard' };
const NEXT_LEVEL = { null: 'office', office: 'depot', depot: 'grain_elevator' };
const sceneryChunk = (x, z) => `${Math.floor((x + 104) / 70)}:${Math.floor((z + 156) / 99)}`;
const idle = () => new Promise((r) => setTimeout(r, 0));

export async function createBoard(container, opts = {}) {
  const phone = opts.phone ?? (Math.min(innerWidth, innerHeight) < 700);
  const prefersReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let season = normSeason(opts.season ?? opts.state?.season ?? 'autumn');
  if (!SEASONS[season]) season = 'autumn';
  const stage = createStage(container, { phone, season, reducedMotion: opts.reducedMotion ?? prefersReduced });
  const Q = stage.quality;
  const layer = new StateLayer(stage);
  const ink = new Ribbons(stage.scene, overlayMaterial(layer.atlas.texture, 1), { y: 0.016, order: 2, name: 'ink' });
  const marks = new Ribbons(stage.scene, overlayMaterial(layer.atlas.texture, 2), { y: 0.02, order: 3, name: 'highlight' });
  const sketchMat = overlayMaterial(null, 3);
  const pencil = new Ribbons(stage.scene, sketchMat, { y: 0.024, order: 4, name: 'sketch' });
  // cost slips draw over standing cards: a town's buildings must never hide what an action costs
  const slipMat = overlayMaterial(null, 4); slipMat.depthTest = false;
  const slips = new Ribbons(stage.scene, slipMat, { y: 0.026, order: 20, name: 'sketch-slips' });
  const timing = { scenery: {}, ground: {} };

  // ---- seasons: scenery and ground printed per season; the next one prints in the background ----
  const builds = new Map();
  let shown = null;
  function build(s) {
    if (builds.has(s)) return builds.get(s);
    const S = SEASONS[s], paper = stage.paperFor(S.stock);
    const b = { season: s, S, paper, gen: buildScenery({ S, season: s, paper, res: Q.res, phone }), roots: null, baked: null, ground: null, ms: 0 };
    builds.set(s, b);
    return b;
  }
  /** advance a season's build; returns true once it is complete */
  function advance(b, budget = Infinity) {
    const t0 = performance.now();
    while (!b.roots) {
      const r = b.gen.next();
      if (r.done) b.roots = r.value;
      else if (performance.now() - t0 > budget) { b.ms += performance.now() - t0; return false; }
    }
    if (!b.baked) {
      b.baked = bake(b.roots, { paper: b.paper, maxSize: 4096, chunk: sceneryChunk, scene: null, name: `scenery-${b.season}` });
      disposeCards(b.roots); b.roots.length = 0;
      b.ms += performance.now() - t0; timing.scenery[b.season] = { ms: Math.round(b.ms), ...b.baked.stats };
      if (performance.now() - t0 > budget) return false;
    }
    if (!b.ground) { b.ground = printGround(stage, b.S, b.season, b.paper, { ppu: Q.groundPPU }); timing.ground[b.season] = { ms: b.ground.ms, tiles: b.ground.tiles, px: b.ground.px }; }
    return true;
  }
  function prepareSeason(s) {
    s = normSeason(s); if (!SEASONS[s]) return;
    const b = build(s);
    const tick = () => { if (!advance(b, 10)) setTimeout(tick, 0); };
    setTimeout(tick, 0);
  }
  function swapSeason(s) {
    s = normSeason(s); if (!SEASONS[s] || s === shown?.season) return;
    const b = build(s); advance(b);
    if (shown) { for (const m of shown.baked.meshes) stage.scene.remove(m); stage.scene.remove(shown.ground.group); shown.baked.dispose(); shown.ground.dispose(); builds.delete(shown.season); }
    for (const m of b.baked.meshes) stage.scene.add(m);
    stage.scene.add(b.ground.group);
    shown = b; season = s;
    stage.invalidateShadows();
  }
  // the first season, in slices so the page stays responsive while it prints
  {
    const b = build(season);
    while (!advance(b, 30)) await idle();
    swapSeason(season);
  }

  let vm = emptyVM(); vm.season = season;
  const replayer = new Replayer({
    stage, layer, ink,
    season: () => shown?.season,
    prepareSeason, swapSeason,
    onEvent: (ev, v) => opts.onEvent?.(ev, v),
  });

  // ---- state ----
  function setState(s) {
    if (replayer.playing) replayer.skip();
    vm = toVM(s || {}, vm);
    if (vm.season !== shown?.season) { swapSeason(vm.season); stage.mixMood(vm.season, vm.season, 0); }
    layer.sync(vm);
    stage.requestRender();
  }
  const getState = () => ({
    season: vm.season, closedEdgeIds: [...vm.closed], seats: [...vm.seats.values()],
    track: [...vm.track].map(([edgeId, owner]) => ({ edgeId, owner })),
    towns: [...vm.towns].map(([townId, t]) => ({ townId, ...t })),
    crews: [...vm.crews].map(([k, nodeId]) => { const [owner, crewId] = k.split(':').map(Number); return { owner, crewId, nodeId }; }),
  });

  // ---- camera ----
  /** fly the camera to a node or { x, z }; `lift` (a fraction of the view distance) sets the target higher on screen,
   *  for when a sheet covers the lower part of the view */
  function flyTo(target, dist = null, { lift = 0 } = {}) {
    const n = typeof target === 'string' ? MAP.nodes.get(target) : target;
    if (!n) return;
    const d = dist ?? stage.cam.dist;
    stage.flyTo(n.x, n.z + d * lift, d);
  }

  // ---- picking ----
  const _v = new stage.THREE.Vector3();
  function screenOf(x, y, z) {
    _v.set(x, y, z).project(stage.camera);
    const r = stage.renderer.domElement.getBoundingClientRect();
    return [(_v.x + 1) / 2 * r.width, (1 - _v.y) / 2 * r.height, _v.z];
  }
  function pick(px, py) {
    const r = stage.renderer.domElement.getBoundingClientRect();
    const sx = (px / r.width) * 2 - 1, sy = -(py / r.height) * 2 + 1;
    const g = stage.groundAt(sx, sy); if (!g) return null;
    const g2 = stage.groundAt(((px + 12) / r.width) * 2 - 1, sy), perPx = g2 ? Math.hypot(g2.x - g.x, g2.z - g.z) / 12 : 0.1;
    // crews: their standing token (a tap on the card lands on the ground behind it, so test in screen space)
    let best = null, bd = 30;
    for (const [k, c] of layer.crews) {
      const p = c.hinge.group.position;
      for (const h of [0.3, 1.2, 2.1]) { const [x, y] = screenOf(p.x, h, p.z), d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; const [owner, crewId] = k.split(':').map(Number); best = { kind: 'crew', owner, crewId, nodeId: vm.crews.get(k) ?? c.nodeId }; } }
    }
    if (best) return { ...best, x: g.x, z: g.z };
    bd = 26;
    for (const n of MAP.nodes.values()) {
      const [x, y] = screenOf(n.x, 0, n.z), d = Math.hypot(x - px, y - py) * (n.kind === 'city' ? 0.8 : 1);
      if (d < bd) { bd = d; best = { kind: 'node', nodeId: n.id, name: n.name, nodeKind: n.kind }; }
    }
    if (best) return { ...best, x: g.x, z: g.z };
    let ed = Math.max(0.9, perPx * 16);
    for (const e of MAP.edges.values()) { const d = distTo(e.line, g.x, g.z); if (d < ed) { ed = d; best = { kind: 'edge', edgeId: e.id, owner: vm.track.get(e.id) ?? null, closed: vm.closed.has(e.id) }; } }
    return best ? { ...best, x: g.x, z: g.z } : null;
  }
  /** where a node, a crew or a lane's middle sits on screen, in CSS px from the canvas's top left; null if behind */
  function screenPoint(target) {
    let x, z, y = 0;
    if (typeof target === 'string') { const n = MAP.nodes.get(target); if (!n) return null; x = n.x; z = n.z; }
    else if (target?.crew) { const c = layer.crews.get(crewKey(target.crew[0], target.crew[1])); if (!c) return null; ({ x, z } = c.hinge.group.position); y = 1.2; }
    else if (target?.edgeId) { const e = MAP.edges.get(target.edgeId); if (!e) return null; [x, z] = e.mid; }
    else return null;
    const [sx, sy, sz] = screenOf(x, y, z);
    return sz > 1 ? null : { x: sx, y: sy };
  }
  stage.onTap((x, y) => { const hit = pick(x, y); tapFns.forEach((fn) => fn(hit, x, y)); });
  const tapFns = new Set(); if (opts.onTap) tapFns.add(opts.onTap);

  // ---- highlight: inked dashed rings on legal nodes, inked dashes along legal edges ----
  function highlight(h) {
    marks.begin();
    for (const id of h?.edgeIds ?? []) { const e = MAP.edges.get(id); if (e) marks.strip(e.line, layer.atlas.rows.dash, { d0: 2.0, d1: e.length - 2.0, half: 1.1 }); }
    for (const id of h?.nodeIds ?? []) { const n = MAP.nodes.get(id); if (n) marks.sprite(n.x, n.z, n.kind === 'city' ? 6.4 : 4.4, layer.atlas.rows.ring); }
    marks.end(); stage.requestRender();
  }

  // ---- sketch: a draft in pencil with its printed costs ----
  let draft = null;
  function planDraft(actions, seat) {
    const pos = new Map(vm.crews), towns = new Map([...vm.towns].map(([k, v]) => [k, { ...v }]));
    const items = [];
    const label = (a, fallback) => a.label ?? (a.cost != null ? `${formatMoney(a.cost)}${a.note ? ` ${a.note}` : ''}`
      : a.payout != null ? `+${formatMoney(a.payout)}` : fallback);
    for (const a of actions || []) {
      const type = String(a.type || '').toLowerCase(), owner = a.owner ?? seat, k = crewKey(owner, a.crewId ?? 0);
      if (type === 'move') {
        const ids = a.edgePath ?? a.edgeIds ?? [], from = pos.get(k); if (!from) continue;
        const path = pathAlong(ids, from); if (path.pts.length < 2) continue;
        items.push({ type: 'move', owner, crewId: a.crewId ?? 0, edgeIds: ids, from, to: path.to, pts: path.pts, text: label(a, 'Move') });
        pos.set(k, path.to);
      } else if (type === 'build') {
        const e = MAP.edges.get(a.edgeId); if (!e) continue;
        const at = pos.get(k), from = at === e.b ? e.b : e.a, to = from === e.a ? e.b : e.a;
        items.push({ type: 'build', owner, crewId: a.crewId ?? 0, edgeId: e.id, from, to, pts: laneFrom(e, from), text: label(a, 'Build'), cost: a.cost, rightOfWay: !!e.right });
        pos.set(k, to);
      } else if (type === 'develop') {
        const n = MAP.nodes.get(a.townId); if (!n) continue;
        const prev = towns.get(a.townId)?.improvement ?? null, imp = a.improvement ?? NEXT_LEVEL[prev] ?? 'office';
        items.push({ type: 'develop', owner, townId: n.id, improvement: imp, previousImprovement: prev, text: label(a, IMPROVEMENT_NAMES[imp]), cost: a.cost });
        towns.set(a.townId, { owner, improvement: imp });
      } else if (type === 'ship') {
        const ids = a.edgeIds ?? []; if (!ids.length) continue;
        const e0 = MAP.edges.get(ids[0]); if (!e0) continue;
        const p = pathAlong(ids, a.fromNodeId ?? e0.a);
        items.push({ type: 'ship', owner, contractId: a.contractId, edgeIds: ids, pts: p.pts, text: label(a, 'Ship'), payout: a.payout });
      }
    }
    return items;
  }
  function sketch(actions, { seat = vm.activeSeat ?? 0 } = {}) {
    const items = planDraft(actions, seat);
    const texts = items.map((it) => it.text).filter(Boolean);
    const atlas = makeSketchAtlas(texts);
    sketchMat.map?.dispose(); sketchMat.map = atlas.texture; sketchMat.needsUpdate = true; slipMat.map = atlas.texture; slipMat.needsUpdate = true;
    pencil.begin(); slips.begin();
    let li = 0;
    for (const it of items) {
      let lx, lz;
      if (it.pts) {
        pencil.strip(it.pts, atlas.rows.pencil, { half: 0.8 });
        const S = arcLength(it.pts), p = along(it.pts, S, S.at(-1) / 2);
        lx = p.x; lz = p.z;
      } else { const n = MAP.nodes.get(it.townId); pencil.sprite(n.x, n.z, 6.8, atlas.rows.ring); lx = n.x; lz = n.z + 7.4 + (n.size ?? 0) * 0.35; }
      if (it.text) {
        // a slip of paper lying on the line itself (scenery keeps clear of every lane), or under a town's plate
        const rc = atlas.rows.labels[li++], h = Math.max(1.7, stage.cam.dist / 50);
        labelQuad(slips, lx, lz, h, rc);
      }
    }
    pencil.end(); slips.end();
    draft = { items, seat };
    stage.requestRender();
    return items.map(({ pts, ...rest }) => rest);
  }
  function clearSketch() { draft = null; pencil.begin().end(); slips.begin().end(); stage.requestRender(); }
  function commitSketch() {
    if (!draft) return Promise.resolve(null);
    const events = [], base = { turn: 0, round: 0, seat: draft.seat };
    for (const it of draft.items) {
      if (it.type === 'move') events.push({ ...base, type: 'crewMoved', owner: it.owner, crewId: it.crewId, edgeIds: it.edgeIds, fromNodeId: it.from, toNodeId: it.to });
      else if (it.type === 'build') {
        events.push({ ...base, type: 'trackBuilt', owner: it.owner, edgeId: it.edgeId, crewId: it.crewId, fromNodeId: it.from, toNodeId: it.to });
        if (it.cost) events.push({ ...base, type: 'ledgerChanged', owner: it.owner, cashDelta: -it.cost, bondDelta: 0, arrearsDelta: 0, reason: 'build' });
      } else if (it.type === 'develop') {
        events.push({ ...base, type: 'townDeveloped', townId: it.townId, owner: it.owner, improvement: it.improvement, previousImprovement: it.previousImprovement });
        if (it.cost) events.push({ ...base, type: 'ledgerChanged', owner: it.owner, cashDelta: -it.cost, bondDelta: 0, arrearsDelta: 0, reason: 'develop' });
      } else if (it.type === 'ship') {
        events.push({ ...base, type: 'shipmentDelivered', shipper: it.owner, contractId: it.contractId, edgeIds: it.edgeIds, payout: it.payout ?? 0, tolls: [] });
        if (it.payout) events.push({ ...base, type: 'ledgerChanged', owner: it.owner, cashDelta: it.payout, bondDelta: 0, arrearsDelta: 0, reason: 'shipment' });
      }
    }
    clearSketch();
    return play(events);
  }

  // ---- replay ----
  function play(events) { return replayer.play(events, vm); }

  /** look at a seat's crews (instantly, or flying when animate) */
  function focusSeat(seat, { dist = null, animate = false } = {}) {
    const ns = [...vm.crews].filter(([k]) => Number(k.split(':')[0]) === seat).map(([, id]) => MAP.nodes.get(id)).filter(Boolean);
    if (!ns.length) return;
    const x = ns.reduce((a, n) => a + n.x, 0) / ns.length, z = ns.reduce((a, n) => a + n.z, 0) / ns.length;
    stage.flyTo(x, z + 3, dist ?? stage.cam.dist, animate ? null : 0);
  }

  if (opts.state) setState(opts.state); else layer.sync(vm);
  focusSeat(vm.activeSeat ?? [...vm.seats.keys()][0] ?? 0);
  stage.placeCamera();
  stage.render();

  const board = {
    setState, getState, play, skip: () => replayer.skip(), get playing() { return replayer.playing; },
    sketch, clearSketch, commitSketch, pick, highlight, screenPoint,
    onTap(fn) { tapFns.add(fn); return () => tapFns.delete(fn); },
    flyTo, focusSeat, overview: () => stage.flyTo(OVERVIEW.x, OVERVIEW.z, OVERVIEW.dist), lookAt: (x, z, dist) => stage.flyTo(x, z, dist ?? stage.cam.dist, 0),
    get season() { return shown?.season; }, seasons: SEASON_ORDER, prepareSeason,
    get reducedMotion() { return stage.reducedMotion; }, set reducedMotion(v) { stage.reducedMotion = v; },
    get phone() { return phone; },
    stats: () => ({ ...stage.stats, frameMs: undefined, layer: layer.stats(), timing, cam: { ...stage.cam } }),
    stage, layer, replayer, levels: LEVELS,
    dispose() { replayer.skip(); stage.dispose(); },
  };
  return board;
}
