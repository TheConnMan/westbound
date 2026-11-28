// Westbound board: the map model the board draws from. The engine's map data (nodes, segments, regions) plus the
// presentation layout: node positions, a curve per lane, bridge sites, and the queries picking needs. No three.js.
import { NODES as ENGINE_NODES, EDGES as ENGINE_EDGES, REGION_BY_ID } from '../../../packages/engine/src/map-data.ts';
import { NODE_AT, BEND, RIVERS, LAKES } from './layout.js';

// The engine's records in the board's shape. `value` is the city's score value; `size` (1 to 4) is how large the
// town prints, from the smallest city value (3) to the largest (6).
const NODES = ENGINE_NODES.map((n) => ({
  id: n.id, name: n.name, kind: n.kind, region: n.regionId ? REGION_BY_ID[n.regionId].name : null,
  value: n.value ?? 0, size: n.value ? Math.max(1, Math.min(4, n.value - 2)) : 0,
}));
const EDGES = ENGINE_EDGES.map((e) => ({
  id: e.id, a: e.endpoints[0], b: e.endpoints[1], lane: e.lane, lanes: e.lanes, tier: e.tier,
  bridge: e.bridge, winter: e.winterClosed, right: e.rightOfWay,
}));

// ---- polyline helpers ------------------------------------------------------------------------------------------
export function catmull(pts, n) {   // a Catmull-Rom curve through the control points: track and rivers bend, never kink
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
export function arcLength(pts) { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return s; }
/** point and heading at distance d along pts (S0 = arcLength(pts)) */
export function along(pts, S0, d) {
  let i = 1; while (i < pts.length - 1 && S0[i] < d) i++;
  const t = Math.min(1, Math.max(0, (d - S0[i - 1]) / Math.max(1e-6, S0[i] - S0[i - 1]))), [ax, az] = pts[i - 1], [bx, bz] = pts[i];
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: bx - ax, dz: bz - az };
}
export function distTo(pts, x, z) {
  let m = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L));
    m = Math.min(m, Math.hypot(ax + vx * t - x, az + vz * t - z));
  }
  return m;
}
export function inPoly(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; }
  return c;
}
/** offset a polyline sideways by d (+ = left of the direction of travel) */
export function offsetLine(pts, d) {
  return pts.map(([x, z], i) => {
    const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(pts.length - 1, i + 1)], tx = bx - ax, tz = bz - az, n = Math.hypot(tx, tz) || 1;
    return [x - tz / n * d, z + tx / n * d];
  });
}
/** every crossing of two polylines: [{ x, z, ta (distance along a), dx, dz }] */
export function crossings(a, b) {
  const Sa = arcLength(a), out = [];
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) {
    const [p0x, p0z] = a[i - 1], [p1x, p1z] = a[i], [q0x, q0z] = b[j - 1], [q1x, q1z] = b[j];
    const rx = p1x - p0x, rz = p1z - p0z, sx = q1x - q0x, sz = q1z - q0z, den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((q0x - p0x) * sz - (q0z - p0z) * sx) / den, u = ((q0x - p0x) * rz - (q0z - p0z) * rx) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push({ x: p0x + rx * t, z: p0z + rz * t, ta: Sa[i - 1] + (Sa[i] - Sa[i - 1]) * t, dx: rx, dz: rz });
  }
  return out;
}
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---- the map -----------------------------------------------------------------------------------------------------
export const LANE_GAP = 0.62;   // half the spacing of a double-track corridor's two lanes

