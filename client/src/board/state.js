// Westbound board: the state layer. Everything the game state puts on the board: owned track (printed ribbons) and
// its pieces (telegraph poles, truss bridges, trestles, tunnel portals), towns' improvements as cards added beside
// the old ones (an office and the owner's pennant, then a depot and its water tower, then a grain elevator or a
// freight yard), crews, and the snow fences on closed winter segments. Pieces print from BUILD (no season reprints
// them). Settled pieces are baked (two bakes: fixed pieces, crews); pieces that rise or move stay live meanwhile.
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { boxFold, makeCard } from 'papercraft/lib/paperkit-3d.js';
import * as K from './pieces.js';
import { MAP, along, laneFrom } from './map.js';
import { BUILD, seatStyle } from './palette.js';
import { cardMaker, hinged } from './cards.js';
import { townSlots, crewSpot, TOWN_SCALE } from './towns.js';
import { bake } from './bake.js';
import { makeOverlayAtlas, overlayMaterial, Ribbons } from './overlay.js';

export const LEVELS = { office: ['office'], depot: ['office', 'depot'], grain_elevator: ['office', 'depot', 'grain_elevator'], freight_yard: ['office', 'depot', 'freight_yard'] };
export const crewKey = (owner, crewId) => `${owner}:${crewId}`;
export const normSeason = (s) => (s === 'fall' ? 'autumn' : s);

export function emptyVM() { return { season: 'autumn', closed: new Set(), seats: new Map(), track: new Map(), towns: new Map(), crews: new Map() }; }
/** the board's view model from setState's input */
export function toVM(s, prev = emptyVM()) {
  const vm = emptyVM();
  vm.season = normSeason(s.season ?? prev.season);
  vm.closed = new Set(s.closedEdgeIds ?? prev.closed);
  for (const x of s.seats ?? [...prev.seats.values()]) vm.seats.set(x.seat, { seat: x.seat, name: x.name });
  for (const t of s.track ?? []) if (MAP.edges.has(t.edgeId)) vm.track.set(t.edgeId, t.owner);
  for (const t of s.towns ?? []) if (MAP.nodes.has(t.townId) && LEVELS[t.improvement]) vm.towns.set(t.townId, { owner: t.owner, improvement: t.improvement });
  for (const c of s.crews ?? []) if (MAP.nodes.has(c.nodeId)) vm.crews.set(crewKey(c.owner, c.crewId), c.nodeId);
  return vm;
}
export function cloneVM(vm) { return { season: vm.season, closed: new Set(vm.closed), seats: new Map(vm.seats), track: new Map(vm.track), towns: new Map([...vm.towns].map(([k, v]) => [k, { ...v }])), crews: new Map(vm.crews) }; }

/** re-attach a cloned box fold's fold-up (clone() drops boxFold's follow): children are front, gables, front roof */
function refold(g, d, roofH) {
  const [, right, left, roofF] = g.children, roofB = roofF.children[1], ridge = roofF.children[2];
  const phi = Math.atan2(roofH, d / 2), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  g.userData.follow = (p) => {
    const k1 = sm(0.1, 0.6, p), k2 = sm(0.45, 0.95, p);
    right.rotation.y = Math.PI - (Math.PI / 2) * k1; left.rotation.y = -Math.PI + (Math.PI / 2) * k1;
    roofF.rotation.x = -(Math.PI / 2 - phi) * k2; roofB.rotation.x = -2 * phi * k2; if (ridge) ridge.rotation.x = -roofF.rotation.x;
  };
  return g;
}
const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };
const jitter = (key) => { const r = P2.rng(hashStr(key)); return () => r() - 0.5; };   // deterministic per piece: replays and captures repeat
const strip = (g) => { g.traverse((o) => { if (o !== g) o.userData = {}; }); return g; };

