import {
  CITIES,
  CITY_IDS,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGE_IDS,
  EDGES_BY_NODE,
  LOCAL_CONTRACT_COUNT,
  REGIONAL_CONTRACT_DRAW_COUNT,
  ROUND_CALENDAR,
  START_PAIRS,
  TOTAL_ROUNDS,
  WINTER_CLOSED_EDGE_IDS,
  type CityId,
  type EdgeId,
  type NodeId,
  type Season,
} from "./map-data.ts";
import { validateAction } from "./contracts.ts";
import { XorShift32 } from "./rng.ts";
import { findBestFreightRoute } from "./routing.ts";
import {
  ACTION_BUDGET,
  BOND_AMOUNT,
  MAX_BONDS,
  MAX_SEATS,
  MIN_SEATS,
  RULES_VERSION,
  RuleError,
  STARTING_CASH,
  type Action,
  type CrewId,
  type GameConfig,
  type GameEvent,
  type GameState,
  type Improvement,
  type PreviewResult,
  type RoundContractState,
  type ScoreResult,
  type ScoreStanding,
  type SeatState,
  type TownState,
  type TurnResult,
} from "./types.ts";

export interface BuildPrice {
  constructionCost: number;
  rightOfWayFee: number;
  totalCost: number;
}

export const IMPROVEMENT_COST: Readonly<Record<Improvement, number>> = {
  office: 1,
  depot: 3,
  grain_elevator: 3,
  freight_yard: 3,
};

export const IMPROVEMENT_LEVEL: Readonly<Record<Improvement, number>> = {
  office: 1,
  depot: 2,
  grain_elevator: 3,
  freight_yard: 3,
};

export const IMPROVEMENT_RENT: Readonly<Record<Improvement, number>> = {
  office: 0,
  depot: 1,
  grain_elevator: 1,
  freight_yard: 1,
};

export const UPGRADE_SHIPMENT_BONUS = 2;

export function getBondInterest(bonds: number): number {
  return bonds;
}

function assertSeed(seed: unknown): number {
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RuleError("BAD_ACTION", "Seed must be an unsigned 32-bit integer");
  }
  return seed;
}

export function activeSeat(state: GameState): number | null {
  if (state.finished) return null;
  // Strict alternation: seat 0 leads every round, so no seat ever takes two turns in a row.
  return state.slot;
}

export function isOver(state: GameState): boolean {
  return state.finished;
}

export function isEdgeOpen(edgeId: EdgeId, season: Season): boolean {
  return !(season === "winter" && EDGE_BY_ID[edgeId].winterClosed);
}

export function getBuildPrice(edgeId: EdgeId, season: Season): BuildPrice {
  const edge = EDGE_BY_ID[edgeId];
  const bridgeCost = edge.bridge ? (season === "spring" ? 3 : 1) : 0;
  const constructionCost = edge.baseCost + bridgeCost;
  const rightOfWayFee = edge.rightOfWay !== null ? 2 : 0;
  return {
    constructionCost,
    rightOfWayFee,
    totalCost: constructionCost + rightOfWayFee,
  };
}

function otherEndpoint(edgeId: EdgeId, nodeId: NodeId): NodeId | null {
  const [a, b] = EDGE_BY_ID[edgeId].endpoints;
  if (a === nodeId) return b;
  if (b === nodeId) return a;
  return null;
}

function hasOpenOwnedIncidentEdge(state: GameState, seat: number, nodeId: NodeId): boolean {
  for (const edge of EDGES_BY_NODE[nodeId]) {
    if (state.trackOwners[edge.id] === seat && isEdgeOpen(edge.id, state.season)) {
      return true;
    }
  }
  return false;
}

function hasAnyOwnedIncidentEdge(state: GameState, seat: number, nodeId: NodeId): boolean {
  for (const edge of EDGES_BY_NODE[nodeId]) {
    if (state.trackOwners[edge.id] === seat) {
      return true;
    }
  }
  return false;
}

