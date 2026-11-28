import {
  CITIES,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGES,
  EDGES_BY_NODE,
  LOCAL_CONTRACT_COUNT,
  REGIONAL_CONTRACT_DRAW_COUNT,
  TOTAL_ROUNDS,
  type CityId,
  type NodeId,
} from "../map-data.ts";
import { getBuildPrice, isEdgeOpen } from "../engine.ts";
import { BOND_AMOUNT, type GameState } from "../types.ts";
import {
  ALL_PAIRS_DIST,
  CITY_CONTRACT_PROFILE,
  CITY_VALUE_BY_NODE,
  CONTRACT_PATHS,
  CORRIDOR_REGIONAL_WEIGHT,
  IS_CITY_NODE,
  NODE_INDEX,
  SIBLING_EDGE,
  WINTER_PAIRS_DIST,
} from "./precomputed.ts";

export type BotLevel = "easy" | "standard";

const REGIONAL_CONTRACT_COUNT = CONTRACT_TEMPLATES.length - LOCAL_CONTRACT_COUNT;
const REGIONAL_DRAW_PROB = REGIONAL_CONTRACT_DRAW_COUNT / REGIONAL_CONTRACT_COUNT;
const NODE_COUNT = 44;

// Pre-allocated scratch bitmasks/arrays aren't needed; small Uint8Arrays are super fast
// and keep evaluateState completely pure and re-entrant.
interface SeatEdgeSummary {
  anyOwned: Uint8Array;
  openOwned: Uint8Array;
  nonWinterOwned: Uint8Array;
  ownedTrackCount: number;
  corridorPresence: number;
}

function summarizeSeatEdges(state: GameState, seat: number, isWinter: boolean): SeatEdgeSummary {
  const anyOwned = new Uint8Array(NODE_COUNT);
  const openOwned = new Uint8Array(NODE_COUNT);
  const nonWinterOwned = new Uint8Array(NODE_COUNT);
  let ownedTrackCount = 0;
  let corridorPresence = 0;

  for (let i = 0; i < EDGES.length; i++) {
    const edge = EDGES[i]!;
    if (state.trackOwners[edge.id] !== seat) continue;
    ownedTrackCount++;
    const u = NODE_INDEX[edge.endpoints[0]];
    const v = NODE_INDEX[edge.endpoints[1]];
    anyOwned[u] = 1;
    anyOwned[v] = 1;
    if (!edge.winterClosed) {
      nonWinterOwned[u] = 1;
      nonWinterOwned[v] = 1;
      openOwned[u] = 1;
      openOwned[v] = 1;
    } else if (!isWinter) {
      openOwned[u] = 1;
      openOwned[v] = 1;
    }
    const w = CORRIDOR_REGIONAL_WEIGHT[edge.corridorId];
    if (w !== undefined && w > 0) {
      corridorPresence += w * 0.04;
    }
  }

  return { anyOwned, openOwned, nonWinterOwned, ownedTrackCount, corridorPresence };
}

/**
 * Evaluate a state from `seat`'s perspective.
 * Considers:
 * - current cash, city values touched, town levels, bonds, and arrears
 * - future town rent income and level-3 freight synergy
 * - freight reachable on owned/built track and useful connections toward contracts
 * - crew positioning toward frontier builds, town developments, and right-of-way staging
 */
