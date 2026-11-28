import {
  CITIES,
  CITY_IDS,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGES,
  EDGES_BY_NODE,
  LOCAL_CONTRACT_COUNT,
  NODE_BY_ID,
  NODE_IDS,
  type CityId,
  type EdgeDef,
  type EdgeId,
  type NodeId,
} from "../map-data.ts";
import { getBuildPrice } from "../engine.ts";

export interface ContractCorridorPath {
  readonly edgeIds: readonly EdgeId[];
  readonly totalBaseCost: number;
  readonly hasWinterEdge: boolean;
}

export interface CityContractProfile {
  readonly localGrain: number;
  readonly localOther: number;
  readonly regionalGrain: number;
  readonly regionalOther: number;
}

export const NODE_INDEX: Readonly<Record<NodeId, number>> = Object.fromEntries(
  NODE_IDS.map((id, idx) => [id, idx]),
) as Readonly<Record<NodeId, number>>;

export const CITY_VALUE_BY_NODE: Readonly<Record<NodeId, number>> = Object.fromEntries(
  NODE_IDS.map((id) => {
    const node = NODE_BY_ID[id];
    return [id, node.value ?? 0];
  }),
) as Readonly<Record<NodeId, number>>;

export const IS_CITY_NODE: Readonly<Record<NodeId, boolean>> = Object.fromEntries(
  NODE_IDS.map((id) => [id, NODE_BY_ID[id].kind === "city"]),
) as Readonly<Record<NodeId, boolean>>;

export const CORRIDOR_EDGES: Readonly<Record<string, readonly EdgeDef[]>> = (() => {
  const map: Record<string, EdgeDef[]> = {};
  for (const edge of EDGES) {
    const list = map[edge.corridorId];
    if (list) {
      list.push(edge);
    } else {
      map[edge.corridorId] = [edge];
    }
  }
  return map;
})();

/** Map from edgeId to its sibling lane edgeId on double-track corridors, or null. */
export const SIBLING_EDGE: Readonly<Record<EdgeId, EdgeId | null>> = (() => {
  const map = {} as Record<EdgeId, EdgeId | null>;
  for (const edge of EDGES) {
    const siblings = CORRIDOR_EDGES[edge.corridorId]!;
    const other = siblings.find((e) => e.id !== edge.id);
    map[edge.id] = other ? other.id : null;
  }
  return map;
})();

function computeAllPairsDist(ignoreWinterClosed: boolean): readonly (readonly number[])[] {
  const n = NODE_IDS.length;
  const dist: number[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => 99));
  for (let i = 0; i < n; i++) {
    dist[i]![i] = 0;
  }
  for (const edge of EDGES) {
    if (ignoreWinterClosed && edge.winterClosed) continue;
    const u = NODE_INDEX[edge.endpoints[0]];
    const v = NODE_INDEX[edge.endpoints[1]];
    dist[u]![v] = 1;
    dist[v]![u] = 1;
  }
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      const ik = dist[i]![k]!;
      if (ik >= 99) continue;
      for (let j = 0; j < n; j++) {
        const through = ik + dist[k]![j]!;
        if (through < dist[i]![j]!) {
          dist[i]![j] = through;
        }
      }
    }
  }
  return dist;
}

/** All-pairs shortest hop distance on the full map. */
export const ALL_PAIRS_DIST: readonly (readonly number[])[] = computeAllPairsDist(false);

/** All-pairs shortest hop distance when winter-closed (H) edges are closed. */
export const WINTER_PAIRS_DIST: readonly (readonly number[])[] = computeAllPairsDist(true);

/**
 * Find up to `maxPaths` low-cost simple paths between origin and destination
 * using only lane-1 corridor representatives (double-track lanes are expanded
 * dynamically at evaluation time via SIBLING_EDGE).
 */