function computeTurnOpenRent(state: GameState, seat: number): number {
  const seatState = state.seats[seat]!;
  let total = 0;
  for (const cityId of CITY_IDS) {
    const town = state.towns[cityId];
    if (town === null || town.owner !== seat) continue;
    const isHome = cityId === seatState.homeCityId;
    if (isHome || hasOpenOwnedIncidentEdge(state, seat, cityId)) {
      total += IMPROVEMENT_RENT[town.improvement];
    }
  }
  return total;
}

function drawOpeningContracts(rng: XorShift32): RoundContractState[] {
  const regionalIndices: number[] = [];
  for (let i = LOCAL_CONTRACT_COUNT; i < CONTRACT_TEMPLATES.length; i++) {
    regionalIndices.push(i);
  }
  rng.shuffle(regionalIndices);

  const contracts: RoundContractState[] = [];
  for (let i = 0; i < LOCAL_CONTRACT_COUNT; i++) {
    contracts.push({
      id: `0~${i}`,
      templateIndex: i,
      fulfilled: false,
    });
  }
  for (let i = 0; i < REGIONAL_CONTRACT_DRAW_COUNT; i++) {
    const templateIndex = regionalIndices[i]!;
    contracts.push({
      id: `0~${templateIndex}`,
      templateIndex,
      fulfilled: false,
    });
  }
  return contracts;
}

function advanceContracts(
  existing: readonly RoundContractState[],
  nextTurn: number,
  openingSeason: Season | null,
  rng: XorShift32,
): RoundContractState[] {
  const existingLocals: RoundContractState[] = [];
  const existingRegionals: RoundContractState[] = [];
  for (const contract of existing) {
    if (contract.templateIndex < LOCAL_CONTRACT_COUNT) {
      existingLocals.push(contract);
    } else {
      existingRegionals.push(contract);
    }
  }

  let shippedRegionalCount = 0;
  const keptRegionals: RoundContractState[] = [];
  const excludedTemplates = new Set<number>();

  for (const contract of existingRegionals) {
    if (contract.fulfilled) {
      shippedRegionalCount += 1;
      excludedTemplates.add(contract.templateIndex);
    } else {
      keptRegionals.push(contract);
    }
  }

  // If no regional contract was shipped on this turn, expire the oldest one so the market never stalls.
  if (shippedRegionalCount === 0 && keptRegionals.length > 0) {
    const expired = keptRegionals.shift()!;
    excludedTemplates.add(expired.templateIndex);
  }

  for (const contract of keptRegionals) {
    excludedTemplates.add(contract.templateIndex);
  }

  const pool: number[] = [];
  for (let i = LOCAL_CONTRACT_COUNT; i < CONTRACT_TEMPLATES.length; i++) {
    if (!excludedTemplates.has(i)) {
      pool.push(i);
    }
  }
  rng.shuffle(pool);

  const needed = REGIONAL_CONTRACT_DRAW_COUNT - keptRegionals.length;
  for (let i = 0; i < needed && i < pool.length; i++) {
    const templateIndex = pool[i]!;
    keptRegionals.push({
      id: `${nextTurn}~${templateIndex}`,
      templateIndex,
      fulfilled: false,
    });
  }

  let nextLocals: RoundContractState[];
  if (openingSeason === null) {
    nextLocals = existingLocals;
  } else if (openingSeason === "spring") {
    nextLocals = [];
    for (let i = 0; i < LOCAL_CONTRACT_COUNT; i++) {
      nextLocals.push({
        id: `${nextTurn}~${i}`,
        templateIndex: i,
        fulfilled: false,
      });
    }
  } else {
    nextLocals = [];
  }

  return [...nextLocals, ...keptRegionals];
}