export function evaluateState(state: GameState, seat: number, level: BotLevel): number {
  const s = state.seats[seat]!;
  const roundsLeft = TOTAL_ROUNDS - 1 - state.round;
  const isFinalRound = roundsLeft <= 0;
  const isStandard = level === "standard";
  const isWinter = state.season === "winter";

  // 1. Exact scoring baseline: cash + cityValue + townLevels - 5*bonds - arrears
  let value = s.cash - s.bonds * BOND_AMOUNT - s.arrears;

  // Liquidity cushion mid-game so we don't needlessly starve toll/development money.
  if (!isFinalRound && s.cash < 3) {
    value -= (3 - s.cash) * (isStandard ? 0.35 : 0.15);
  }

  // Debt & interest drag over remaining rounds.
  if (s.bonds > 0) {
    const interestPerRound = Math.ceil(s.bonds / 2);
    value -= interestPerRound * roundsLeft * (isStandard ? 0.92 : 0.6);
    if (s.bonds >= 5) {
      value -= (s.bonds - 4) * (isStandard ? 2.5 : 1.0);
    }
  }
  if (s.arrears > 0) {
    value -= s.arrears * (isStandard ? 0.5 : 0.25);
  }

  // Single pass over edges to summarize seat ownership at every node.
  const summary = summarizeSeatEdges(state, seat, isWinter);

  // 2. City values touched + unclaimed city opportunity + town levels & future rent income
  const rentDiscount = isStandard ? 0.88 : 0.55;
  for (let i = 0; i < CITIES.length; i++) {
    const city = CITIES[i]!;
    const cityId = city.id;
    const nodeIdx = NODE_INDEX[cityId];
    const hasAnyOwned = summary.anyOwned[nodeIdx] === 1;

    if (hasAnyOwned) {
      value += city.value;
    }

    const town = state.towns[cityId];
    if (town !== null && town.owner === seat) {
      const townLevel = town.improvement === "office" ? 1 : town.improvement === "depot" ? 2 : 3;
      value += townLevel;

      if (!isFinalRound) {
        const isHome = cityId === s.homeCityId;
        const rentPerRound = town.improvement === "office" ? 1 : 2;
        if (isHome || summary.nonWinterOwned[nodeIdx] === 1) {
          value += rentPerRound * roundsLeft * rentDiscount;
        } else if (hasAnyOwned) {
          value += rentPerRound * roundsLeft * 0.75 * rentDiscount;
        }

        if (town.improvement === "grain_elevator" || town.improvement === "freight_yard") {
          const prof = CITY_CONTRACT_PROFILE[cityId];
          const localMatches = town.improvement === "grain_elevator" ? prof.localGrain : prof.localOther;
          const regionalMatches =
            town.improvement === "grain_elevator" ? prof.regionalGrain : prof.regionalOther;
          const expectedBonus =
            (localMatches * 0.5 + regionalMatches * REGIONAL_DRAW_PROB * 0.4) * roundsLeft;
          value += expectedBonus * (isStandard ? 0.8 : 0.5);
        }
      }
    } else if (town === null && summary.openOwned[nodeIdx] === 1 && !isFinalRound && roundsLeft >= 2) {
      value += isStandard ? 0.9 + Math.min(roundsLeft, 6) * 0.12 : 0.4;
    }
  }

  // 3. Freight reachable on owned/built track & useful connections toward contracts
  let activeContractMask = 0;
  for (let i = 0; i < state.contracts.length; i++) {
    const c = state.contracts[i]!;
    if (!c.fulfilled) {
      activeContractMask |= 1 << c.templateIndex;
    }
  }

  const effectiveRounds = isStandard ? roundsLeft : Math.min(roundsLeft, 4);

  if (!isFinalRound || activeContractMask !== 0) {
    for (let idx = 0; idx < CONTRACT_TEMPLATES.length; idx++) {
      const template = CONTRACT_TEMPLATES[idx]!;
      const isLocal = idx < LOCAL_CONTRACT_COUNT;
      const isActiveNow = (activeContractMask & (1 << idx)) !== 0;

      const originTown = state.towns[template.origin];
      const destTown = state.towns[template.destination];
      const hasTerminal =
        (originTown !== null && originTown.owner === seat) ||
        (destTown !== null && destTown.owner === seat) ||
        summary.anyOwned[NODE_INDEX[template.origin]] === 1 ||
        summary.anyOwned[NODE_INDEX[template.destination]] === 1;

      const paths = CONTRACT_PATHS[idx]!;
      let bestCompletedNet = -999;
      let bestProgressScore = 0;
      let bestCompletedIsWinter = false;

      for (let p = 0; p < paths.length; p++) {
        const path = paths[p]!;
        let owned = 0;
        let rival = 0;
        let unbuilt = 0;
        let unbuiltCost = 0;

        for (let k = 0; k < path.edgeIds.length; k++) {
          const repEdgeId = path.edgeIds[k]!;
          const owner1 = state.trackOwners[repEdgeId];
          const sibId = SIBLING_EDGE[repEdgeId];
          const owner2 = sibId !== null ? state.trackOwners[sibId] : null;

          if (owner1 === seat || owner2 === seat) {
            owned++;
          } else if (owner1 !== null || owner2 !== null) {
            rival++;
          } else {
            unbuilt++;
            const e = EDGE_BY_ID[repEdgeId];
            unbuiltCost += e.baseCost + (e.bridge ? 2 : 0) + (e.rightOfWay !== null ? 2 : 0);
          }
        }

        if (unbuilt === 0) {
          const net = template.basePayout - rival;
          if (net > bestCompletedNet) {
            bestCompletedNet = net;
            bestCompletedIsWinter = path.hasWinterEdge;
          }
        } else if (!isFinalRound && (owned > 0 || hasTerminal)) {
          const totalEdges = path.edgeIds.length;
          const completionFrac = (owned + rival * 0.55) / totalEdges;
          const freq = isLocal ? 0.55 : REGIONAL_DRAW_PROB;
          const urgency = isActiveNow && unbuilt === 1 ? 1.5 : 1.0;
          const terminalMult = hasTerminal ? 1.0 : 0.45;
          const progress =
            completionFrac *
            (template.basePayout / (unbuiltCost + 4)) *
            freq *
            Math.min(effectiveRounds, 10) *
            urgency *
            terminalMult;
          if (progress > bestProgressScore) {
            bestProgressScore = progress;
          }
        }
      }

      if (bestCompletedNet > 0 && hasTerminal) {
        const winterFactor = bestCompletedIsWinter ? 0.75 : 1.0;
        if (!isFinalRound) {
          if (isLocal) {
            value += bestCompletedNet * Math.min(effectiveRounds, 6) * 0.22 * winterFactor;
          } else {
            value +=
              bestCompletedNet *
              REGIONAL_DRAW_PROB *
              effectiveRounds *
              (isStandard ? 0.62 : 0.35) *
              winterFactor;
          }
        }
        if (isActiveNow && !(isWinter && bestCompletedIsWinter)) {
          value += bestCompletedNet * 0.12;
        }
      } else if (bestProgressScore > 0) {
        value += bestProgressScore * (isStandard ? 2.4 : 1.0);
      }
    }
  }

  // 4. Corridor presence on major regional routes (standard only)
  if (!isFinalRound && isStandard && summary.ownedTrackCount > 1) {
    value += Math.min(summary.corridorPresence * Math.min(roundsLeft, 8) * 0.15, 6);
  }

  // 5. Crew positioning potential (when future turns remain)
  if (!isFinalRound) {
    const distTable = isWinter ? WINTER_PAIRS_DIST : ALL_PAIRS_DIST;
    const c0 = s.crews[0];
    const c1 = s.crews[1];

    value += evaluateCrewPositionFast(state, seat, c0, roundsLeft, distTable, isStandard, summary);
    value += evaluateCrewPositionFast(state, seat, c1, roundsLeft, distTable, isStandard, summary);

    if (c0 !== c1) {
      value += isStandard ? 0.28 : 0.1;
    }
  }

  // 6. Relative rival awareness (standard only): discourage handing tolls to rivals
  if (isStandard && state.seatCount > 1) {
    let rivalCashSum = 0;
    for (let other = 0; other < state.seatCount; other++) {
      if (other !== seat) {
        rivalCashSum += state.seats[other]!.cash;
      }
    }
    value -= (rivalCashSum / (state.seatCount - 1)) * 0.35;
  }

  return value;
}