function buildMap() {
  const nodes = new Map(), edges = new Map(), byPair = new Map(), adj = new Map();
  for (const n of NODES) {
    const at = NODE_AT[n.id];
    if (!at) throw new Error(`board layout: no position for node ${n.id}`);
    nodes.set(n.id, { ...n, x: at[0], z: at[1] });
    adj.set(n.id, []);
  }
  const rivers = RIVERS.map((r) => ({ ...r, line: catmull(r.pts, 8) }));
  for (const e of EDGES) {
    const A = nodes.get(e.a), B = nodes.get(e.b), pair = `${e.a}~${e.b}`;
    let base = byPair.get(pair);
    if (!base) {
      const L = Math.hypot(B.x - A.x, B.z - A.z), nx = -(B.z - A.z) / L, nz = (B.x - A.x) / L;
      const h = hash(pair), bend = BEND[pair] ?? ((h % 1000) / 1000 - 0.5) * 0.16 * L;
      const k = ((h >> 10) % 1000) / 1000 * 0.2 - 0.1;   // where along the edge the bend sits
      const mid = [A.x + (B.x - A.x) * (0.5 + k) + nx * bend, A.z + (B.z - A.z) * (0.5 + k) + nz * bend];
      const line = catmull([[A.x, A.z], mid, [B.x, B.z]], Math.max(8, Math.round(L / 1.2)));
      base = { pair, line, length: arcLength(line).at(-1) };
      byPair.set(pair, base);
    }
    const off = e.lanes === 2 ? (e.lane === 1 ? LANE_GAP : -LANE_GAP) : 0;
    // the lanes meet at the nodes: the offset eases to zero over the last few units at each end
    const S0 = arcLength(base.line), Lb = S0.at(-1), ease = Math.min(3.2, Lb * 0.25);
    const line = off ? base.line.map(([x, z], i) => {
      const s = Math.min(S0[i], Lb - S0[i]), k = Math.min(1, s / ease), kk = k * k * (3 - 2 * k);
      const [ax, az] = base.line[Math.max(0, i - 1)], [bx, bz] = base.line[Math.min(base.line.length - 1, i + 1)], tx = bx - ax, tz = bz - az, n = Math.hypot(tx, tz) || 1;
      return [x - tz / n * off * kk, z + tx / n * off * kk];
    }) : base.line;
    const S = arcLength(line), mid = along(line, S, S.at(-1) / 2);
    let bridge = null;
    if (e.bridge) {
      let best = null;
      for (const r of rivers) for (const c of crossings(line, r.line)) {
        if (c.ta < 3.5 || c.ta > S.at(-1) - 3.5) continue;   // never in a town: a bridge stands out on the line
        if (!best || Math.abs(c.ta - S.at(-1) / 2) < Math.abs(best.ta - S.at(-1) / 2)) best = { ...c, river: r.name, w: r.w };
      }
      bridge = best || { x: mid.x, z: mid.z, ta: S.at(-1) / 2, dx: mid.dx, dz: mid.dz, river: null, w: 0.6 };
    }
    const E = { ...e, pair, line, S, length: S.at(-1), mid: [mid.x, mid.z], bridgeAt: bridge };
    edges.set(e.id, E);
    adj.get(e.a).push(E); adj.get(e.b).push(E);
  }
  return { nodes, edges, adj, rivers, lakes: LAKES };
}
export const MAP = buildMap();

/** the lane polyline of an edge oriented from node `from` */
export function laneFrom(edge, from) { return from === edge.a ? edge.line : [...edge.line].reverse(); }
/** a crew's path along consecutive edges from a node: one polyline */
export function pathAlong(edgeIds, fromNodeId) {
  let at = fromNodeId; const out = [];
  for (const id of edgeIds) {
    const e = MAP.edges.get(id);
    if (!e) continue;
    const seg = laneFrom(e, at);
    out.push(...(out.length ? seg.slice(1) : seg));
    at = at === e.a ? e.b : e.a;
  }
  return { pts: out, to: at };
}
export const nodeAt = (id) => { const n = MAP.nodes.get(id); return n ? [n.x, n.z] : null; };
export const isCity = (id) => MAP.nodes.get(id)?.kind === 'city';
/** the nearest node to (x, z) and its distance */
export function nearestNode(x, z) {
  let best = null, bd = Infinity;
  for (const n of MAP.nodes.values()) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
  return { node: best, d: bd };
}
/** the nearest lane to (x, z) and its distance */
export function nearestEdge(x, z) {
  let best = null, bd = Infinity;
  for (const e of MAP.edges.values()) { const d = distTo(e.line, x, z); if (d < bd) { bd = d; best = e; } }
  return { edge: best, d: bd };
}
/** every route line (for keeping dressing off the track) */
export const ROUTE_LINES = [...new Map([...MAP.edges.values()].map((e) => [e.pair, e])).values()].map((e) => e.line);
export const ALL_LANES = [...MAP.edges.values()].map((e) => e.line);