function cloneState(state: GameState): GameState {
  const trackOwners = {} as Record<EdgeId, number | null>;
  for (const edgeId of EDGE_IDS) {
    trackOwners[edgeId] = state.trackOwners[edgeId];
  }
  const towns = {} as Record<CityId, TownState | null>;
  for (const cityId of CITY_IDS) {
    const t = state.towns[cityId];
    towns[cityId] = t === null ? null : { owner: t.owner, improvement: t.improvement };
  }
  return {
    rulesVersion: state.rulesVersion,
    seatCount: state.seatCount,
    round: state.round,
    slot: state.slot,
    turn: state.turn,
    year: state.year,
    season: state.season,
    finished: state.finished,
    seats: state.seats.map((s) => ({
      seat: s.seat,
      homeCityId: s.homeCityId,
      cash: s.cash,
      bonds: s.bonds,
      arrears: s.arrears,
      crews: [s.crews[0], s.crews[1]],
    })),
    trackOwners,
    towns,
    contracts: state.contracts.map((c) => ({
      id: c.id,
      templateIndex: c.templateIndex,
      fulfilled: c.fulfilled,
    })),
    closedEdgeIds: [...state.closedEdgeIds],
    historyCardIds: [...state.historyCardIds],
  };
}

export function createGame(config: GameConfig, seed: number): GameState {
  if (
    typeof config !== "object" ||
    config === null ||
    typeof config.seatCount !== "number" ||
    !Number.isInteger(config.seatCount) ||
    config.seatCount < MIN_SEATS ||
    config.seatCount > MAX_SEATS
  ) {
    throw new RuleError("BAD_ACTION", `seatCount must be an integer between ${MIN_SEATS} and ${MAX_SEATS}`);
  }
  const validSeed = assertSeed(seed);
  const { seatCount } = config;
  const rng = new XorShift32(validSeed);

  // Setup uses the RNG stream for start assignment, then opening contracts.
  const assignedPairs = START_PAIRS.slice(0, seatCount);
  rng.shuffle(assignedPairs);
  const openingCal = ROUND_CALENDAR[0]!;
  const openingContracts = drawOpeningContracts(rng);

  const trackOwners = {} as Record<EdgeId, number | null>;
  for (const edgeId of EDGE_IDS) {
    trackOwners[edgeId] = null;
  }
  const towns = {} as Record<CityId, TownState | null>;
  for (const cityId of CITY_IDS) {
    towns[cityId] = null;
  }

  const seats: SeatState[] = [];
  for (let seat = 0; seat < seatCount; seat++) {
    const pair = assignedPairs[seat]!;
    trackOwners[pair.spurEdgeId] = seat;
    towns[pair.homeCityId] = { owner: seat, improvement: "office" };
    seats.push({
      seat,
      homeCityId: pair.homeCityId,
      cash: STARTING_CASH,
      bonds: 0,
      arrears: 0,
      crews: [pair.homeCityId, pair.homeCityId],
    });
  }

  const state: GameState = {
    rulesVersion: RULES_VERSION,
    seatCount,
    round: 0,
    slot: 0,
    turn: 0,
    year: openingCal.year,
    season: openingCal.season,
    finished: false,
    seats,
    trackOwners,
    towns,
    contracts: openingContracts,
    closedEdgeIds: [],
    historyCardIds: [...openingCal.historyCardIds],
  };

  // Opening snapshot includes spring context and the first seat's opening rent.
  state.seats[0]!.cash += computeTurnOpenRent(state, 0);

  return state;
}

// The payout a seat would receive for a contract template this round: season effects and its own upgrade bonus.
export function computeAdjustedPayout(state: GameState, seat: number, templateIndex: number): number {
  const template = CONTRACT_TEMPLATES[templateIndex]!;
  let payout = template.basePayout;

  if (state.season === "summer" && template.cargo === "cattle") {
    payout -= 2;
  } else if (state.season === "fall" && template.cargo === "grain") {
    payout += 2;
  }

  const requiredUpgrade: Improvement =
    template.cargo === "grain" ? "grain_elevator" : "freight_yard";
  const originTown = state.towns[template.origin];
  const destTown = state.towns[template.destination];
  const hasUpgrade =
    (originTown !== null && originTown.owner === seat && originTown.improvement === requiredUpgrade) ||
    (destTown !== null && destTown.owner === seat && destTown.improvement === requiredUpgrade);
  if (hasUpgrade) {
    payout += UPGRADE_SHIPMENT_BONUS;
  }

  return Math.max(0, payout);
}

