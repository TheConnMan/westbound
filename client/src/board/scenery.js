// Westbound board: the season scenery, every static card on the map. Built as a generator so the board can build it
// in time slices (a season change prepares the next scenery while a replay runs) or straight through. The result is
// a list of standing roots for the baker. Pieces come from pieces.js; placement keeps every card off the track, the
// water, the nodes players act on and the plate labels.
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { boxFold, makeCard } from 'papercraft/lib/paperkit-3d.js';
import * as K from './pieces.js';
import { MAP, distTo, inPoly, ALL_LANES } from './map.js';
import { RANGES, VOLCANOES, MESAS, COAST, LAKES, NATIONS, PLAY } from './layout.js';
import { cardMaker, stand } from './cards.js';
import { townSlots, clearAt, inLabel, TOWN_SCALE } from './towns.js';

const SEA = [...COAST, [130, -260], [-130, -260]];
const TAN = Math.tan(50 * Math.PI / 180);

/** split a range into the stretches between its passes: a gap wherever a route crosses it or a node would hide */
export function rangeRuns(R) {
  const gaps = [];
  const occl = R.h / TAN;
  for (const l of ALL_LANES) for (let i = 1; i < l.length; i++) {
    const [ax, az] = l[i - 1], [bx, bz] = l[i];
    for (const zz of [R.z, R.z - occl * 0.5, R.z + 1.5]) {
      if ((az - zz) * (bz - zz) > 0) continue;
      const t = (zz - az) / ((bz - az) || 1e-9), x = ax + (bx - ax) * t;
      if (x > R.x0 - 3 && x < R.x1 + 3) gaps.push([x - 3.4, x + 3.4]);
    }
  }
  for (const n of MAP.nodes.values()) {
    if (n.z < R.z - occl - 3 || n.z > R.z + 3.5) continue;
    if (n.x < R.x0 - 4 || n.x > R.x1 + 4) continue;
    gaps.push([n.x - (n.kind === 'city' ? 6 : 4.2), n.x + (n.kind === 'city' ? 6 : 4.2)]);
  }
  gaps.sort((a, b) => a[0] - b[0]);
  const runs = []; let x = R.x0;
  for (const [g0, g1] of gaps) { if (g0 > x) runs.push([x, Math.min(g0, R.x1)]); x = Math.max(x, g1); }
  if (x < R.x1) runs.push([x, R.x1]);
  return runs.filter(([a, b]) => b - a >= 3.6);
}

