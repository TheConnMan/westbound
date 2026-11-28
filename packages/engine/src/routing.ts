import {
  EDGES_BY_NODE,
  type CityId,
  type EdgeId,
  type NodeId,
} from "./map-data.ts";
import type { GameState, TollPayment } from "./types.ts";

export interface FreightRoute {
  edgeIds: EdgeId[];
  tolls: TollPayment[];
  totalTolls: number;
}

interface PathEntry {
  node: NodeId;
  tolls: number;
  edgeIds: EdgeId[];
}

function comparePath(a: PathEntry, b: PathEntry): number {
  if (a.tolls !== b.tolls) return a.tolls - b.tolls;
  if (a.edgeIds.length !== b.edgeIds.length) return a.edgeIds.length - b.edgeIds.length;
  for (let i = 0; i < a.edgeIds.length; i++) {
    const ea = a.edgeIds[i]!;
    const eb = b.edgeIds[i]!;
    if (ea !== eb) return ea < eb ? -1 : 1;
  }
  return 0;
}

/**
 * Find the optimal freight route from origin to destination on open built track.
 * Minimizes tolls, then segment count, then lexicographic edge ID sequence.
 */
export function findBestFreightRoute(
  state: GameState,
  shipper: number,
  origin: CityId,
  destination: CityId,
): FreightRoute | null {
  // Fast reject when either terminal has no open built incident track.
  let originHasBuilt = false;
  for (const edge of EDGES_BY_NODE[origin]) {
    if ((state.season !== "winter" || !edge.winterClosed) && state.trackOwners[edge.id] !== null) {
      originHasBuilt = true;
      break;
    }
  }
  if (!originHasBuilt) return null;

  let destHasBuilt = false;
  for (const edge of EDGES_BY_NODE[destination]) {
    if ((state.season !== "winter" || !edge.winterClosed) && state.trackOwners[edge.id] !== null) {
      destHasBuilt = true;
      break;
    }
  }
  if (!destHasBuilt) return null;

  const bestByNode = new Map<NodeId, PathEntry>();
  const settled = new Set<NodeId>();

  bestByNode.set(origin, { node: origin, tolls: 0, edgeIds: [] });

  while (true) {
    let current: PathEntry | null = null;
    for (const [node, entry] of bestByNode) {
      if (settled.has(node)) continue;
      if (current === null || comparePath(entry, current) < 0) {
        current = entry;
      }
    }
    if (current === null) return null;
    if (current.node === destination) {
      const tollByOwner = new Map<number, number>();
      for (const edgeId of current.edgeIds) {
        const owner = state.trackOwners[edgeId];
        if (owner !== null && owner !== shipper) {
          tollByOwner.set(owner, (tollByOwner.get(owner) ?? 0) + 1);
        }
      }
      const tolls: TollPayment[] = [...tollByOwner.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([owner, amount]) => ({ owner, amount }));
      return {
        edgeIds: current.edgeIds,
        tolls,
        totalTolls: current.tolls,
      };
    }

    settled.add(current.node);
    const incident = EDGES_BY_NODE[current.node];
    for (const edge of incident) {
      if (state.season === "winter" && edge.winterClosed) continue;
      const owner = state.trackOwners[edge.id];
      if (owner === null) continue;
      const nextNode = edge.endpoints[0] === current.node ? edge.endpoints[1] : edge.endpoints[0];
      if (settled.has(nextNode)) continue;

      const nextEntry: PathEntry = {
        node: nextNode,
        tolls: current.tolls + (owner === shipper ? 0 : 1),
        edgeIds: [...current.edgeIds, edge.id],
      };
      const existing = bestByNode.get(nextNode);
      if (existing === undefined || comparePath(nextEntry, existing) < 0) {
        bestByNode.set(nextNode, nextEntry);
      }
    }
  }
}