function canShipContract(
  state: GameState,
  seat: number,
  contract: RoundContractState,
): { route: NonNullable<ReturnType<typeof findBestFreightRoute>>; payout: number } | null {
  if (contract.fulfilled) return null;
  const template = CONTRACT_TEMPLATES[contract.templateIndex]!;

  const originTown = state.towns[template.origin];
  const destTown = state.towns[template.destination];
  const eligibleTerminal =
    (originTown !== null && originTown.owner === seat) ||
    (destTown !== null && destTown.owner === seat) ||
    hasOpenOwnedIncidentEdge(state, seat, template.origin) ||
    hasOpenOwnedIncidentEdge(state, seat, template.destination);
  if (!eligibleTerminal) return null;

  const route = findBestFreightRoute(state, seat, template.origin, template.destination);
  if (route === null) return null;
  if (state.seats[seat]!.cash < route.totalTolls) return null;

  const payout = computeAdjustedPayout(state, seat, contract.templateIndex);
  return { route, payout };
}

function canBuildEdge(
  state: GameState,
  seat: number,
  crewId: CrewId,
  edgeId: EdgeId,
  originalCrews: readonly [NodeId, NodeId],
): { fromNodeId: NodeId; toNodeId: NodeId; price: BuildPrice } | null {
  if (!isEdgeOpen(edgeId, state.season)) return null;
  if (state.trackOwners[edgeId] !== null) return null;
  const crewNode = state.seats[seat]!.crews[crewId];
  const toNodeId = otherEndpoint(edgeId, crewNode);
  if (toNodeId === null) return null;

  const edge = EDGE_BY_ID[edgeId];
  if (edge.rightOfWay !== null && originalCrews[crewId] !== crewNode) {
    return null;
  }

  const price = getBuildPrice(edgeId, state.season);
  if (state.seats[seat]!.cash < price.totalCost) return null;

  return { fromNodeId: crewNode, toNodeId, price };
}

function canDevelopTown(
  state: GameState,
  seat: number,
  townId: CityId,
  improvement: Improvement,
): { cost: number; previousImprovement: Improvement | null } | null {
  const seatState = state.seats[seat]!;
  if (seatState.crews[0] !== townId && seatState.crews[1] !== townId) {
    return null;
  }
  const cost = IMPROVEMENT_COST[improvement];
  if (seatState.cash < cost) return null;

  const existing = state.towns[townId];
  if (improvement === "office") {
    if (existing !== null) return null;
    if (!hasOpenOwnedIncidentEdge(state, seat, townId)) return null;
    return { cost, previousImprovement: null };
  }
  if (improvement === "depot") {
    if (existing === null || existing.owner !== seat || existing.improvement !== "office") {
      return null;
    }
    return { cost, previousImprovement: "office" };
  }
  // grain_elevator or freight_yard
  if (existing === null || existing.owner !== seat || existing.improvement !== "depot") {
    return null;
  }
  return { cost, previousImprovement: "depot" };
}