export function* buildScenery({ S, season, paper, res = 1, phone = false }) {
  const roots = [];
  const C = cardMaker(paper, { res });
  const rnd = P2.rng(101);           // one layout for every season: the seasons change prints and light only
  const put = (obj, o) => { const r = stand(obj, { lean: (rnd() - 0.5) * 0.07, ...o }); roots.push(r); return r; };
  const faceYaw = () => (rnd() - 0.5) * 2 * 14 * Math.PI / 180;
  const crossYaw = () => (rnd() < 0.5 ? -1 : 1) * (24 + (rnd() - 0.5) * 16) * Math.PI / 180;
  const nearNode = (x, z, m) => { for (const n of MAP.nodes.values()) if (Math.hypot(n.x - x, n.z - z) < (n.kind === 'city' ? m : m * 0.6)) return true; return false; };
  const wet = (x, z, m = 0.9) => inPoly(SEA, x, z) || LAKES.some((L) => inPoly(L.pts, x, z)) || MAP.rivers.some((r) => distTo(r.line, x, z) < r.w + m);
  const free = (x, z, m = 1.3, nodeM = 5.5) => !nearNode(x, z, nodeM) && !wet(x, z) && ALL_LANES.every((l) => distTo(l, x, z) > m) && !inLabel(x, z);

  // ---- ranges: 2 to 3 sails a stretch, the back one tallest and darkest; a warm foothill sail in front ----
  for (const R of RANGES) {
    for (const [x0, x1] of rangeRuns(R)) {
      const w = x1 - x0, cx = (x0 + x1) / 2, rows = R.h > 6 ? 3 : 2, peaks = Math.max(1, Math.round(R.peaks * w / (R.x1 - R.x0) + 0.3));
      for (let row = 0; row < rows; row++) {
        const h = R.h * (1 - row * 0.28), ww = w * (1 - row * 0.1), seed = Math.floor(rnd() * 1e6);
        const { pts, peaks: pk } = K.rangeOutline(P2.rng(seed), ww, h, Math.max(1, peaks - row));
        const paint = R.hills ? K.paintFoothill({ ...S, foot: S.pineDark, sage: S.pine }, seed) : K.paintRange(S, pk, { row: row + (rows === 2 ? 1 : 0), snow: R.snow * (1 - row * 0.35), seed });
        put(C.card(pts, paint, { r: 0.6 }), { x: cx + (rnd() - 0.5) * 1.5, z: R.z + row * 1.7, yaw: (rnd() - 0.5) * 0.08 });
        yield;
      }
      if (R.h > 6 && w > 6) { const seed = Math.floor(rnd() * 1e6); put(C.card(K.foothillOutline(P2.rng(seed), w * 0.82, R.h * 0.26), K.paintFoothill(S, seed), { r: 0.6 }), { x: cx + (rnd() - 0.5) * 2, z: R.z + rows * 1.7 + 0.6, yaw: (rnd() - 0.5) * 0.06 }); }
      yield;
    }
  }
  for (const [x, z, h] of VOLCANOES) {
    if (!free(x, z, 3.5, 7)) continue;
    const seed = Math.floor(rnd() * 1e6), { pts, peaks } = K.rangeOutline(P2.rng(seed), h * 1.5, h, 1);
    put(C.card(pts, K.paintRange(S, peaks, { row: 1, snow: 1.3, seed }), { r: 0.6 }), { x, z, yaw: (rnd() - 0.5) * 0.1 });
    yield;
  }
  // ---- stamped prints for the fill: a few variants a kind ----
  const stampSet = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const PINES = stampSet(4, (i) => { const h = 1.7 + i * 0.25, pts = K.pineOutline(P2.rng(300 + i), h); return { pts, m: C.printed(pts, K.paintPine(S, h, 300 + i), { cross: true, r: 0.8 }) }; });
  yield;
  const COTTON = stampSet(3, (i) => { const h = 2.0 + i * 0.3, pts = K.cottonwoodOutline(P2.rng(400 + i), h); return { pts, m: C.printed(pts, K.paintCottonwood(S, h, 400 + i), { cross: true, r: 0.8 }) }; });
  yield;
  const SAGE = stampSet(3, (i) => { const w = 1.0 + i * 0.2, pts = P2.shape.mound(P2.rng(500 + i), { w, h: w * 0.5, lobes: 5 + i, depth: 0.2 }); return { pts, m: C.printed(pts, K.paintSage(S, 500 + i), { r: 0.8 }) }; });
  const SAGUARO = stampSet(2, (i) => { const pts = K.saguaroOutline(2.2 + i * 0.5); return { pts, m: C.printed(pts, K.paintSaguaro(S, 600 + i), { cross: true, r: 0.9 }) }; });
  const MESA = stampSet(5, (i) => { const seed = 700 + i, h = 2.2, pts = K.butteOutline(P2.rng(seed), h * 2.2, h); return { pts, m: C.printed(pts, K.paintButte(S, seed), { r: 0.8 }) }; });
  const OUTCROP = stampSet(3, (i) => { const seed = 800 + i, pts = K.outcropOutline(P2.rng(seed), 2.2, 1.7); return { pts, m: C.printed(pts, K.paintOutcrop(S, seed), { cross: true, r: 0.9 }) }; });
  yield;
  const BISON = [1, -1].map((f) => { const [pts, paint] = K.bisonPiece(S, 7, f); return { pts, m: C.printed(pts, paint) }; });
  const WAGON = (() => { const [pts, paint] = K.wagonPiece(S, 3); return { pts, m: C.printed(pts, paint) }; })();
  const HAY = (() => { const [pts, paint] = K.haystackPiece(S, 11); return { pts, m: C.printed(pts, paint) }; })();
  const MILL = (() => { const [pts, paint] = K.windmillPiece(S); return { pts, m: C.printed(pts, paint, { cross: true }) }; })();
  const HEAD = (() => { const [pts, paint] = K.headframePiece(S); return { pts, m: C.printed(pts, paint) }; })();
  const TENT = (() => { const [pts, paint] = K.tentPiece(S); return { pts, m: C.printed(pts, paint) }; })();
  yield;
  const stamp = (set, x, z, o = {}) => { const v = Array.isArray(set) ? set[Math.floor(rnd() * set.length)] : set; return put(C.card(v.pts, null, { materials: v.m, cross: o.cross }), { x, z, yaw: o.cross ? crossYaw() : faceYaw(), scale: o.scale ?? 1 }); };
  const scatter = (n, area, test, fn, tries = 10) => { let k = 0; for (let i = 0; i < n * tries && k < n; i++) { const x = area.x0 + rnd() * (area.x1 - area.x0), z = area.z0 + rnd() * (area.z1 - area.z0); if (!test(x, z)) continue; fn(x, z); k++; } };
  const dense = phone ? 0.7 : 1;

  // mesas, outcrops at the passes
  for (const [x, z, h] of MESAS) if (free(x, z, 2.2, 6)) stamp(MESA, x, z, { scale: h / 2.2 });
  for (const n of MAP.nodes.values()) if (n.kind === 'pass') for (const s of [-1, 1]) { const x = n.x + s * (2.6 + rnd()), z = n.z - 0.8 + rnd() * 1.6; if (free(x, z, 1.4, 0)) stamp(OUTCROP, x, z, { cross: 'quarter', scale: 1.0 + rnd() * 0.3 }); }
  yield;
  // pines on the range flanks and through the north-west and the Black Hills; cottonwoods along the rivers
  for (const R of RANGES) for (const [x0, x1] of rangeRuns(R)) scatter(Math.round((x1 - x0) / 3.2 * dense), { x0, x1, z0: R.z + 4.6, z1: R.z + 7 }, (x, z) => free(x, z, 1.3, 4), (x, z) => stamp(PINES, x, z, { cross: true, scale: 0.85 + rnd() * 0.35 }));
  yield;
  scatter(Math.round(150 * dense), { x0: 36, x1: 100, z0: -140, z1: -92 }, (x, z) => free(x, z, 1.3, 4.5), (x, z) => stamp(PINES, x, z, { cross: true, scale: 0.9 + rnd() * 0.4 }));
  scatter(Math.round(50 * dense), { x0: 52, x1: 96, z0: -62, z1: -12 }, (x, z) => free(x, z, 1.3, 4.5), (x, z) => stamp(PINES, x, z, { cross: true, scale: 0.85 + rnd() * 0.3 }));
  scatter(Math.round(24 * dense), { x0: 34, x1: 54, z0: 24, z1: 40 }, (x, z) => free(x, z, 1.3, 4.5), (x, z) => stamp(PINES, x, z, { cross: true, scale: 0.8 + rnd() * 0.3 }));
  scatter(Math.round(30 * dense), { x0: -46, x1: 16, z0: -92, z1: -84 }, (x, z) => free(x, z, 1.3, 4.5), (x, z) => stamp(PINES, x, z, { cross: true, scale: 0.9 }));
  yield;
  for (const R of MAP.rivers) for (let i = 5; i < R.line.length; i += phone ? 11 : 7) {
    const [x, z] = R.line[i], s = rnd() < 0.5 ? -1 : 1, ox = x + s * (R.w + 1.4), oz = z + (rnd() - 0.5) * 1.5;
    if (free(ox, oz, 1.3, 4.5) && !inPoly(SEA, ox, oz)) stamp(COTTON, ox, oz, { cross: true, scale: 0.85 + rnd() * 0.3 });
  }
  yield;
  // sage across the basins, saguaros in the Sonoran desert
  scatter(Math.round(70 * dense), { x0: -40, x1: 44, z0: -84, z1: -6 }, (x, z) => free(x, z, 1.2, 4.5), (x, z) => stamp(SAGE, x, z, { scale: 0.9 + rnd() * 0.4 }));
  scatter(Math.round(30 * dense), { x0: -90, x1: -40, z0: -64, z1: 8 }, (x, z) => free(x, z, 1.2, 4.5), (x, z) => stamp(SAGE, x, z, { scale: 0.9 }));
  scatter(Math.round(36 * dense), { x0: -92, x1: -64, z0: -62, z1: -10 }, (x, z) => free(x, z, 1.4, 4.5), (x, z) => stamp(SAGUARO, x, z, { cross: true, scale: 0.8 + rnd() * 0.4 }));
  yield;
  // the towns' own buildings: a small library printed once and cloned into every town and homestead
  const LIB = buildingLibrary(S, C, paper);
  const homestead = (x, z) => { put(LIB.cabin[Math.floor(rnd() * LIB.cabin.length)].clone(), { x, z, yaw: (rnd() - 0.5) * 0.4, scale: TOWN_SCALE * 0.8 }); return true; };
  yield;
  // plains life: bison herds, wagons on the trail, homesteads with a haystack and a windmill
  for (const [hx, hz] of [[-40, 50], [30, 46], [48, 70], [-56, 70], [-6, 44]]) for (let k = 0; k < 5; k++) { const x = hx + (rnd() - 0.5) * 7, z = hz + (rnd() - 0.5) * 4; if (free(x, z, 1.4, 5)) stamp(BISON, x, z, { scale: 0.95 }); }
  for (const [x, z] of [[19, 30], [22, 32], [29, -32], [33, -48]]) if (free(x, z, 1.4, 4)) stamp(WAGON, x, z);
  scatter(Math.round(18 * dense), { x0: -80, x1: 70, z0: 40, z1: 125 }, (x, z) => free(x, z, 2.4, 7), (x, z) => {
    const C2 = homestead(x, z); if (C2) { stamp(HAY, x + 2.1, z + 0.6); if (rnd() < 0.6) stamp(MILL, x - 2.0, z - 0.6, { cross: true }); else stamp(COTTON, x - 2.0, z - 0.8, { cross: true, scale: 0.9 }); }
  });
  yield;

  // ---- the fill: a jittered grid over the map, each cell a chance of a piece of its country, in clumps ----
  const hash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const sm = (t) => t * t * (3 - 2 * t);
  const vnoise = (x, z, sc) => { const fx = x / sc, fz = z / sc, i = Math.floor(fx), j = Math.floor(fz), u = sm(fx - i), v = sm(fz - j), a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const BIG = RANGES.filter((R) => R.h >= 5.5 && !R.hills);
  const nearRange = (x, z) => { let best = Infinity; for (const R of BIG) { const dx = x < R.x0 ? R.x0 - x : x > R.x1 ? x - R.x1 : 0, dz = z - R.z, dd = dz < -3 ? (-3 - dz) * 1.4 : dz > 9 ? dz - 9 : 0; best = Math.min(best, Math.hypot(dx, dd)); } return best; };
  const biome = (x, z) => {
    if (x > 40 && z < -78) return 'forest';
    if (Math.hypot((x - 46) / 10, (z - 28) / 9) < 1) return 'forest';
    if (nearRange(x, z) < 8) return 'mountain';
    if (z > 30) return x < -40 ? 'llano' : 'plains';
    if (z < -95 && x < 30) return 'valley';
    if (x < -64) return 'sonoran';
    if (x < -18 && z > -66) return 'plateau';
    return 'basin';
  };
  const FILL = {
    forest: [0.8, [[PINES, 1, true]]],
    mountain: [0.55, [[PINES, 0.8, true], [OUTCROP, 0.2, 'quarter']]],
    plains: [0.34, [[COTTON, 0.3, true], [HAY, 0.2], [SAGE, 0.26], [BISON, 0.12], ['home', 0.12]]],
    llano: [0.22, [[SAGE, 0.5], [MESA, 0.18, false, 0.6], [BISON, 0.14], [OUTCROP, 0.18, 'quarter']]],
    valley: [0.36, [[COTTON, 0.5, true], [HAY, 0.28], ['home', 0.1], [SAGE, 0.12]]],
    sonoran: [0.42, [[SAGUARO, 0.45, true], [SAGE, 0.33], [OUTCROP, 0.12, 'quarter'], [MESA, 0.1, false, 0.7]]],
    plateau: [0.34, [[MESA, 0.3, false, 0.75], [SAGE, 0.38], [OUTCROP, 0.2, 'quarter'], [PINES, 0.12, true]]],
    basin: [0.3, [[SAGE, 0.64], [OUTCROP, 0.2, 'quarter'], [MESA, 0.16, false, 0.6]]],
  };
  const cell = phone ? 3.5 : 3.1;
  let filled = 0;
  for (let x = PLAY.x0 - 6; x < PLAY.x1 + 6; x += cell) {
    for (let z = PLAY.z0 - 8; z < PLAY.z1 + 8; z += cell) {
      const px = x + (rnd() - 0.5) * cell * 0.9, pz = z + (rnd() - 0.5) * cell * 0.9, b = biome(px, pz), [p, kinds] = FILL[b];
      const clump = 0.35 + 1.3 * vnoise(px, pz, b === 'forest' || b === 'mountain' ? 9 : 13);
      if (rnd() > p * clump || !free(px, pz, 1.3, 5)) continue;
      let r = rnd(), kind = kinds[0];
      for (const k of kinds) { if (r < k[1]) { kind = k; break; } r -= k[1]; }
      const [set, , cross = false, sc = 1] = kind;
      if (set === 'home') { homestead(px, pz); if (free(px + 2.1, pz + 0.6, 1.2, 5)) stamp(HAY, px + 2.1, pz + 0.6); }
      else stamp(set, px, pz, { cross, scale: sc * (0.85 + rnd() * 0.4) });
      if (++filled % 60 === 0) yield;
    }
  }
  yield;

  // ---- the towns' own buildings ----
  const MINES = new Set(['deadwood', 'leadville', 'virginia_city', 'helena']);
  for (const n of MAP.nodes.values()) {
    if (n.kind !== 'city') continue;
    const slots = townSlots(n.id).gen, count = { 4: 12, 3: 9, 2: 6, 1: 4 }[n.value] ?? 6;
    for (let i = 0; i < Math.min(count, slots.length); i++) {
      const [x, z] = slots[i], yaw = (rnd() - 0.5) * 0.3;
      let piece;
      if (i === 0 && MINES.has(n.id)) { stamp(HEAD, x, z, { scale: 1.1 }); continue; }
      if (i === 2 && n.value >= 3) piece = LIB.church[0].clone();
      else if (i === 3 && n.value >= 3) { put(C.card(K.towerOutline(), null, { materials: LIB.towerMat, cross: true }), { x, z, yaw: crossYaw(), scale: 1.25 }); continue; }
      else piece = (i % 2 === 0 || n.value <= 1 ? LIB.store : LIB.cabin)[Math.floor(rnd() * 97) % (i % 2 === 0 || n.value <= 1 ? LIB.store.length : LIB.cabin.length)].clone();
      put(piece, { x, z, yaw, scale: TOWN_SCALE });
    }
    // a cottonwood or two at the edge of town
    for (const [x, z] of slots.slice(count, count + 1)) stamp(n.region === 'Basin and Desert' ? SAGE : COTTON, x, z, { cross: n.region !== 'Basin and Desert', scale: 1.1 });
    yield;
  }
  // tents at the survey camps on the passes
  for (const id of ['south_pass', 'raton_pass', 'marias_pass', 'cajon_pass']) { const n = MAP.nodes.get(id); for (const [dx, dz] of [[-3.2, 1.4], [3.4, 1.8]]) if (free(n.x + dx, n.z + dz, 1.3, 0)) stamp(TENT, n.x + dx, n.z + dz, { scale: 1.1 }); }
  void NATIONS;
  return roots;
}

/** cabins, false-front stores, a church: printed once per season, cloned into towns and homesteads */
export function buildingLibrary(S, C, paper) {
  const cabin = [0, 1, 2].map((i) => boxFold({ w: 1.5, d: 1.2, wallH: 0.95, roofH: 0.6, paper, seed: 900 + i * 13, print: C.opts(TOWN_SCALE, 0.9),
    paints: { front: K.paintCabinFront(S, 900 + i), gable: K.paintBoards(S.board, { vertical: false, seed: 901 + i }), roof: K.paintRoof(S.roof, 900 + i) } }));
  const SIGNS = [['HOTEL', '#c9a27a', 1, 2], ['BANK', '#d8c6a4', 2, 1], ['GENERAL', '#b9867a', 0, 1], ['SALOON', '#b98a6b', 1, 1], ['FEED', '#cdb48c', 0, 1], ['MERCANTILE', '#d6c29e', 1, 2], ['LIVERY', '#bfa07c', 2, 1], ['ASSAY', '#c8ad86', 0, 1]];
  const store = SIGNS.map(([sign, color, kind, storey], i) => {
    const w = sign.length > 7 ? 2.0 : 1.7, wallH = storey > 1 ? 1.9 : 1.25, seed = 950 + i * 7;
    const n = boxFold({ w, d: 1.9, wallH, roofH: 0.45, paper, seed, print: C.opts(TOWN_SCALE, 0.9),
      paints: { front: K.paintBoards(color, { vertical: false, seed }), gable: K.paintBoards(S.board, { vertical: false, seed: seed + 2 }), roof: K.paintRoof(S.tin, seed) } });
    const ffh = wallH + 0.75, ff = makeCard(K.falseFrontOutline(w + 0.1, ffh, kind), { paint: K.paintStoreFront(S, seed, { color, sign, storey }), paper, seed: seed + 9, thickness: 0.06, edgeWidth: 0.05, ...C.opts(TOWN_SCALE, 0.9), back: 'kraft' });
    ff.position.z = 0.12; n.add(ff);
    return n;
  });
  const church = [(() => {
    const n = boxFold({ w: 1.6, d: 2.2, wallH: 1.3, roofH: 0.8, paper, seed: 990, print: C.opts(TOWN_SCALE, 0.9),
      paints: { front: K.paintBoards('#ece2cc', { vertical: false, seed: 990 }), gable: K.paintBoards('#e4d8c0', { vertical: false, seed: 991 }), roof: K.paintRoof(S.roof, 990) } });
    const ff = makeCard(K.steepleOutline(1.7, 2.3), { paint: K.paintChurchFront(S, 992), paper, seed: 993, thickness: 0.06, edgeWidth: 0.05, ...C.opts(TOWN_SCALE, 0.9), back: 'kraft' });
    ff.position.z = 0.12; n.add(ff);
    return n;
  })()];
  const towerMat = C.printed(K.towerOutline(), K.paintTower(S), { cross: true });
  // the folds stand (follow(1) ran in boxFold); drop the closures so clone() copies plain data only
  for (const g of [...cabin, ...store, ...church]) g.traverse((o) => { o.userData = {}; });
  return { cabin, store, church, towerMat };
}