function evaluateCrewPositionFast(
  state: GameState,
  seat: number,
  nodeId: NodeId,
  roundsLeft: number,
  distTable: readonly (readonly number[])[],
  isStandard: boolean,
  summary: SeatEdgeSummary,
): number {
  let pos = 0;
  const myIdx = NODE_INDEX[nodeId];

  if (IS_CITY_NODE[nodeId]) {
    const cityId = nodeId as CityId;
    const town = state.towns[cityId];
    if (town === null && roundsLeft >= 2 && summary.openOwned[myIdx] === 1) {
      pos += isStandard ? 1.4 : 0.7;
    } else if (town !== null && town.owner === seat && town.improvement === "office" && roundsLeft >= 3) {
      pos += isStandard ? 0.9 : 0.45;
    }
  }

  let bestAdjEdge = 0;
  const incident = EDGES_BY_NODE[nodeId];
  for (let i = 0; i < incident.length; i++) {
    const edge = incident[i]!;
    if (state.trackOwners[edge.id] !== null) continue;
    if (state.season === "winter" && edge.winterClosed) continue;
    const other = edge.endpoints[0] === nodeId ? edge.endpoints[1] : edge.endpoints[0];
    const otherIdx = NODE_INDEX[other];
    const price = getBuildPrice(edge.id, state.season).totalCost;

    let edgeAppeal = 0;
    if (IS_CITY_NODE[other] && summary.anyOwned[otherIdx] === 0) {
      edgeAppeal += CITY_VALUE_BY_NODE[other] * 0.42;
      if (state.towns[other as CityId] === null && roundsLeft >= 3) {
        edgeAppeal += 0.55;
      }
    }
    const corrW = CORRIDOR_REGIONAL_WEIGHT[edge.corridorId] ?? 0;
    edgeAppeal += corrW * 0.14;
    edgeAppeal -= price * 0.08;

    if (edge.rightOfWay !== null && edgeAppeal > 0.2) {
      edgeAppeal += 0.35;
    }

    if (edgeAppeal > bestAdjEdge) {
      bestAdjEdge = edgeAppeal;
    }
  }
  pos += Math.max(0, Math.min(bestAdjEdge, 2.2)) * (isStandard ? 0.65 : 0.35);

  if (pos < 0.35 && isStandard) {
    const row = distTable[myIdx]!;
    let bestPull = 0;
    for (let i = 0; i < CITIES.length; i++) {
      const city = CITIES[i]!;
      const cIdx = NODE_INDEX[city.id];
      const town = state.towns[city.id];
      const untouched = summary.anyOwned[cIdx] === 0;
      const developable =
        (town === null && summary.openOwned[cIdx] === 1) ||
        (town !== null && town.owner === seat && town.improvement === "office" && roundsLeft >= 4);
      if (!untouched && !developable) continue;

      const d = row[cIdx]!;
      if (d >= 99) continue;
      const targetVal = developable ? 1.5 : city.value * 0.45;
      const pull = targetVal / (d + 1.5);
      if (pull > bestPull) bestPull = pull;
    }
    pos += bestPull * 0.35;
  }

  return pos;
}