function computeLegalActions(
  state: GameState,
  seat: number,
  originalCrews: readonly [NodeId, NodeId],
  issuedBondThisTurn: boolean,
): Action[] {
  const actions: Action[] = [];
  const seatState = state.seats[seat]!;

  // 1. Move actions (per crew, 1-step then 2-step, canonical edge ID order)
  for (const crewId of [0, 1] as const) {
    const startNode = seatState.crews[crewId];
    const firstEdges = EDGES_BY_NODE[startNode].filter((edge) => isEdgeOpen(edge.id, state.season));
    for (const e1 of firstEdges) {
      actions.push({ type: "move", crewId, edgePath: [e1.id] });
    }
    for (const e1 of firstEdges) {
      const midNode = e1.endpoints[0] === startNode ? e1.endpoints[1] : e1.endpoints[0];
      const secondEdges = EDGES_BY_NODE[midNode].filter((edge) => isEdgeOpen(edge.id, state.season));
      for (const e2 of secondEdges) {
        const endNode = e2.endpoints[0] === midNode ? e2.endpoints[1] : e2.endpoints[0];
        if (endNode === startNode) continue;
        actions.push({ type: "move", crewId, edgePath: [e1.id, e2.id] });
      }
    }
  }

  // 2. Build actions (per crew, canonical edge ID order)
  for (const crewId of [0, 1] as const) {
    const crewNode = seatState.crews[crewId];
    for (const edge of EDGES_BY_NODE[crewNode]) {
      if (canBuildEdge(state, seat, crewId, edge.id, originalCrews) !== null) {
        actions.push({ type: "build", crewId, edgeId: edge.id });
      }
    }
  }

  // 3. Develop actions (canonical city ID order, improvement tree order)
  const crewCities = new Set<CityId>();
  for (const crewNode of seatState.crews) {
    if (Object.prototype.hasOwnProperty.call(state.towns, crewNode)) {
      crewCities.add(crewNode as CityId);
    }
  }
  const sortedCrewCities = [...crewCities].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const townId of sortedCrewCities) {
    for (const improvement of ["office", "depot", "grain_elevator", "freight_yard"] as const) {
      if (canDevelopTown(state, seat, townId, improvement) !== null) {
        actions.push({ type: "develop", townId, improvement });
      }
    }
  }

  // 4. Ship actions (published contract order)
  for (const contract of state.contracts) {
    if (canShipContract(state, seat, contract) !== null) {
      actions.push({ type: "ship", contractId: contract.id });
    }
  }

  // 5. IssueBond
  if (!issuedBondThisTurn && seatState.bonds < MAX_BONDS) {
    actions.push({ type: "issueBond" });
  }

  // 6. RepayBond
  if (seatState.bonds >= 1 && seatState.cash >= BOND_AMOUNT) {
    actions.push({ type: "repayBond" });
  }

  return actions;
}

interface DraftExecution {
  working: GameState;
  events: GameEvent[];
  originalCrews: [NodeId, NodeId];
  issuedBondThisTurn: boolean;
  actionsUsed: number;
  emit: (eventWithoutEnvelope: EventBody) => void;
}

type EventBody =
  | {
      type: "crewMoved";
      owner: number;
      crewId: CrewId;
      edgeIds: EdgeId[];
      fromNodeId: NodeId;
      toNodeId: NodeId;
    }
  | {
      type: "trackBuilt";
      owner: number;
      edgeId: EdgeId;
      crewId: CrewId;
      fromNodeId: NodeId;
      toNodeId: NodeId;
    }
  | {
      type: "townDeveloped";
      townId: CityId;
      owner: number;
      improvement: Improvement;
      previousImprovement: Improvement | null;
    }
  | {
      type: "shipmentDelivered";
      shipper: number;
      contractId: string;
      edgeIds: EdgeId[];
      payout: number;
      tolls: { owner: number; amount: number }[];
    }
  | {
      type: "ledgerChanged";
      owner: number;
      cashDelta: number;
      bondDelta: number;
      arrearsDelta: number;
      reason:
        | "build"
        | "rightOfWay"
        | "develop"
        | "toll"
        | "shipment"
        | "issueBond"
        | "repayBond"
        | "rent"
        | "interest";
    }
  | { type: "turnEnded"; actionsUsed: number }
  | {
      type: "roundOpened";
      roundIndex: number;
      year: GameState["year"];
      season: GameState["season"];
      contractIds: string[];
      closedEdgeIds: EdgeId[];
      historyCardIds: GameState["historyCardIds"];
    }
  | { type: "turnOpened"; nextSeat: number; nextTurn: number }
  | { type: "gameEnded"; standings: ScoreStanding[] };

