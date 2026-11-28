import {
  CITIES,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGES,
  EDGES_BY_NODE,
  LOCAL_CONTRACT_COUNT,
  NODE_IDS,
  REGIONAL_CONTRACT_DRAW_COUNT,
  TOTAL_ROUNDS,
  type CityId,
  type NodeId,
} from "../map-data.ts";
import {
  IMPROVEMENT_RENT,
  UPGRADE_SHIPMENT_BONUS,
  getBondInterest,
  getBuildPrice,
  isEdgeOpen,
} from "../engine.ts";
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

export function normalizeBotLevel(level: BotLevel | string): BotLevel {
  return level === "easy" ? "easy" : "standard";
}

export const REGIONAL_CONTRACT_COUNT = CONTRACT_TEMPLATES.length - LOCAL_CONTRACT_COUNT;
export const REGIONAL_DRAW_PROB = REGIONAL_CONTRACT_DRAW_COUNT / REGIONAL_CONTRACT_COUNT;
const NODE_COUNT = NODE_IDS.length;

// Precomputed summer build cost per edge (zero allocations in hot path)
export const SUMMER_EDGE_COST: Readonly<Record<string, number>> = Object.fromEntries(
  EDGES.map((e) => [e.id, getBuildPrice(e.id, "summer").totalCost]),
);

/** Pure regional contract plan value formula shared by evaluateState and botIntent. */
export function computeRegionalPlanScore(
  roundsLeft: number,
  unbuilt: number,
  winterFactor: number,
  expectedPayout: number,
  rival: number,
  isActiveNow: boolean,
  isWinter: boolean,
  hasWinterEdge: boolean,
  newCityVal: number,
  hasTerminal: boolean,
  unbuiltCost: number,
): number {
  const roundsAfterBuild = Math.max(0, Math.min(roundsLeft - unbuilt, 9));
  const expectedDraws = roundsAfterBuild * REGIONAL_DRAW_PROB * winterFactor;
  const netPerShip = Math.max(0, expectedPayout - rival - 2.0);
  const immediateBonus =
    isActiveNow && !(isWinter && hasWinterEdge) && unbuilt === 1
      ? Math.max(0, expectedPayout - rival) * 0.45
      : 0;
  const grossReturn = expectedDraws * netPerShip * 0.45 + newCityVal * 0.55 + immediateBonus;
  const terminalMult = hasTerminal ? 1.0 : 0.65;
  const netSurplus = grossReturn * terminalMult - unbuiltCost;
  if (netSurplus <= 0) return 0;
  const discount = 1 / (1 + 0.4 * unbuilt);
  return netSurplus * discount;
}

/** Pure contract progress formula shared by evaluateState and botIntent. */
export function computeProgressScore(
  owned: number,
  rival: number,
  totalEdges: number,
  isLocal: boolean,
  isActiveNow: boolean,
  unbuilt: number,
  basePayout: number,
  unbuiltCost: number,
  effectiveRounds: number,
  hasTerminal: boolean,
): number {
  const completionFrac = (owned + rival * 0.55) / totalEdges;
  const freq = isLocal ? 0.2 : REGIONAL_DRAW_PROB;
  const urgency = isActiveNow && unbuilt === 1 ? 1.5 : 1.0;
  const terminalMult = hasTerminal ? 1.0 : 0.45;
  return (
    completionFrac *
    (basePayout / (unbuiltCost + 4)) *
    freq *
    Math.min(effectiveRounds, 6) *
    urgency *
    terminalMult
  );
}

// Bitmask helpers for up to 62 nodes using two 31-bit ints (lo: 0..30, hi: 31..61)
interface SeatEdgeSummary {
  anyLo: number;
  anyHi: number;
  openLo: number;
  openHi: number;
  nonWinterLo: number;
  nonWinterHi: number;
  ownedTrackCount: number;
  corridorPresence: number;
}