/** Fast move-destination scorer used during candidate move pruning. */
export function scoreMoveDestination(
  state: GameState,
  seat: number,
  nodeId: NodeId,
  roundsLeft: number,
  distTable: readonly (readonly number[])[],
  isStandard: boolean,
): number {
  let pos = 0;
  if (IS_CITY_NODE[nodeId]) {
    const cityId = nodeId as CityId;
    const town = state.towns[cityId];
    if (town === null && roundsLeft >= 2) {
      for (const edge of EDGES_BY_NODE[cityId]) {
        if (state.trackOwners[edge.id] === seat && isEdgeOpen(edge.id, state.season)) {
          pos += isStandard ? 1.4 : 0.7;
          break;
        }
      }
    } else if (town !== null && town.owner === seat && town.improvement === "office" && roundsLeft >= 3) {
      pos += isStandard ? 0.9 : 0.45;
    }
  }

  let bestAdjEdge = 0;
  for (const edge of EDGES_BY_NODE[nodeId]) {
    if (state.trackOwners[edge.id] !== null) continue;
    if (state.season === "winter" && edge.winterClosed) continue;
    const other = edge.endpoints[0] === nodeId ? edge.endpoints[1] : edge.endpoints[0];
    const price = getBuildPrice(edge.id, state.season).totalCost;
    let edgeAppeal = (CORRIDOR_REGIONAL_WEIGHT[edge.corridorId] ?? 0) * 0.14 - price * 0.08;
    if (IS_CITY_NODE[other]) {
      let touched = false;
      for (const e2 of EDGES_BY_NODE[other]) {
        if (state.trackOwners[e2.id] === seat) {
          touched = true;
          break;
        }
      }
      if (!touched) {
        edgeAppeal += CITY_VALUE_BY_NODE[other] * 0.42;
        if (state.towns[other as CityId] === null && roundsLeft >= 3) {
          edgeAppeal += 0.55;
        }
      }
    }
    if (edge.rightOfWay !== null && edgeAppeal > 0.2) edgeAppeal += 0.35;
    if (edgeAppeal > bestAdjEdge) bestAdjEdge = edgeAppeal;
  }
  pos += Math.max(0, Math.min(bestAdjEdge, 2.2)) * (isStandard ? 0.65 : 0.35);

  if (pos < 0.35 && isStandard) {
    const row = distTable[NODE_INDEX[nodeId]]!;
    let bestPull = 0;
    for (let i = 0; i < CITIES.length; i++) {
      const city = CITIES[i]!;
      const town = state.towns[city.id];
      if (town !== null && town.owner !== seat) continue;
      const d = row[NODE_INDEX[city.id]]!;
      if (d >= 99) continue;
      const pull = (city.value * 0.45) / (d + 1.5);
      if (pull > bestPull) bestPull = pull;
    }
    pos += bestPull * 0.35;
  }
  return pos;
}