function executeDraft(state: GameState, seat: number, rawActions: unknown): DraftExecution {
  if (state.finished) {
    throw new RuleError("GAME_OVER", "Game is already over");
  }
  const expectedSeat = activeSeat(state);
  if (!Number.isInteger(seat) || seat !== expectedSeat) {
    throw new RuleError("WRONG_SEAT", `Expected active seat ${String(expectedSeat)}, got ${String(seat)}`);
  }
  if (!Array.isArray(rawActions)) {
    throw new RuleError("BAD_ACTION", "Actions must be an array");
  }
  if (rawActions.length > ACTION_BUDGET) {
    throw new RuleError("ACTION_LIMIT", `Submitted ${rawActions.length} actions; maximum is ${ACTION_BUDGET}`);
  }

  const validatedActions: Action[] = rawActions.map((a) => validateAction(a));

  const working = cloneState(state);
  const seatState = working.seats[seat]!;
  const originalCrews: [NodeId, NodeId] = [seatState.crews[0], seatState.crews[1]];
  let issuedBondThisTurn = false;

  const resolvedTurn = working.turn;
  const resolvedRound = working.round;
  const events: GameEvent[] = [];

  const emit = (body: EventBody): void => {
    events.push({
      ...body,
      turn: resolvedTurn,
      round: resolvedRound,
      seat,
      index: events.length,
    } as GameEvent);
  };

  for (const action of validatedActions) {
    switch (action.type) {
      case "move": {
        const startNode = seatState.crews[action.crewId];
        let currentNode = startNode;
        const visited = new Set<NodeId>([startNode]);
        for (const edgeId of action.edgePath) {
          if (!isEdgeOpen(edgeId, working.season)) {
            throw new RuleError("ILLEGAL_ACTION", `Edge ${edgeId} is closed in ${working.season}`);
          }
          const nextNode = otherEndpoint(edgeId, currentNode);
          if (nextNode === null) {
            throw new RuleError("ILLEGAL_ACTION", `Edge ${edgeId} is not incident to ${currentNode}`);
          }
          if (visited.has(nextNode)) {
            throw new RuleError("ILLEGAL_ACTION", `Move path revisits node ${nextNode}`);
          }
          visited.add(nextNode);
          currentNode = nextNode;
        }
        seatState.crews[action.crewId] = currentNode;
        emit({
          type: "crewMoved",
          owner: seat,
          crewId: action.crewId,
          edgeIds: [...action.edgePath],
          fromNodeId: startNode,
          toNodeId: currentNode,
        });
        break;
      }

      case "build": {
        const check = canBuildEdge(working, seat, action.crewId, action.edgeId, originalCrews);
        if (check === null) {
          throw new RuleError("ILLEGAL_ACTION", `Crew ${action.crewId} cannot build ${action.edgeId}`);
        }
        working.trackOwners[action.edgeId] = seat;
        seatState.crews[action.crewId] = check.toNodeId;
        seatState.cash -= check.price.totalCost;

        emit({
          type: "trackBuilt",
          owner: seat,
          edgeId: action.edgeId,
          crewId: action.crewId,
          fromNodeId: check.fromNodeId,
          toNodeId: check.toNodeId,
        });
        emit({
          type: "ledgerChanged",
          owner: seat,
          cashDelta: -check.price.constructionCost,
          bondDelta: 0,
          arrearsDelta: 0,
          reason: "build",
        });
        if (check.price.rightOfWayFee > 0) {
          emit({
            type: "ledgerChanged",
            owner: seat,
            cashDelta: -check.price.rightOfWayFee,
            bondDelta: 0,
            arrearsDelta: 0,
            reason: "rightOfWay",
          });
        }
        break;
      }

      case "develop": {
        const check = canDevelopTown(working, seat, action.townId, action.improvement);
        if (check === null) {
          throw new RuleError(
            "ILLEGAL_ACTION",
            `Cannot develop ${action.improvement} in ${action.townId}`,
          );
        }
        working.towns[action.townId] = { owner: seat, improvement: action.improvement };
        seatState.cash -= check.cost;

        emit({
          type: "townDeveloped",
          townId: action.townId,
          owner: seat,
          improvement: action.improvement,
          previousImprovement: check.previousImprovement,
        });
        emit({
          type: "ledgerChanged",
          owner: seat,
          cashDelta: -check.cost,
          bondDelta: 0,
          arrearsDelta: 0,
          reason: "develop",
        });
        break;
      }

      case "ship": {
        const contract = working.contracts.find((c) => c.id === action.contractId);
        if (!contract) {
          throw new RuleError("ILLEGAL_ACTION", `Contract ${action.contractId} is not currently open`);
        }
        const check = canShipContract(working, seat, contract);
        if (check === null) {
          throw new RuleError("ILLEGAL_ACTION", `Cannot ship contract ${action.contractId}`);
        }
        contract.fulfilled = true;
        seatState.cash -= check.route.totalTolls;
        for (const toll of check.route.tolls) {
          working.seats[toll.owner]!.cash += toll.amount;
        }
        seatState.cash += check.payout;

        emit({
          type: "shipmentDelivered",
          shipper: seat,
          contractId: contract.id,
          edgeIds: [...check.route.edgeIds],
          payout: check.payout,
          tolls: check.route.tolls.map((t) => ({ owner: t.owner, amount: t.amount })),
        });
        if (check.route.totalTolls > 0) {
          emit({
            type: "ledgerChanged",
            owner: seat,
            cashDelta: -check.route.totalTolls,
            bondDelta: 0,
            arrearsDelta: 0,
            reason: "toll",
          });
          for (const toll of check.route.tolls) {
            emit({
              type: "ledgerChanged",
              owner: toll.owner,
              cashDelta: toll.amount,
              bondDelta: 0,
              arrearsDelta: 0,
              reason: "toll",
            });
          }
        }
        if (check.payout > 0) {
          emit({
            type: "ledgerChanged",
            owner: seat,
            cashDelta: check.payout,
            bondDelta: 0,
            arrearsDelta: 0,
            reason: "shipment",
          });
        }
        break;
      }

      case "issueBond": {
        if (issuedBondThisTurn) {
          throw new RuleError("ILLEGAL_ACTION", "At most one bond may be issued per turn");
        }
        if (seatState.bonds >= MAX_BONDS) {
          throw new RuleError("ILLEGAL_ACTION", `Cannot hold more than ${MAX_BONDS} bonds`);
        }
        seatState.cash += BOND_AMOUNT;
        seatState.bonds += 1;
        issuedBondThisTurn = true;

        emit({
          type: "ledgerChanged",
          owner: seat,
          cashDelta: BOND_AMOUNT,
          bondDelta: 1,
          arrearsDelta: 0,
          reason: "issueBond",
        });
        break;
      }

      case "repayBond": {
        if (seatState.bonds < 1) {
          throw new RuleError("ILLEGAL_ACTION", "No outstanding bonds to repay");
        }
        if (seatState.cash < BOND_AMOUNT) {
          throw new RuleError("ILLEGAL_ACTION", `Need $${BOND_AMOUNT} cash to repay a bond`);
        }
        seatState.cash -= BOND_AMOUNT;
        seatState.bonds -= 1;

        emit({
          type: "ledgerChanged",
          owner: seat,
          cashDelta: -BOND_AMOUNT,
          bondDelta: -1,
          arrearsDelta: 0,
          reason: "repayBond",
        });
        break;
      }
    }
  }

  return {
    working,
    events,
    originalCrews,
    issuedBondThisTurn,
    actionsUsed: validatedActions.length,
    emit,
  };
}

