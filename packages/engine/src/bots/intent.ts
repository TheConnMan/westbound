import {
  CITIES,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGES,
  EDGES_BY_NODE,
  LOCAL_CONTRACT_COUNT,
  TOTAL_ROUNDS,
  type CargoType,
  type CityId,
  type EdgeId,
  type NodeId,
} from "../map-data.ts";
import {
  IMPROVEMENT_COST,
  UPGRADE_SHIPMENT_BONUS,
  getBuildPrice,
  isEdgeOpen,
} from "../engine.ts";
import { findBestFreightRoute } from "../routing.ts";
import { BOND_AMOUNT, MAX_BONDS, type GameState, type Improvement, type SeatState } from "../types.ts";
import {
  SUMMER_EDGE_COST,
  computeProgressScore,
  computeRegionalPlanScore,
  evaluateState,
  normalizeBotLevel,
  type BotLevel,
} from "./evaluate.ts";
import {
  CITY_VALUE_BY_NODE,
  CONTRACT_PATHS,
  IS_CITY_NODE,
  SIBLING_EDGE,
} from "./precomputed.ts";

export interface TargetContractIntent {
  readonly templateIndex: number;
  readonly origin: CityId;
  readonly destination: CityId;
  readonly cargo: CargoType;
  readonly basePayout: number;
  readonly activeThisRound: boolean;
  readonly status: "ready_to_ship" | "building_towards";
  readonly unbuiltEdges: readonly EdgeId[];
  readonly score: number;
}

export interface TargetCorridorIntent {
  readonly edgeId: EdgeId;
  readonly corridorId: string;
  readonly endpoints: readonly [NodeId, NodeId];
  readonly cost: number;
  readonly score: number;
}

export interface TargetTownIntent {
  readonly townId: CityId;
  readonly currentImprovement: Improvement | null;
  readonly nextImprovement: Improvement;
  readonly cost: number;
  readonly score: number;
}

export type BondStance = "likely_issue" | "likely_repay" | "hold";

export interface BotIntent {
  readonly seat: number;
  readonly level: BotLevel;
  readonly targetContracts: readonly TargetContractIntent[];
  readonly targetCorridors: readonly TargetCorridorIntent[];
  readonly targetTowns: readonly TargetTownIntent[];
  readonly bondStance: BondStance;
}

const MAX_TARGETS = 3;