export class StateLayer {
  constructor(stage) {
    this.stage = stage;
    this.paper = stage.paperFor(BUILD.stock);
    this.C = cardMaker(this.paper, { res: stage.quality.res });
    this.vm = emptyVM();
    this.pieces = new Map();       // key -> { key, hinges, kind }
    this.crews = new Map();        // crewKey -> { hinge, nodeId, owner }
    this.fixedBake = null; this.crewBake = null; this.extra = [];
    this.templates = new Map();
    this.atlas = makeOverlayAtlas(stage.renderer);
    this.printed = new Ribbons(stage.scene, overlayMaterial(this.atlas.texture, 0), { y: 0.014, order: 1, name: 'track' });
    this.root = new THREE.Group(); this.root.name = 'state'; stage.scene.add(this.root);
  }

  // ---- templates (printed once per session) ----
  tpl(key, make) { if (!this.templates.has(key)) this.templates.set(key, make()); return this.templates.get(key); }
  box(key, opts, paints, ff = null) {
    const t = this.tpl(key, () => {
      const g = boxFold({ ...opts, paper: this.paper, seed: 3000 + this.templates.size * 17, print: this.C.opts(TOWN_SCALE), paints });
      if (ff) { const c = makeCard(ff.pts, { paint: ff.paint, paper: this.paper, seed: 3100 + this.templates.size, thickness: 0.06, edgeWidth: 0.05, ...this.C.opts(TOWN_SCALE), back: 'kraft' }); c.position.z = 0.12; g.add(c); }
      return strip(g);
    });
    return refold(t.clone(), opts.d, opts.roofH);
  }
  stamp(key, make, { cross = false } = {}) {
    const t = this.tpl(key, () => { const [pts, paint] = make(); return { pts, m: this.C.printed(pts, paint, { cross }) }; });
    return this.C.card(t.pts, null, { materials: t.m, cross });
  }