export function legalActions(state: GameState, seat: number): Action[] {
  if (state.finished || !Number.isInteger(seat) || seat !== activeSeat(state)) {
    return [];
  }
  return computeLegalActions(state, seat, state.seats[seat]!.crews, false);
}

export function previewTurn(
  state: GameState,
  seat: number,
  actions: readonly Action[],
): PreviewResult {
  const { working, events, originalCrews, issuedBondThisTurn, actionsUsed } = executeDraft(
    state,
    seat,
    actions,
  );
  const remainingPoints = ACTION_BUDGET - actionsUsed;
  const nextActions =
    remainingPoints > 0
      ? computeLegalActions(working, seat, originalCrews, issuedBondThisTurn)
      : [];
  return {
    state: working,
    remainingPoints,
    legalActions: nextActions,
    events,
  };
}

export function score(state: GameState): ScoreResult {
  const entries: Omit<ScoreStanding, "rank">[] = [];
  for (let seat = 0; seat < state.seatCount; seat++) {
    const s = state.seats[seat]!;
    let cityValue = 0;
    for (const city of CITIES) {
      if (hasAnyOwnedIncidentEdge(state, seat, city.id)) {
        cityValue += city.value;
      }
    }
    let townLevels = 0;
    for (const cityId of CITY_IDS) {
      const town = state.towns[cityId];
      if (town !== null && town.owner === seat) {
        townLevels += IMPROVEMENT_LEVEL[town.improvement];
      }
    }
    const bondPenalty = s.bonds * BOND_AMOUNT;
    const total = s.cash + cityValue + townLevels - bondPenalty - s.arrears;
    entries.push({
      seat,
      total,
      cash: s.cash,
      cityValue,
      townLevels,
      bonds: s.bonds,
      bondPenalty,
      arrears: s.arrears,
    });
  }

  entries.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.seat - b.seat;
  });

  const standings: ScoreStanding[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    const rank =
      i > 0 && entry.total === standings[i - 1]!.total ? standings[i - 1]!.rank : i + 1;
    standings.push({ rank, ...entry });
  }

  return { standings };
}