function hasBit(lo: number, hi: number, idx: number): boolean {
  return idx < 31 ? (lo & (1 << idx)) !== 0 : (hi & (1 << (idx - 31))) !== 0;
}

function summarizeSeatEdges(state: GameState, seat: number, isWinter: boolean): SeatEdgeSummary {
  let anyLo = 0;
  let anyHi = 0;
  let openLo = 0;
  let openHi = 0;
  let nonWinterLo = 0;
  let nonWinterHi = 0;
  let ownedTrackCount = 0;
  let corridorPresence = 0;

  for (let i = 0; i < EDGES.length; i++) {
    const edge = EDGES[i]!;
    if (state.trackOwners[edge.id] !== seat) continue;
    ownedTrackCount++;
    const u = NODE_INDEX[edge.endpoints[0]];
    const v = NODE_INDEX[edge.endpoints[1]];
    if (u < 31) anyLo |= 1 << u;
    else anyHi |= 1 << (u - 31);
    if (v < 31) anyLo |= 1 << v;
    else anyHi |= 1 << (v - 31);

    if (!edge.winterClosed) {
      if (u < 31) {
        nonWinterLo |= 1 << u;
        openLo |= 1 << u;
      } else {
        nonWinterHi |= 1 << (u - 31);
        openHi |= 1 << (u - 31);
      }
      if (v < 31) {
        nonWinterLo |= 1 << v;
        openLo |= 1 << v;
      } else {
        nonWinterHi |= 1 << (v - 31);
        openHi |= 1 << (v - 31);
      }
    } else if (!isWinter) {
      if (u < 31) openLo |= 1 << u;
      else openHi |= 1 << (u - 31);
      if (v < 31) openLo |= 1 << v;
      else openHi |= 1 << (v - 31);
    }
    const w = CORRIDOR_REGIONAL_WEIGHT[edge.corridorId];
    if (w !== undefined && w > 0) {
      corridorPresence += w * 0.04;
    }
  }

  return { anyLo, anyHi, openLo, openHi, nonWinterLo, nonWinterHi, ownedTrackCount, corridorPresence };
}

/**
 * Evaluate a state from `seat`'s perspective.
 * Standard level plans multi-turn builds toward profitable regional contracts
 * (using remaining-cost NPV so intermediate pass/junction edges have a positive
 * gradient), models realistic temporary bond financing, and pulls crews toward
 * planned route frontiers as well as unclaimed cities.
 */