  // ---- piece factories: each returns hinges standing (open 1) or lying flat ready to rise (open 0) ----
  townPieces(townId, level, owner, open) {
    const seat = seatStyle(owner), n = MAP.nodes.get(townId), slots = townSlots(townId).imp;
    const slot = (i, dx = 0, dz = 0) => { const s = slots[i] || [n.x + [-3, 3, -4.5, 4.5, -2, 2][i % 6], n.z + 2 + (i % 2)]; return [s[0] + dx, s[1] + dz]; };
    const H = [], J = jitter(`${townId}:${level}`);
    const add = (obj, [x, z], o = {}) => { const h = hinged(obj, { x, z, open, lean: J() * 0.05, ...o }); this.root.add(h.group); H.push(h); return h; };
    if (level === 'office') {
      const o = this.box(`office${owner}`, { w: 1.5, d: 1.4, wallH: 1.1, roofH: 0.45 }, { front: K.paintBoards(P2.mix(BUILD.paint, seat.light, 0.28), { vertical: false, seed: 41 }), gable: K.paintBoards(BUILD.board, { vertical: false, seed: 42 }), roof: K.paintRoof(BUILD.tin, 43) },
        { pts: K.falseFrontOutline(1.6, 1.8, 1), paint: K.paintOfficeFront(BUILD, seat) });
      add(o, slot(0), { scale: TOWN_SCALE, yaw: J() * 0.2 });
      add(this.stamp(`pennant${owner}`, () => K.pennantPiece(seat)), slot(0, -1.7, 0.9), { scale: 1.15 });
    } else if (level === 'depot') {
      const d = boxFold({ w: 3.0, d: 1.5, wallH: 1.15, roofH: 0.7, overhang: 0.35, paper: this.paper, seed: 777 + townId.length, print: this.C.opts(TOWN_SCALE),
        paints: { front: K.paintDepotFront(BUILD, n.name, seat), gable: K.paintBoards('#d4b47c', { seed: 19 }), roof: K.paintRoof(BUILD.roofB, 5) } });
      add(d, slot(1), { scale: TOWN_SCALE, yaw: J() * 0.16 });
      add(this.stamp('tower', () => [K.towerOutline(), K.paintTower(BUILD)], { cross: true }), slot(2), { scale: 1.3, yaw: 0.4 });
    } else if (level === 'grain_elevator') {
      add(this.box(`elevator${owner}`, { w: 1.3, d: 1.3, wallH: 3.2, roofH: 0.6 }, { front: K.paintElevatorFront(BUILD, seat), gable: K.paintBoards('#a8664a', { seed: 54 }), roof: K.paintRoof(BUILD.tin, 55) }), slot(3), { scale: TOWN_SCALE });
      add(this.box(`annex${owner}`, { w: 1.6, d: 1.2, wallH: 1.0, roofH: 0.4 }, { front: K.paintBoards('#b9714f', { vertical: true, seed: 56 }), gable: K.paintBoards('#a8664a', { seed: 57 }), roof: K.paintRoof(BUILD.tin, 58) }), slot(3, 2.1, 0.5), { scale: TOWN_SCALE });
    } else if (level === 'freight_yard') {
      add(this.box(`freight${owner}`, { w: 3.2, d: 1.6, wallH: 1.05, roofH: 0.45 }, { front: K.paintFreightFront(BUILD, seat), gable: K.paintBoards('#c7b089', { vertical: true, seed: 62 }), roof: K.paintRoof(BUILD.tin, 63) }), slot(3), { scale: TOWN_SCALE });
      add(this.stamp(`crates${owner}`, () => K.cratesPiece(seat)), slot(4), { scale: 1.2 });
      add(this.stamp('derrick', () => K.derrickPiece()), slot(5), { scale: 1.1 });
    }
    return H;
  }
  trackPieces(edgeId, owner, open, from = null) {
    const e = MAP.edges.get(edgeId), seat = seatStyle(owner), H = [], J = jitter(edgeId);
    const line = from ? laneFrom(e, from) : e.line, S = from && from !== e.a ? [...e.S].reverse().map((s) => e.length - s) : e.S;
    const add = (obj, x, z, o = {}) => { const h = hinged(obj, { x, z, open, ...o }); h.along = o.along ?? 0; this.root.add(h.group); H.push(h); return h; };
    const side = e.lanes === 2 ? (e.lane === 1 ? 1 : -1) : 1;
    // telegraph poles every few units on the outer side of the lane
    for (let d = 2.4; d < e.length - 2.4; d += 3.6) {
      const p = along(line, S, d), n = Math.hypot(p.dx, p.dz) || 1, nx = -p.dz / n * side, nz = p.dx / n * side;
      add(this.stamp('pole', () => K.polePiece()), p.x + nx * 1.15, p.z + nz * 1.15, { scale: 0.95, yaw: J() * 0.3, along: d / e.length });
    }
    if (e.bridgeAt) {
      const b = e.bridgeAt, yaw = Math.atan2(-b.dz, b.dx), len = Math.max(2.6, b.w * 2 + 1.6), h = 0.9;
      const g = new THREE.Group();
      const truss = K.trussOutline(len, h, 4);
      const mats = this.tpl(`truss${owner}:${len.toFixed(1)}`, () => makeCard(truss.pts, { paint: K.paintTruss(seat), paper: this.paper, seed: 4100 + owner, thickness: 0.06, edgeWidth: 0.04, holes: truss.holes, ...this.C.opts(1), back: 'kraft' }).material);
      for (const s of [-0.42, 0.42]) { const c = makeCard(truss.pts, { materials: mats, holes: truss.holes, thickness: 0.06 }); c.position.z = s; g.add(c); }
      const deck = makeCard(P2.shape.rect(len, 0.9), { paint: (P) => { P.fill(P2.shade(BUILD.board, -0.1)); P.felt(0.4); P.draw((gg) => { gg.fillStyle = P2.rgba(seat.ink, 0.9); gg.fillRect(-len / 2, 0.27, len, 0.07); gg.fillRect(-len / 2, 0.58, len, 0.07); }); }, paper: this.paper, seed: 4200 + owner, thickness: 0.05, edgeWidth: 0.03, ...this.C.opts(1), folds: [] });
      deck.rotation.x = -Math.PI / 2; deck.position.set(0, 0.06, 0.45); g.add(deck);
      const t = b.ta / e.length;
      add(g, b.x, b.z, { yaw, along: from && from !== e.a ? 1 - t : t, size: 0.5 });
    }
    if (e.tier === 3) {
      // a trestle over a gulch, then a portal into the mountain
      const p1 = along(line, S, e.length * 0.36), yaw1 = Math.atan2(-p1.dz, p1.dx), len = 3.4, h = 1.0;
      const g = new THREE.Group();
      g.add(makeCard(K.trestleOutline(len, h), { paint: K.paintTrestle(BUILD, seat), paper: this.paper, seed: 4300 + owner, thickness: 0.07, edgeWidth: 0.04, ...this.C.opts(1), back: 'kraft' }));
      const br = makeCard(K.braceOutline(len, h), { paint: (P) => { P.fill(P2.shade(BUILD.board, -0.25)); P.felt(0.4); }, paper: this.paper, seed: 4301 + owner, thickness: 0.05, edgeWidth: 0.03, ...this.C.opts(1), back: 'kraft' });
      br.position.z = 0.1; g.add(br);
      add(g, p1.x, p1.z, { yaw: Math.abs(yaw1) > Math.PI / 2 ? yaw1 + Math.PI : yaw1, along: 0.36, size: 0.45 });
      const p2 = along(line, S, e.length * 0.7);
      add(this.stamp(`portal${owner}`, () => [K.portalOutline(), K.paintPortal(seat)]), p2.x, p2.z - 0.4, { scale: 1.1, along: 0.7, size: 0.4 });
    }
    return H;
  }
  fencePieces(edgeId, open) {
    const e = MAP.edges.get(edgeId), p = along(e.line, e.S, e.length * 0.52), n = Math.hypot(p.dx, p.dz) || 1;
    const side = e.lanes === 2 && e.lane === 2 ? -1 : 1, J = jitter(`fence${edgeId}`);
    const h = hinged(this.stamp('fence', () => K.snowFencePiece()), { x: p.x - p.dz / n * 1.3 * side, z: p.z + p.dx / n * 1.3 * side, open, yaw: J() * 0.3, scale: 1.1 });
    this.root.add(h.group);
    return [h];
  }
  crewToken(owner, crewId) {
    const h = hinged(this.stamp(`crew${owner}`, () => K.crewPiece(seatStyle(owner))), { x: 0, z: 0, open: 1, scale: 1.75, size: 0.2 });
    this.root.add(h.group);
    return h;
  }