export function applyTurn(
  state: GameState,
  seat: number,
  actions: readonly Action[],
  seed: number,
): TurnResult {
  if (state.finished) {
    throw new RuleError("GAME_OVER", "Game is already over");
  }
  const expectedSeat = activeSeat(state);
  if (!Number.isInteger(seat) || seat !== expectedSeat) {
    throw new RuleError("WRONG_SEAT", `Expected active seat ${String(expectedSeat)}, got ${String(seat)}`);
  }
  const validSeed = assertSeed(seed);

  const { working, events, actionsUsed, emit } = executeDraft(state, seat, actions);

  emit({ type: "turnEnded", actionsUsed });

  // Final slot of round 15 ends the game immediately.
  if (working.round === TOTAL_ROUNDS - 1 && working.slot === working.seatCount - 1) {
    working.finished = true;
    working.turn = TOTAL_ROUNDS * working.seatCount;
    const { standings } = score(working);
    emit({ type: "gameEnded", standings });
    return { state: working, events };
  }

  // Advance to next slot or next round and roll the regional contract market.
  const rng = new XorShift32(validSeed);
  if (working.slot < working.seatCount - 1) {
    working.slot += 1;
    working.turn = working.round * working.seatCount + working.slot;
    working.contracts = advanceContracts(working.contracts, working.turn, null, rng);
  } else {
    working.round += 1;
    working.slot = 0;
    working.turn = working.round * working.seatCount;

    const cal = ROUND_CALENDAR[working.round]!;
    working.year = cal.year;
    working.season = cal.season;
    working.closedEdgeIds = cal.season === "winter" ? [...WINTER_CLOSED_EDGE_IDS] : [];
    working.historyCardIds = [...cal.historyCardIds];

    working.contracts = advanceContracts(working.contracts, working.turn, working.season, rng);

    emit({
      type: "roundOpened",
      roundIndex: working.round,
      year: working.year,
      season: working.season,
      contractIds: working.contracts.map((c) => c.id),
      closedEdgeIds: [...working.closedEdgeIds],
      historyCardIds: [...working.historyCardIds],
    });
  }

  const nextSeat = working.slot;
  emit({ type: "turnOpened", nextSeat, nextTurn: working.turn });

  // Next-seat rent
  const rent = computeTurnOpenRent(working, nextSeat);
  if (rent > 0) {
    working.seats[nextSeat]!.cash += rent;
    emit({
      type: "ledgerChanged",
      owner: nextSeat,
      cashDelta: rent,
      bondDelta: 0,
      arrearsDelta: 0,
      reason: "rent",
    });
  }

  // Next-seat bond interest & arrears
  const nextSeatState = working.seats[nextSeat]!;
  const newInterest = getBondInterest(nextSeatState.bonds);
  const totalDue = nextSeatState.arrears + newInterest;
  const paid = Math.min(nextSeatState.cash, totalDue);
  const nextArrears = totalDue - paid;
  const cashDelta = -paid;
  const arrearsDelta = nextArrears - nextSeatState.arrears;
  nextSeatState.cash -= paid;
  nextSeatState.arrears = nextArrears;

  if (cashDelta !== 0 || arrearsDelta !== 0) {
    emit({
      type: "ledgerChanged",
      owner: nextSeat,
      cashDelta,
      bondDelta: 0,
      arrearsDelta,
      reason: "interest",
    });
  }

  return { state: working, events };
}