export function evaluateState(state: GameState, seat: number, level: BotLevel): number {
  const s = state.seats[seat]!;
  const roundsLeft = TOTAL_ROUNDS - 1 - state.round;
  const isFinalRound = roundsLeft <= 0;
  const isStandard = level === "standard";
  const isWinter = state.season === "winter";

  // 1. Exact scoring baseline: cash + cityValue + townLevels - bondPenalty - arrears
  let value = s.cash - s.bonds * BOND_AMOUNT - s.arrears;

  // Liquidity cushion mid-game so we don't needlessly starve toll/development money.
  if (!isFinalRound && s.cash < 2) {
    value -= (2 - s.cash) * (isStandard ? 0.25 : 0.15);
  }

  // Single pass over edges to summarize seat ownership at every node.
  const summary = summarizeSeatEdges(state, seat, isWinter);

  // 2. City values touched + unclaimed city opportunity + town levels & future rent income
  const rentDiscount = isStandard ? 0.88 : 0.55;
  let estNextRent = 0;
  for (let i = 0; i < CITIES.length; i++) {
    const city = CITIES[i]!;
    const cityId = city.id;
    const nodeIdx = NODE_INDEX[cityId];
    const hasAnyOwned = hasBit(summary.anyLo, summary.anyHi, nodeIdx);

    if (hasAnyOwned) {
      value += city.value;
    }

    const town = state.towns[cityId];
    if (town !== null && town.owner === seat) {
      const townLevel = town.improvement === "office" ? 1 : town.improvement === "depot" ? 2 : 3;
      value += townLevel;

      if (!isFinalRound) {
        const isHome = cityId === s.homeCityId;
        const rentPerRound = IMPROVEMENT_RENT[town.improvement];
        if (rentPerRound > 0) {
          if (isHome || hasBit(summary.nonWinterLo, summary.nonWinterHi, nodeIdx)) {
            value += rentPerRound * roundsLeft * rentDiscount;
            estNextRent += rentPerRound;
          } else if (hasAnyOwned) {
            value += rentPerRound * roundsLeft * 0.75 * rentDiscount;
            if (!isWinter) estNextRent += rentPerRound;
          }
        }

        if (town.improvement === "office" && roundsLeft >= 4) {
          value += isStandard ? 0.5 : 0.2;
        }

        if (town.improvement === "grain_elevator" || town.improvement === "freight_yard") {
          const prof = CITY_CONTRACT_PROFILE[cityId];
          const localMatches = town.improvement === "grain_elevator" ? prof.localGrain : prof.localOther;
          const regionalMatches =
            town.improvement === "grain_elevator" ? prof.regionalGrain : prof.regionalOther;
          const expectedBonus =
            (localMatches * 0.18 + regionalMatches * REGIONAL_DRAW_PROB * 0.55) *
            UPGRADE_SHIPMENT_BONUS *
            roundsLeft;
          value += expectedBonus * (isStandard ? 0.85 : 0.45);
        }
      }
    } else if (
      town === null &&
      hasBit(summary.openLo, summary.openHi, nodeIdx) &&
      !isFinalRound &&
      roundsLeft >= 4
    ) {
      value += isStandard ? 0.25 : 0.1;
    }
  }

  // Debt & interest drag: model realistic temporary financing (~4–6 rounds) so bots
  // borrow aggressively to finance high-ROI builds, repay when surplus cash arrives,
  // and avoid unrecoverable interest spirals.
  if (s.bonds > 0) {
    const interestPerRound = getBondInterest(s.bonds);
    if (isStandard) {
      const expectedHold = Math.min(roundsLeft, s.bonds >= 3 ? 6 : 4);
      value -= interestPerRound * expectedHold * 0.88;
      if (!isFinalRound && s.cash + estNextRent < interestPerRound) {
        value -= (interestPerRound - (s.cash + estNextRent)) * 0.7;
      }
      if (s.bonds >= 3) {
        value -= (s.bonds - 2) * 1.8;
      }
    } else {
      const expectedHold = Math.min(roundsLeft, 6);
      value -= interestPerRound * expectedHold * 0.65;
      if (s.bonds >= 5) {
        value -= (s.bonds - 4) * 1.0;
      }
    }
  }
  if (s.arrears > 0) {
    value -= s.arrears * (isStandard ? 0.85 : 0.25);
  }

  // 3. Freight reachable on owned/built track & multi-turn planning toward regional contracts
  let activeContractMask = 0;
  for (let i = 0; i < state.contracts.length; i++) {
    const c = state.contracts[i]!;
    if (!c.fulfilled) {
      activeContractMask |= 1 << c.templateIndex;
    }
  }

  const effectiveRounds = isStandard ? roundsLeft : Math.min(roundsLeft, 4);

  // Track top 3 regional plans inline without heap allocations
  let top1Surplus = 0;
  let top1Lo = 0;
  let top1Hi = 0;
  let top2Surplus = 0;
  let top2Lo = 0;
  let top2Hi = 0;
  let top3Surplus = 0;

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
        hasBit(summary.anyLo, summary.anyHi, NODE_INDEX[template.origin]) ||
        hasBit(summary.anyLo, summary.anyHi, NODE_INDEX[template.destination]);

      const requiredUpgrade = template.cargo === "grain" ? "grain_elevator" : "freight_yard";
      const hasUpgradeBonus =
        (originTown !== null && originTown.owner === seat && originTown.improvement === requiredUpgrade) ||
        (destTown !== null && destTown.owner === seat && destTown.improvement === requiredUpgrade);
      const seasonalAvg =
        !isLocal && template.cargo === "grain" ? 0.5 : !isLocal && template.cargo === "cattle" ? -0.5 : 0;
      const expectedPayout = Math.max(
        0,
        template.basePayout + seasonalAvg + (hasUpgradeBonus ? UPGRADE_SHIPMENT_BONUS : 0),
      );

      const paths = CONTRACT_PATHS[idx]!;
      let bestCompletedNet = -999;
      let bestCompletedIsWinter = false;
      let bestProgressScore = 0;
      let bestPlanSurplus = 0;
      let bestFLo = 0;
      let bestFHi = 0;

      for (let p = 0; p < paths.length; p++) {
        const path = paths[p]!;
        let owned = 0;
        let rival = 0;
        let unbuilt = 0;
        let unbuiltCost = 0;
        let newCityVal = 0;
        let seenLo = 0;
        let seenHi = 0;
        let fLo = 0;
        let fHi = 0;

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
            unbuiltCost += SUMMER_EDGE_COST[repEdgeId]!;
            if (isStandard && !isLocal) {
              const e = EDGE_BY_ID[repEdgeId];
              const uNode = e.endpoints[0];
              const vNode = e.endpoints[1];
              const uIdx = NODE_INDEX[uNode];
              const vIdx = NODE_INDEX[vNode];
              if (uIdx < 31) fLo |= 1 << uIdx;
              else fHi |= 1 << (uIdx - 31);
              if (vIdx < 31) fLo |= 1 << vIdx;
              else fHi |= 1 << (vIdx - 31);

              if (IS_CITY_NODE[uNode] && !hasBit(summary.anyLo, summary.anyHi, uIdx) && !hasBit(seenLo, seenHi, uIdx)) {
                if (uIdx < 31) seenLo |= 1 << uIdx;
                else seenHi |= 1 << (uIdx - 31);
                newCityVal += CITY_VALUE_BY_NODE[uNode]!;
              }
              if (IS_CITY_NODE[vNode] && !hasBit(summary.anyLo, summary.anyHi, vIdx) && !hasBit(seenLo, seenHi, vIdx)) {
                if (vIdx < 31) seenLo |= 1 << vIdx;
                else seenHi |= 1 << (vIdx - 31);
                newCityVal += CITY_VALUE_BY_NODE[vNode]!;
              }
            }
          }
        }

        const winterFactor = path.hasWinterEdge ? 0.75 : 1.0;

        if (unbuilt === 0) {
          const net = expectedPayout - rival;
          if (net > bestCompletedNet) {
            bestCompletedNet = net;
            bestCompletedIsWinter = path.hasWinterEdge;
          }
        } else if (!isFinalRound && (owned > 0 || hasTerminal)) {
          if (isStandard && !isLocal) {
            const planVal = computeRegionalPlanScore(
              roundsLeft,
              unbuilt,
              winterFactor,
              expectedPayout,
              rival,
              isActiveNow,
              isWinter,
              path.hasWinterEdge,
              newCityVal,
              hasTerminal,
              unbuiltCost,
            );
            if (planVal > bestPlanSurplus) {
              bestPlanSurplus = planVal;
              bestFLo = fLo;
              bestFHi = fHi;
            }
          } else {
            const progress = computeProgressScore(
              owned,
              rival,
              path.edgeIds.length,
              isLocal,
              isActiveNow,
              unbuilt,
              template.basePayout,
              unbuiltCost,
              effectiveRounds,
              hasTerminal,
            );
            if (progress > bestProgressScore) {
              bestProgressScore = progress;
            }
          }
        }
      }

      if (bestCompletedNet > 0 && hasTerminal) {
        const winterFactor = bestCompletedIsWinter ? 0.75 : 1.0;
        if (!isFinalRound) {
          if (isLocal) {
            value += bestCompletedNet * Math.min(effectiveRounds, 8) * 0.08 * winterFactor;
          } else {
            const netOverOpp = Math.max(0, bestCompletedNet - 1.5);
            value +=
              netOverOpp *
              REGIONAL_DRAW_PROB *
              Math.min(effectiveRounds, 10) *
              (isStandard ? 0.46 : 0.24) *
              winterFactor;
          }
        }
      } else if (isStandard && bestPlanSurplus > 0) {
        if (bestPlanSurplus > top1Surplus) {
          top3Surplus = top2Surplus;
          top2Surplus = top1Surplus;
          top2Lo = top1Lo;
          top2Hi = top1Hi;
          top1Surplus = bestPlanSurplus;
          top1Lo = bestFLo;
          top1Hi = bestFHi;
        } else if (bestPlanSurplus > top2Surplus) {
          top3Surplus = top2Surplus;
          top2Surplus = bestPlanSurplus;
          top2Lo = bestFLo;
          top2Hi = bestFHi;
        } else if (bestPlanSurplus > top3Surplus) {
          top3Surplus = bestPlanSurplus;
        }
      } else if (bestProgressScore > 0) {
        value += bestProgressScore * (isStandard ? 1.4 : 0.7);
      }
    }
  }

  const frontierLo = top1Lo | top2Lo;
  const frontierHi = top1Hi | top2Hi;
  if (isStandard) {
    value += top1Surplus * 0.9 + top2Surplus * 0.45 + top3Surplus * 0.2;
  }

  // 4. Corridor presence on major regional routes (standard only)
  if (!isFinalRound && isStandard && summary.ownedTrackCount > 1) {
    value += Math.min(summary.corridorPresence * Math.min(roundsLeft, 8) * 0.14, 5.5);
  }

  // 5. Crew positioning potential (when future turns remain)
  if (!isFinalRound) {
    const distTable = isWinter ? WINTER_PAIRS_DIST : ALL_PAIRS_DIST;
    const c0 = s.crews[0];
    const c1 = s.crews[1];

    value += evaluateCrewPositionFast(
      state,
      seat,
      c0,
      roundsLeft,
      distTable,
      isStandard,
      summary,
      frontierLo,
      frontierHi,
    );
    value += evaluateCrewPositionFast(
      state,
      seat,
      c1,
      roundsLeft,
      distTable,
      isStandard,
      summary,
      frontierLo,
      frontierHi,
    );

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
  frontierLo: number,
  frontierHi: number,
): number {
  let pos = 0;
  const myIdx = NODE_INDEX[nodeId];

  if (IS_CITY_NODE[nodeId]) {
    const cityId = nodeId as CityId;
    const town = state.towns[cityId];
    if (town === null && roundsLeft >= 4 && hasBit(summary.openLo, summary.openHi, myIdx)) {
      pos += isStandard ? 0.65 : 0.4;
    } else if (town !== null && town.owner === seat && town.improvement === "office" && roundsLeft >= 4) {
      pos += isStandard ? 0.95 : 0.5;
    } else if (town !== null && town.owner === seat && town.improvement === "depot" && roundsLeft >= 3) {
      pos += isStandard ? 0.85 : 0.45;
    }
  }

  // Pull crews toward active planned regional route frontiers (including passes & junctions!)
  if (isStandard && (frontierLo !== 0 || frontierHi !== 0)) {
    if (hasBit(frontierLo, frontierHi, myIdx)) {
      pos += 1.45;
    } else {
      const row = distTable[myIdx]!;
      let minDist = 99;
      for (let n = 0; n < NODE_COUNT; n++) {
        if (hasBit(frontierLo, frontierHi, n)) {
          const d = row[n]!;
          if (d < minDist) minDist = d;
        }
      }
      if (minDist < 99) {
        pos += 1.45 / (minDist + 1);
      }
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
    if (IS_CITY_NODE[other] && !hasBit(summary.anyLo, summary.anyHi, otherIdx)) {
      edgeAppeal += CITY_VALUE_BY_NODE[other] * 0.48;
      if (state.towns[other as CityId] === null && roundsLeft >= 4) {
        edgeAppeal += 0.4;
      }
    }
    const corrW = CORRIDOR_REGIONAL_WEIGHT[edge.corridorId] ?? 0;
    edgeAppeal += corrW * 0.14;
    edgeAppeal -= price * 0.1;

    if (edge.rightOfWay !== null && edgeAppeal > 0.2) {
      edgeAppeal += 0.35;
    }

    if (edgeAppeal > bestAdjEdge) {
      bestAdjEdge = edgeAppeal;
    }
  }
  pos += Math.max(0, Math.min(bestAdjEdge, 2.5)) * (isStandard ? 0.6 : 0.35);

  if (pos < 0.7 && isStandard) {
    const row = distTable[myIdx]!;
    let bestPull = 0;
    for (let i = 0; i < CITIES.length; i++) {
      const city = CITIES[i]!;
      const cIdx = NODE_INDEX[city.id];
      const untouched = !hasBit(summary.anyLo, summary.anyHi, cIdx);
      if (!untouched) continue;

      const d = row[cIdx]!;
      if (d >= 99) continue;
      const pull = (city.value * 0.5) / (d + 1.5);
      if (pull > bestPull) bestPull = pull;
    }
    pos += bestPull * 0.45;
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
    if (town === null && roundsLeft >= 3) {
      for (const edge of EDGES_BY_NODE[cityId]) {
        if (state.trackOwners[edge.id] === seat && isEdgeOpen(edge.id, state.season)) {
          pos += isStandard ? 1.1 : 0.6;
          break;
        }
      }
    } else if (town !== null && town.owner === seat && town.improvement === "office" && roundsLeft >= 4) {
      pos += isStandard ? 0.75 : 0.4;
    }
  }

  let bestAdjEdge = 0;
  for (const edge of EDGES_BY_NODE[nodeId]) {
    if (state.trackOwners[edge.id] !== null) continue;
    if (state.season === "winter" && edge.winterClosed) continue;
    const other = edge.endpoints[0] === nodeId ? edge.endpoints[1] : edge.endpoints[0];
    const price = getBuildPrice(edge.id, state.season).totalCost;
    let edgeAppeal = (CORRIDOR_REGIONAL_WEIGHT[edge.corridorId] ?? 0) * 0.16 - price * 0.08;
    if (IS_CITY_NODE[other]) {
      let touched = false;
      for (const e2 of EDGES_BY_NODE[other]) {
        if (state.trackOwners[e2.id] === seat) {
          touched = true;
          break;
        }
      }
      if (!touched) {
        edgeAppeal += CITY_VALUE_BY_NODE[other] * 0.48;
        if (state.towns[other as CityId] === null && roundsLeft >= 4) {
          edgeAppeal += 0.4;
        }
      }
    }
    if (edge.rightOfWay !== null && edgeAppeal > 0.2) edgeAppeal += 0.35;
    if (edgeAppeal > bestAdjEdge) bestAdjEdge = edgeAppeal;
  }
  pos += Math.max(0, Math.min(bestAdjEdge, 2.5)) * (isStandard ? 0.65 : 0.35);

  if (pos < 0.5 && isStandard) {
    const row = distTable[NODE_INDEX[nodeId]]!;
    let bestPull = 0;
    for (let i = 0; i < CITIES.length; i++) {
      const city = CITIES[i]!;
      const town = state.towns[city.id];
      if (town !== null && town.owner !== seat) continue;
      const d = row[NODE_INDEX[city.id]]!;
      if (d >= 99) continue;
      const pull = (city.value * 0.5) / (d + 1.5);
      if (pull > bestPull) bestPull = pull;
    }
    pos += bestPull * 0.4;
  }
  return pos;
}