  // ---- sync: make the pieces match the view model (no animation) ----
  wantedKeys(vm) {
    const want = new Map();
    for (const [id, t] of vm.towns) for (const lv of LEVELS[t.improvement]) want.set(`town:${id}:${lv}`, { kind: 'town', id, level: lv, owner: t.owner });
    for (const [id, owner] of vm.track) want.set(`track:${id}`, { kind: 'track', id, owner });
    for (const id of vm.closed) if (MAP.edges.has(id)) want.set(`fence:${id}`, { kind: 'fence', id });
    return want;
  }
  create(key, w, open, extra = {}) {
    const hinges = w.kind === 'town' ? this.townPieces(w.id, w.level, w.owner, open) : w.kind === 'track' ? this.trackPieces(w.id, w.owner, open, extra.from) : this.fencePieces(w.id, open);
    const p = { key, ...w, hinges };
    this.pieces.set(key, p);
    return p;
  }
  remove(key) {
    const p = this.pieces.get(key); if (!p) return;
    for (const h of p.hinges) { this.stage.live.delete(h); h.group.parent?.remove(h.group); }
    this.pieces.delete(key);
  }
  /** settle everything to vm: create missing pieces standing, remove the rest, place crews, reprint track, rebake */
  sync(vm = this.vm) {
    this.vm = vm;
    const want = this.wantedKeys(vm);
    for (const key of [...this.pieces.keys()]) if (!want.has(key) || this.pieces.get(key).owner !== want.get(key).owner) this.remove(key);
    for (const [key, w] of want) {
      const p = this.pieces.get(key);
      if (!p) this.create(key, w, 1);
      else for (const h of p.hinges) { if (h.open !== 1 || h.p !== 1) h.reset(1); this.stage.live.delete(h); }
    }
    this.syncCrews(vm);
    this.printTrack(vm);
    this.rebake();
  }
  syncCrews(vm, { except = null } = {}) {
    for (const [k, c] of this.crews) if (!vm.crews.has(k)) { c.hinge.group.parent?.remove(c.hinge.group); this.crews.delete(k); }
    const at = new Map();
    for (const [k, nodeId] of vm.crews) { if (!at.has(nodeId)) at.set(nodeId, []); at.get(nodeId).push(k); }
    for (const [nodeId, keys] of at) {
      keys.sort();
      keys.forEach((k, i) => {
        if (k === except) return;
        let c = this.crews.get(k);
        if (!c) { const [o, id] = k.split(':').map(Number); c = { owner: o, crewId: id, hinge: this.crewToken(o, id) }; this.crews.set(k, c); }
        const [x, z] = crewSpot(nodeId, i, keys.length);
        c.nodeId = nodeId; c.hinge.group.position.set(x, 0.03, z); c.hinge.group.userData.at = [x, z];
        c.hinge.pivot.scale.x = 1; c.hinge.reset(1);
      });
    }
  }
  /** print every owned lane as its seat's tie ribbon, and the winter hatch on closed lanes */
  printTrack(vm = this.vm, { except = null } = {}) {
    const r = this.printed.begin();
    for (const [id, owner] of vm.track) if (id !== except) r.strip(MAP.edges.get(id).line, this.atlas.rows[`seat${((owner % 6) + 6) % 6}`]);
    for (const id of vm.closed) { const e = MAP.edges.get(id); if (e) r.strip(e.line, this.atlas.rows.hatch, { d0: 1.2, d1: e.length - 1.2, half: 0.95 }); }
    r.end();
    this.stage.requestRender();
  }