function roundScore(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function seasonalPayoutAdjustment(cargo: CargoType, season: GameState["season"]): number {
  if (season === "summer" && cargo === "cattle") return -2;
  if (season === "fall" && cargo === "grain") return 2;
  return 0;
}

function withSeatUpdate(state: GameState, seat: number, update: Partial<SeatState>): GameState {
  const nextSeats = state.seats.slice();
  nextSeats[seat] = { ...state.seats[seat]!, ...update };
  return { ...state, seats: nextSeats };
}

function hasAnyOwnedIncident(state: GameState, seat: number, nodeId: NodeId): boolean {
  for (const edge of EDGES_BY_NODE[nodeId]) {
    if (state.trackOwners[edge.id] === seat) return true;
  }
  return false;
}

function hasOpenOwnedIncident(state: GameState, seat: number, nodeId: NodeId): boolean {
  for (const edge of EDGES_BY_NODE[nodeId]) {
    if (state.trackOwners[edge.id] === seat && isEdgeOpen(edge.id, state.season)) return true;
  }
  return false;
}

function canonicalOpenUnownedEdge(state: GameState, edgeId: EdgeId): EdgeId | null {
  const edge = EDGE_BY_ID[edgeId];
  if (!isEdgeOpen(edgeId, state.season)) return null;
  if (state.trackOwners[edgeId] === null) {
    if (edge.lane === 2) {
      const sib = SIBLING_EDGE[edgeId];
      if (sib !== null && state.trackOwners[sib] === null && isEdgeOpen(sib, state.season)) {
        return sib;
      }
    }
    return edgeId;
  }
  const sib = SIBLING_EDGE[edgeId];
  if (sib !== null && state.trackOwners[sib] === null && isEdgeOpen(sib, state.season)) {
    return sib;
  }
  return null;
}

function simulateBuild(state: GameState, seat: number, edgeId: EdgeId, cost: number): GameState {
  const s = state.seats[seat]!;
  const [u, v] = EDGE_BY_ID[edgeId].endpoints;
  let crews: [NodeId, NodeId] = s.crews;
  if (s.crews[0] === u) crews = [v, s.crews[1]];
  else if (s.crews[0] === v) crews = [u, s.crews[1]];
  else if (s.crews[1] === u) crews = [s.crews[0], v];
  else if (s.crews[1] === v) crews = [s.crews[0], u];

  const nextState = withSeatUpdate(state, seat, { cash: s.cash - cost, crews });
  return {
    ...nextState,
    trackOwners: { ...state.trackOwners, [edgeId]: seat },
  };
}

function simulateDevelop(
  state: GameState,
  seat: number,
  townId: CityId,
  improvement: Improvement,
  cost: number,
): GameState {
  const s = state.seats[seat]!;
  const nextState = withSeatUpdate(state, seat, { cash: s.cash - cost });
  return {
    ...nextState,
    towns: { ...state.towns, [townId]: { owner: seat, improvement } },
  };
}

/**
 * Pure, deterministic summary of what a bot seat's evaluation would pursue next
 * (target contracts, corridors, town developments, and bond stance), derived from
 * the same value function `botTurn` uses. Works for any seat regardless of whose
 * turn is currently active.
 */
export function botIntent(
  state: GameState,
  seat: number,
  level: BotLevel | string = "standard",
): BotIntent {
  const resolvedLevel = normalizeBotLevel(level);
  if (state.finished || !Number.isInteger(seat) || seat < 0 || seat >= state.seatCount) {
    return {
      seat,
      level: resolvedLevel,
      targetContracts: [],
      targetCorridors: [],
      targetTowns: [],
      bondStance: "hold",
    };
  }

  const s = state.seats[seat]!;
  const roundsLeft = TOTAL_ROUNDS - 1 - state.round;
  const isFinalRound = roundsLeft <= 0;
  const isStandard = resolvedLevel === "standard";
  const isWinter = state.season === "winter";
  const effectiveRounds = isStandard ? roundsLeft : Math.min(roundsLeft, 4);
  const baseScore = evaluateState(state, seat, resolvedLevel);

  const activeTemplates = new Set<number>();
  for (const c of state.contracts) {
    if (!c.fulfilled) activeTemplates.add(c.templateIndex);
  }

  // 1. Target contracts (using the exact same scoring formulas as evaluateState)
  const contractCandidates: TargetContractIntent[] = [];
  for (let idx = 0; idx < CONTRACT_TEMPLATES.length; idx++) {
    const template = CONTRACT_TEMPLATES[idx]!;
    const isLocal = idx < LOCAL_CONTRACT_COUNT;
    const isActiveNow = activeTemplates.has(idx);

    const originTown = state.towns[template.origin];
    const destTown = state.towns[template.destination];
    const hasOpenTerminal =
      (originTown !== null && originTown.owner === seat) ||
      (destTown !== null && destTown.owner === seat) ||
      hasOpenOwnedIncident(state, seat, template.origin) ||
      hasOpenOwnedIncident(state, seat, template.destination);
    const hasAnyTerminal =
      hasOpenTerminal ||
      hasAnyOwnedIncident(state, seat, template.origin) ||
      hasAnyOwnedIncident(state, seat, template.destination);

    const requiredUpgrade = template.cargo === "grain" ? "grain_elevator" : "freight_yard";
    const hasUpgradeBonus =
      (originTown !== null && originTown.owner === seat && originTown.improvement === requiredUpgrade) ||
      (destTown !== null && destTown.owner === seat && destTown.improvement === requiredUpgrade);

    if (isActiveNow && hasOpenTerminal) {
      const route = findBestFreightRoute(state, seat, template.origin, template.destination);
      if (route !== null) {
        const currentPayout = Math.max(
          0,
          template.basePayout +
            seasonalPayoutAdjustment(template.cargo, state.season) +
            (hasUpgradeBonus ? UPGRADE_SHIPMENT_BONUS : 0),
        );
        const net = currentPayout - route.totalTolls;
        if (net > 0) {
          contractCandidates.push({
            templateIndex: idx,
            origin: template.origin,
            destination: template.destination,
            cargo: template.cargo,
            basePayout: template.basePayout,
            activeThisRound: true,
            status: "ready_to_ship",
            unbuiltEdges: [],
            score: roundScore(net + 20),
          });
          continue;
        }
      }
    }

    if (isFinalRound) continue;

    const seasonalAvg =
      !isLocal && template.cargo === "grain" ? 0.5 : !isLocal && template.cargo === "cattle" ? -0.5 : 0;
    const expectedPayout = Math.max(
      0,
      template.basePayout + seasonalAvg + (hasUpgradeBonus ? UPGRADE_SHIPMENT_BONUS : 0),
    );

    const paths = CONTRACT_PATHS[idx]!;
    let bestScore = 0;
    let bestUnbuilt: EdgeId[] = [];
    let anyCompleted = false;

    for (const path of paths) {
      let owned = 0;
      let rival = 0;
      let unbuilt = 0;
      let unbuiltCost = 0;
      let newCityVal = 0;
      const seenCities = new Set<NodeId>();
      const unbuiltList: EdgeId[] = [];

      for (const repEdgeId of path.edgeIds) {
        const owner1 = state.trackOwners[repEdgeId];
        const sibId = SIBLING_EDGE[repEdgeId];
        const owner2 = sibId !== null ? state.trackOwners[sibId] : null;
        if (owner1 === seat || owner2 === seat) {
          owned++;
        } else if (owner1 !== null || owner2 !== null) {
          rival++;
        } else {
          unbuilt++;
          unbuiltCost += SUMMER_EDGE_COST[repEdgeId]!;
          unbuiltList.push(repEdgeId);
          if (isStandard && !isLocal) {
            const [uNode, vNode] = EDGE_BY_ID[repEdgeId].endpoints;
            for (const node of [uNode, vNode] as const) {
              if (IS_CITY_NODE[node] && !hasAnyOwnedIncident(state, seat, node) && !seenCities.has(node)) {
                seenCities.add(node);
                newCityVal += CITY_VALUE_BY_NODE[node]!;
              }
            }
          }
        }
      }

      if (unbuilt === 0) {
        anyCompleted = true;
        continue;
      }
      if (owned === 0 && !hasAnyTerminal) continue;

      const winterFactor = path.hasWinterEdge ? 0.75 : 1.0;
      const planScore =
        isStandard && !isLocal
          ? computeRegionalPlanScore(
              roundsLeft,
              unbuilt,
              winterFactor,
              expectedPayout,
              rival,
              isActiveNow,
              isWinter,
              path.hasWinterEdge,
              newCityVal,
              hasAnyTerminal,
              unbuiltCost,
            )
          : computeProgressScore(
              owned,
              rival,
              path.edgeIds.length,
              isLocal,
              isActiveNow,
              unbuilt,
              template.basePayout,
              unbuiltCost,
              effectiveRounds,
              hasAnyTerminal,
            );

      if (planScore > bestScore) {
        bestScore = planScore;
        bestUnbuilt = unbuiltList;
      }
    }

    if (!anyCompleted && bestScore > 0) {
      contractCandidates.push({
        templateIndex: idx,
        origin: template.origin,
        destination: template.destination,
        cargo: template.cargo,
        basePayout: template.basePayout,
        activeThisRound: isActiveNow,
        status: "building_towards",
        unbuiltEdges: bestUnbuilt,
        score: roundScore(bestScore),
      });
    }
  }

  contractCandidates.sort((a, b) => b.score - a.score || a.templateIndex - b.templateIndex);
  const targetContracts = contractCandidates.slice(0, MAX_TARGETS);

  // 2. Target corridors (evaluated directly with evaluateState)
  const candidateEdges = new Set<EdgeId>();
  for (const contract of targetContracts) {
    for (const edgeId of contract.unbuiltEdges) {
      const openEdge = canonicalOpenUnownedEdge(state, edgeId);
      if (openEdge !== null) candidateEdges.add(openEdge);
    }
  }
  const frontierNodes = new Set<NodeId>([s.crews[0], s.crews[1]]);
  for (const edge of EDGES) {
    if (state.trackOwners[edge.id] === seat) {
      frontierNodes.add(edge.endpoints[0]);
      frontierNodes.add(edge.endpoints[1]);
    }
  }
  for (const node of frontierNodes) {
    for (const edge of EDGES_BY_NODE[node]) {
      const openEdge = canonicalOpenUnownedEdge(state, edge.id);
      if (openEdge !== null) candidateEdges.add(openEdge);
    }
  }

  const corridorCandidates: TargetCorridorIntent[] = [];
  for (const edgeId of candidateEdges) {
    const edge = EDGE_BY_ID[edgeId];
    const cost = getBuildPrice(edgeId, state.season).totalCost;
    const hyp = simulateBuild(state, seat, edgeId, cost);
    const delta = evaluateState(hyp, seat, resolvedLevel) - baseScore;
    if (delta > 0) {
      corridorCandidates.push({
        edgeId,
        corridorId: edge.corridorId,
        endpoints: edge.endpoints,
        cost,
        score: roundScore(delta),
      });
    }
  }
  corridorCandidates.sort((a, b) => b.score - a.score || (a.edgeId < b.edgeId ? -1 : a.edgeId > b.edgeId ? 1 : 0));
  const targetCorridors = corridorCandidates.slice(0, MAX_TARGETS);

  // 3. Target town developments (evaluated directly with evaluateState)
  const townCandidates: TargetTownIntent[] = [];
  for (const city of CITIES) {
    const town = state.towns[city.id];
    let nextOptions: Improvement[] = [];
    if (town === null) {
      if (hasOpenOwnedIncident(state, seat, city.id)) {
        nextOptions = ["office"];
      }
    } else if (town.owner === seat) {
      if (town.improvement === "office") nextOptions = ["depot"];
      else if (town.improvement === "depot") nextOptions = ["grain_elevator", "freight_yard"];
    }

    let bestForTown: TargetTownIntent | null = null;
    for (const nextImprovement of nextOptions) {
      const cost = IMPROVEMENT_COST[nextImprovement];
      const hyp = simulateDevelop(state, seat, city.id, nextImprovement, cost);
      const delta = evaluateState(hyp, seat, resolvedLevel) - baseScore;
      if (delta > 0 && (bestForTown === null || delta > bestForTown.score)) {
        bestForTown = {
          townId: city.id,
          currentImprovement: town?.improvement ?? null,
          nextImprovement,
          cost,
          score: roundScore(delta),
        };
      }
    }
    if (bestForTown !== null) townCandidates.push(bestForTown);
  }
  townCandidates.sort((a, b) => b.score - a.score || (a.townId < b.townId ? -1 : a.townId > b.townId ? 1 : 0));
  const targetTowns = townCandidates.slice(0, MAX_TARGETS);

  // 4. Bond stance (derived directly from evaluateState)
  let bondStance: BondStance = "hold";
  if (s.bonds > 0 && s.cash >= BOND_AMOUNT) {
    const afterRepay = withSeatUpdate(state, seat, {
      cash: s.cash - BOND_AMOUNT,
      bonds: s.bonds - 1,
    });
    if (evaluateState(afterRepay, seat, resolvedLevel) > baseScore) {
      bondStance = "likely_repay";
    }
  } else if (s.bonds < MAX_BONDS && roundsLeft > 0) {
    const afterIssue = withSeatUpdate(state, seat, {
      cash: s.cash + BOND_AMOUNT,
      bonds: s.bonds + 1,
    });
    if (evaluateState(afterIssue, seat, resolvedLevel) > baseScore) {
      bondStance = "likely_issue";
    } else {
      const topCorridor = targetCorridors[0];
      const topTown = targetTowns[0];
      if (topCorridor && topCorridor.cost > s.cash && topCorridor.cost <= s.cash + BOND_AMOUNT) {
        const combined = simulateBuild(afterIssue, seat, topCorridor.edgeId, topCorridor.cost);
        if (evaluateState(combined, seat, resolvedLevel) > baseScore) {
          bondStance = "likely_issue";
        }
      } else if (topTown && topTown.cost > s.cash && topTown.cost <= s.cash + BOND_AMOUNT) {
        const combined = simulateDevelop(afterIssue, seat, topTown.townId, topTown.nextImprovement, topTown.cost);
        if (evaluateState(combined, seat, resolvedLevel) > baseScore) {
          bondStance = "likely_issue";
        }
      }
    }
  }

  return {
    seat,
    level: resolvedLevel,
    targetContracts,
    targetCorridors,
    targetTowns,
    bondStance,
  };
}
