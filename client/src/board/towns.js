// Westbound board: where things stand around each city. The season scenery places a town's own buildings in the
// back slots; the state pieces (improvements, pennants) take the front slots, so a town grows by adding cards beside
// the old ones and never by scaling. Deterministic and pure (no three.js).
import { MAP, distTo, inPoly, ALL_LANES } from './map.js';
import { COAST, LAKES } from './layout.js';

export const TOWN_SCALE = 1.2;
const SEA = [...COAST, [130, -260], [-130, -260]];

/** is (x, z) clear of track, water and other towns by margin m? */
export function clearAt(x, z, m = 1.2, { lanes = true, water = true, nodes = 4.5, skipNode = null } = {}) {
  if (lanes) for (const l of ALL_LANES) if (distTo(l, x, z) < m) return false;
  if (water) {
    for (const r of MAP.rivers) if (distTo(r.line, x, z) < r.w + m * 0.8) return false;
    for (const Lk of LAKES) if (inPoly(Lk.pts, x, z) || distTo([...Lk.pts, Lk.pts[0]], x, z) < m * 0.8) return false;
    if (inPoly(SEA, x, z) || distTo(SEA.slice(0, -2), x, z) < m) return false;
  }
  if (nodes) for (const n of MAP.nodes.values()) if (n.id !== skipNode && Math.hypot(n.x - x, n.z - z) < nodes) return false;
  return true;
}
/** the plate label of a city sits below its ring: keep pieces off it */
export function labelBox(n) {
  const w = n.name.length * 0.62 * (n.value >= 3 ? 1.25 : 1.05) + 1.2, z = n.z + 4.6 + n.value * 0.35;
  return { x0: n.x - w / 2, x1: n.x + w / 2, z0: z - 1.0, z1: z + 1.0 };
}
export const inLabel = (x, z, pad = 0.6) => {
  for (const n of MAP.nodes.values()) { if (n.kind !== 'city') continue; const b = labelBox(n); if (x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) return true; }
  return false;
};

function slotsFor(n) {
  const cands = [];
  for (const [r, step] of [[2.3, 30], [3.7, 24], [5.1, 20], [6.4, 18], [7.7, 16], [9.0, 14]]) for (let a = 0; a < 360; a += step) {
    const ar = (a + r * 7) * Math.PI / 180, x = n.x + Math.cos(ar) * r * TOWN_SCALE / 1.2, z = n.z + Math.sin(ar) * r * TOWN_SCALE / 1.2;
    if (!clearAt(x, z, 1.25, { nodes: 0 })) continue;
    if (inLabel(x, z, 0.3)) continue;
    let near = false; for (const m of MAP.nodes.values()) if (m.id !== n.id && Math.hypot(m.x - x, m.z - z) < 5) near = true;
    if (near) continue;
    cands.push({ x, z, r, front: z - n.z });
  }
  const pick = (list, k, score, gap = 2.2, taken = []) => {
    const out = [];
    const sorted = [...list].sort((a, b) => score(a) - score(b));
    for (const c of sorted) {
      if (out.length >= k) break;
      if ([...taken, ...out].some((o) => Math.hypot(o.x - c.x, o.z - c.z) < gap)) continue;
      out.push(c);
    }
    return out;
  };
  // improvements: near, and in front (toward the camera) so they read; then the town's own buildings behind
  const imp = pick(cands, 6, (c) => c.r * 1.0 - Math.max(-1, Math.min(1.5, c.front)) * 1.1, 2.3);
  const gen = pick(cands, 13, (c) => c.r * 0.8 + Math.max(-2, Math.min(2, c.front)) * 0.9, 2.3, imp);
  return { imp: imp.map((c) => [c.x, c.z]), gen: gen.map((c) => [c.x, c.z]) };
}

const cache = new Map();
/** slots of a city: { imp: [[x, z] x up to 6], gen: [[x, z] ...] } */
export function townSlots(id) {
  if (!cache.has(id)) cache.set(id, slotsFor(MAP.nodes.get(id)));
  return cache.get(id);
}
/** where crew k of n at a node stands: on the line near the node, never on the buildings */
export function crewSpot(nodeId, k, n) {
  const N = MAP.nodes.get(nodeId);
  const ring = [[0, 1.2], [1.6, 0.6], [-1.6, 0.6], [0.9, -0.6], [-0.9, -0.6], [2.6, 1.4], [-2.6, 1.4], [0, 2.4], [1.8, 2.2], [-1.8, 2.2], [3.0, -0.2], [-3.0, -0.2]];
  const [dx, dz] = ring[k % ring.length];
  return [N.x + dx * (n > 1 ? 1 : 0.6), N.z + dz];
}