  // ---- bakes ----
  rebake({ crewsOnly = false, exceptCrews = [] } = {}) {
    const stage = this.stage, chunk = (x, z) => `${Math.floor((x + 104) / 70)}:${Math.floor((z + 156) / 100)}`;
    if (!crewsOnly) {
      this.fixedBake?.dispose(); this.fixedBake = null;
      for (const b of this.extra.splice(0)) b.dispose();
      const roots = [];
      for (const p of this.pieces.values()) for (const h of p.hinges) { if (stage.live.has(h)) continue; h.group.visible = true; roots.push(h.group); }
      if (roots.length) this.fixedBake = bake(roots, { paper: this.paper, scene: stage.scene, maxSize: 2048, chunk, name: 'state' });
    }
    this.crewBake?.dispose(); this.crewBake = null;
    const croots = [];
    for (const [k, c] of this.crews) { if (exceptCrews.includes(k) || stage.live.has(c.hinge)) { c.hinge.group.visible = true; continue; } c.hinge.group.visible = true; croots.push(c.hinge.group); }
    if (croots.length) this.crewBake = bake(croots, { paper: this.paper, scene: stage.scene, maxSize: 1024, name: 'crews' });
    stage.invalidateShadows();
  }
  /** bake just the pieces a beat added (a small extra bake); folds them into the main bake once a few pile up */
  bakeNew(keys) {
    const stage = this.stage, roots = [];
    for (const k of keys) for (const h of this.pieces.get(k)?.hinges ?? []) { stage.live.delete(h); h.group.visible = true; roots.push(h.group); }
    if (!roots.length) return;
    if (this.extra.length >= 5) { this.rebake(); return; }
    this.extra.push(bake(roots, { paper: this.paper, scene: stage.scene, maxSize: 1024, name: 'state+' }));
    stage.invalidateShadows();
  }
  stats() { return { fixed: this.fixedBake?.stats ?? null, extra: this.extra.length, crewBake: this.crewBake?.stats ?? null, pieces: this.pieces.size, crews: this.crews.size }; }
}