function findCandidatePaths(origin: CityId, destination: CityId, maxPaths: number): ContractCorridorPath[] {
  interface QueueItem {
    node: NodeId;
    cost: number;
    edgeIds: EdgeId[];
    visited: Set<NodeId>;
  }

  const results: ContractCorridorPath[] = [];
  const queue: QueueItem[] = [
    { node: origin, cost: 0, edgeIds: [], visited: new Set<NodeId>([origin]) },
  ];

  // Max reasonable hops for any contract path (longest is Ogden -> San Francisco = 5 hops).
  const maxHops = 8;

  while (queue.length > 0 && results.length < maxPaths) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      const a = queue[i]!;
      const b = queue[bestIdx]!;
      if (a.cost < b.cost || (a.cost === b.cost && a.edgeIds.length < b.edgeIds.length)) {
        bestIdx = i;
      }
    }
    const current = queue.splice(bestIdx, 1)[0]!;
    if (current.node === destination) {
      const hasWinterEdge = current.edgeIds.some((id) => EDGE_BY_ID[id].winterClosed);
      results.push({
        edgeIds: current.edgeIds,
        totalBaseCost: current.cost,
        hasWinterEdge,
      });
      continue;
    }
    if (current.edgeIds.length >= maxHops) continue;

    for (const edge of EDGES_BY_NODE[current.node]) {
      // Only traverse lane 1 to avoid duplicating parallel P corridors.
      if (edge.lane !== 1) continue;
      const nextNode = edge.endpoints[0] === current.node ? edge.endpoints[1] : edge.endpoints[0];
      if (current.visited.has(nextNode)) continue;
      const edgeCost = getBuildPrice(edge.id, "summer").totalCost;
      const nextVisited = new Set(current.visited);
      nextVisited.add(nextNode);
      queue.push({
        node: nextNode,
        cost: current.cost + edgeCost,
        edgeIds: [...current.edgeIds, edge.id],
        visited: nextVisited,
      });
    }
  }

  return results;
}

/** Precomputed top 3 low-cost simple paths (lane-1 corridor reps) for each contract template. */
export const CONTRACT_PATHS: readonly (readonly ContractCorridorPath[])[] = CONTRACT_TEMPLATES.map(
  (template) => findCandidatePaths(template.origin, template.destination, 3),
);

/** Precomputed map from corridorId -> list of regional contract indices that use it on their primary paths. */
export const CORRIDOR_REGIONAL_WEIGHT: Readonly<Record<string, number>> = (() => {
  const weights: Record<string, number> = {};
  for (const edge of EDGES) {
    weights[edge.corridorId] = 0;
  }
  for (let i = LOCAL_CONTRACT_COUNT; i < CONTRACT_TEMPLATES.length; i++) {
    const template = CONTRACT_TEMPLATES[i]!;
    const paths = CONTRACT_PATHS[i]!;
    const primary = paths[0];
    if (!primary) continue;
    const perEdge = template.basePayout / primary.edgeIds.length;
    for (const edgeId of primary.edgeIds) {
      const corridorId = EDGE_BY_ID[edgeId].corridorId;
      weights[corridorId] = (weights[corridorId] ?? 0) + perEdge;
    }
  }
  return weights;
})();

/** Precomputed contract cargo counts per city for evaluating level-3 upgrades. */
export const CITY_CONTRACT_PROFILE: Readonly<Record<CityId, CityContractProfile>> = (() => {
  const map = {} as Record<CityId, CityContractProfile>;
  for (const cityId of CITY_IDS) {
    let localGrain = 0;
    let localOther = 0;
    let regionalGrain = 0;
    let regionalOther = 0;
    for (const c of CONTRACT_TEMPLATES) {
      if (c.origin !== cityId && c.destination !== cityId) continue;
      if (c.kind === "local") {
        if (c.cargo === "grain") localGrain++;
        else localOther++;
      } else {
        if (c.cargo === "grain") regionalGrain++;
        else regionalOther++;
      }
    }
    map[cityId] = { localGrain, localOther, regionalGrain, regionalOther };
  }
  return map;
})();

/** Precomputed list of city IDs ordered by descending value. */
export const CITIES_BY_VALUE: readonly CityId[] = [...CITIES]
  .sort((a, b) => b.value - a.value)
  .map((c) => c.id);
