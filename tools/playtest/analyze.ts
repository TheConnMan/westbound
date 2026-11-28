import { performance } from "node:perf_hooks";
import {
  CITY_BY_ID,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGE_IDS,
  EDGES,
  EDGES_BY_NODE,
  IMPROVEMENT_LEVEL,
  LOCAL_CONTRACT_COUNT,
  NODE_BY_ID,
  NODES,
  RULES_VERSION,
  TOTAL_ROUNDS,
  applyTurn,
  formatMoney,
  getBuildPrice,
  parseContractId,
  score,
  type Action,
  type EdgeId,
  type GameEvent,
  type GameState,
  type ScoreResult,
} from "../../packages/engine/src/index.ts";
import type { ServerTurn } from "./http.ts";

export interface TurnTiming {
  serverRoundTripMs: number | null;
  aiChainMs: number | null;
  chainId: number | null;
}

export interface PassRace {
  id: string;
  name: string;
  seats: number[];
  edges: string[];
}

export interface SeatIncome {
  rent: number;
  shipment: number;
  toll: number;
}

export interface SeatDebt {
  bonds: number;
  arrears: number;
  peakBonds: number;
  issued: boolean;
  everArrears: boolean;
}

export interface TurnReport {
  turn: number;
  round: number;
  year: number;
  season: string;
  seat: number;
  kind: string;
  serverRoundTripMs: number | null;
  aiChainMs: number | null;
  chainId: number | null;
  replayMs: number;
  completedAt: number | null;
  gapMs: number | null;
  narrative: string;
}

export interface Analysis {
  finalState: GameState;
  lines: string[];
  turns: TurnReport[];
  trackBuiltBySeat: Record<string, string[]>;
  ownedTracksBySeat: Record<string, number>;
  contestedBuilds: number;
  siblingLaneBuilds: number;
  adjacentRivalBuilds: number;
  totalBuilds: number;
  passesRaced: PassRace[];
  income: Record<string, SeatIncome>;
  debt: Record<string, SeatDebt>;
  shipments: { total: number; regional: number; local: number };
  standings: ScoreResult;
  townLevelsPerSeat: number;
}

export interface BaselineFigures {
  tracksPerSeat: Record<number, number>;
  contestedPct: number | null;
  regionalPct: number | null;
  bondPct: number | null;
  arrearsPct: number | null;
  spreadGap: Record<number, number>;
  townLevelsPerSeatRound15: number | null;
}

export function asGameState(value: unknown): GameState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Snapshot state is not an object");
  }
  const state = value as GameState;
  if (state.rulesVersion !== RULES_VERSION) {
    throw new Error(`Snapshot rules version ${String(state.rulesVersion)} does not match ${RULES_VERSION}`);
  }
  if (!Number.isInteger(state.seatCount)) throw new Error("Snapshot state has no seat count");
  return state;
}

export function canonical(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort((a, b) => {
      if (a[0] < b[0]) return -1;
      if (a[0] > b[0]) return 1;
      return 0;
    });
    const sorted: Record<string, unknown> = {};
    for (const [key, inner] of entries) sorted[key] = sortValue(inner);
    return sorted;
  }
  return value;
}

export function firstDiff(left: unknown, right: unknown, pathName = "$"): string | null {
  if (Object.is(left, right)) return null;
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return `${pathName} length ${left.length} vs ${right.length}`;
    for (let i = 0; i < left.length; i++) {
      const diff = firstDiff(left[i], right[i], `${pathName}[${i}]`);
      if (diff) return diff;
    }
    return null;
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    const leftKeys = Object.keys(left as object).sort();
    const rightKeys = Object.keys(right as object).sort();
    if (leftKeys.join(",") !== rightKeys.join(",")) {
      return `${pathName} keys differ`;
    }
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    for (const key of leftKeys) {
      const diff = firstDiff(leftRecord[key], rightRecord[key], `${pathName}.${key}`);
      if (diff) return diff;
    }
    return null;
  }
  const shown = `${pathName} ${JSON.stringify(left)} vs ${JSON.stringify(right)}`;
  return shown.length > 240 ? `${shown.slice(0, 240)}...` : shown;
}

function siblingEdge(edgeId: EdgeId): EdgeId | null {
  const corridor = EDGE_BY_ID[edgeId].corridorId;
  for (const edge of EDGES) {
    if (edge.corridorId === corridor && edge.id !== edgeId) return edge.id;
  }
  return null;
}

function competition(
  owners: Readonly<Record<EdgeId, number | null>>,
  owner: number,
  edgeId: EdgeId,
): { siblingRival: boolean; adjacentRival: boolean } {
  const sibling = siblingEdge(edgeId);
  const siblingOwner = sibling === null ? null : owners[sibling];
  const siblingRival = siblingOwner !== null && siblingOwner !== owner;
  let adjacentRival = false;
  for (const node of EDGE_BY_ID[edgeId].endpoints) {
    for (const adjacent of EDGES_BY_NODE[node]) {
      if (adjacent.id === edgeId || adjacent.id === sibling) continue;
      const adjacentOwner = owners[adjacent.id];
      if (adjacentOwner !== null && adjacentOwner !== owner) adjacentRival = true;
    }
  }
  return { siblingRival, adjacentRival };
}

function capitalize(value: string): string {
  return value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1);
}

function phrases(before: GameState, events: GameEvent[]): string[] {
  const lines: string[] = [];
  for (const event of events) {
    if (event.type === "trackBuilt") {
      const price = getBuildPrice(event.edgeId, before.season);
      lines.push(`built ${event.edgeId} for ${formatMoney(price.totalCost)}`);
    } else if (event.type === "shipmentDelivered") {
      const parsed = parseContractId(event.contractId);
      const template = parsed === null ? undefined : CONTRACT_TEMPLATES[parsed.templateIndex];
      const origin = template ? CITY_BY_ID[template.origin].name : event.contractId;
      const destination = template ? CITY_BY_ID[template.destination].name : "unknown";
      lines.push(`shipped ${origin} to ${destination} for ${formatMoney(event.payout)}`);
    } else if (event.type === "townDeveloped") {
      const name = CITY_BY_ID[event.townId].name;
      lines.push(`developed ${name} to ${event.improvement.replaceAll("_", " ")}`);
    } else if (event.type === "crewMoved") {
      lines.push(`moved a crew to ${NODE_BY_ID[event.toNodeId].name}`);
    } else if (event.type === "ledgerChanged" && event.reason === "issueBond") {
      lines.push("issued a bond");
    } else if (event.type === "ledgerChanged" && event.reason === "repayBond") {
      lines.push("repaid a bond");
    }
  }
  return lines;
}

function who(kind: string): string {
  if (kind === "ai") return "AI";
  if (kind === "timeout") return "timeout";
  return "human";
}

function narrate(before: GameState, turn: ServerTurn, events: GameEvent[]): string {
  const detail = phrases(before, events);
  const action = detail.length === 0 ? "passed" : detail.join(", ");
  return `${capitalize(before.season)} ${before.year}, seat ${turn.seat} (${who(turn.kind)}): ${action}`;
}

function emptyIncome(): SeatIncome {
  return { rent: 0, shipment: 0, toll: 0 };
}

function jsonRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function replayAndAnalyze(
  opening: GameState,
  turns: ServerTurn[],
  timings: ReadonlyMap<number, TurnTiming>,
  openedAt: number | null = null,
): Analysis {
  let state = jsonRoundTrip(opening);
  const lines: string[] = [];
  const reports: TurnReport[] = [];
  const trackBuiltBySeat: Record<string, string[]> = {};
  const income: Record<string, SeatIncome> = {};
  const runningBonds: number[] = [];
  const peakBonds: number[] = [];
  const issued: boolean[] = [];
  const everArrears: boolean[] = [];
  for (let seat = 0; seat < state.seatCount; seat++) {
    trackBuiltBySeat[String(seat)] = [];
    income[String(seat)] = emptyIncome();
    const openingBonds = state.seats[seat]?.bonds ?? 0;
    runningBonds.push(openingBonds);
    peakBonds.push(openingBonds);
    issued.push(false);
    everArrears.push((state.seats[seat]?.arrears ?? 0) > 0);
  }

  let contestedBuilds = 0;
  let siblingLaneBuilds = 0;
  let adjacentRivalBuilds = 0;
  let totalBuilds = 0;
  let shipmentTotal = 0;
  let shipmentRegional = 0;
  let shipmentLocal = 0;
  const owners: Record<EdgeId, number | null> = { ...state.trackOwners };
  let previousAt = openedAt;

  for (const turn of turns) {
    const started = performance.now();
    const result = applyTurn(state, turn.seat, turn.actions as Action[], turn.seed);
    const replayMs = performance.now() - started;
    const eventDiff = firstDiff(jsonRoundTrip(result.events), jsonRoundTrip(turn.events));
    if (eventDiff) {
      throw new Error(`Replay events diverged at turn ${turn.turn}: ${eventDiff}`);
    }
    const timing = timings.get(turn.turn);
    const line = narrate(state, turn, result.events);
    const completedAt = turn.completedAt;
    // Games created before creation times were recorded can carry an opening time later than their first turn.
    const gapMs = completedAt !== null && previousAt !== null && completedAt >= previousAt ? completedAt - previousAt : null;
    if (completedAt !== null) previousAt = completedAt;
    lines.push(line);
    reports.push({
      turn: turn.turn,
      round: turn.round,
      year: state.year,
      season: state.season,
      seat: turn.seat,
      kind: turn.kind,
      serverRoundTripMs: timing?.serverRoundTripMs ?? null,
      aiChainMs: timing?.aiChainMs ?? null,
      chainId: timing?.chainId ?? null,
      replayMs,
      completedAt,
      gapMs,
      narrative: line,
    });

    for (const event of result.events) {
      if (event.type === "trackBuilt") {
        totalBuilds++;
        trackBuiltBySeat[String(event.owner)]?.push(event.edgeId);
        const rival = competition(owners, event.owner, event.edgeId);
        if (rival.siblingRival || rival.adjacentRival) contestedBuilds++;
        if (rival.siblingRival) siblingLaneBuilds++;
        if (rival.adjacentRival) adjacentRivalBuilds++;
        owners[event.edgeId] = event.owner;
      } else if (event.type === "ledgerChanged") {
        const bucket = income[String(event.owner)] ?? emptyIncome();
        if (event.cashDelta > 0 && (event.reason === "rent" || event.reason === "shipment" || event.reason === "toll")) {
          bucket[event.reason] += event.cashDelta;
        }
        income[String(event.owner)] = bucket;
        if (event.reason === "issueBond") issued[event.owner] = true;
        const nextBonds = (runningBonds[event.owner] ?? 0) + event.bondDelta;
        runningBonds[event.owner] = nextBonds;
        peakBonds[event.owner] = Math.max(peakBonds[event.owner] ?? 0, nextBonds);
        if (event.arrearsDelta > 0) everArrears[event.owner] = true;
      } else if (event.type === "shipmentDelivered") {
        shipmentTotal++;
        const parsed = parseContractId(event.contractId);
        if (parsed !== null && parsed.templateIndex < LOCAL_CONTRACT_COUNT) shipmentLocal++;
        else shipmentRegional++;
      }
    }
    state = result.state;
  }

  const ownedTracksBySeat: Record<string, number> = {};
  const debt: Record<string, SeatDebt> = {};
  let townLevelSum = 0;
  for (let seat = 0; seat < state.seatCount; seat++) {
    let owned = 0;
    for (const edgeId of EDGE_IDS) {
      if (state.trackOwners[edgeId] === seat) owned++;
    }
    ownedTracksBySeat[String(seat)] = owned;
    const seatState = state.seats[seat];
    debt[String(seat)] = {
      bonds: seatState?.bonds ?? 0,
      arrears: seatState?.arrears ?? 0,
      peakBonds: Math.max(peakBonds[seat] ?? 0, seatState?.bonds ?? 0),
      issued: issued[seat] === true,
      everArrears: everArrears[seat] === true || (seatState?.arrears ?? 0) > 0,
    };
  }
  for (const town of Object.values(state.towns)) {
    if (town) townLevelSum += IMPROVEMENT_LEVEL[town.improvement];
  }

  return {
    finalState: state,
    lines,
    turns: reports,
    trackBuiltBySeat,
    ownedTracksBySeat,
    contestedBuilds,
    siblingLaneBuilds,
    adjacentRivalBuilds,
    totalBuilds,
    passesRaced: passesRaced(state),
    income,
    debt,
    shipments: { total: shipmentTotal, regional: shipmentRegional, local: shipmentLocal },
    standings: score(state),
    townLevelsPerSeat: state.seatCount === 0 ? 0 : townLevelSum / state.seatCount,
  };
}

function passesRaced(state: GameState): PassRace[] {
  const races: PassRace[] = [];
  for (const node of NODES) {
    if (node.kind !== "pass") continue;
    const bySeat = new Map<number, string[]>();
    for (const edge of EDGES_BY_NODE[node.id]) {
      const owner = state.trackOwners[edge.id];
      if (owner === null) continue;
      const list = bySeat.get(owner) ?? [];
      list.push(edge.id);
      bySeat.set(owner, list);
    }
    if (bySeat.size < 2) continue;
    const seats = [...bySeat.keys()].sort((a, b) => a - b);
    const edges: string[] = [];
    for (const seat of seats) {
      for (const edgeId of bySeat.get(seat) ?? []) edges.push(edgeId);
    }
    races.push({ id: node.id, name: node.name, seats, edges });
  }
  return races;
}

export function parseBaseline(text: string): BaselineFigures {
  const tracksPerSeat: Record<number, number> = {};
  const trackLine = /Final tracks \/ seat by table size: ([^\n]+)/.exec(text);
  if (trackLine?.[1]) {
    for (const match of trackLine[1].matchAll(/(\d)p: ([\d.]+)/g)) {
      const seats = Number(match[1]);
      const value = Number(match[2]);
      if (Number.isFinite(seats) && Number.isFinite(value)) tracksPerSeat[seats] = value;
    }
  }
  const percent = (pattern: RegExp): number | null => {
    const match = pattern.exec(text);
    const value = match?.[1];
    return value === undefined ? null : Number(value);
  };
  const spreadGap: Record<number, number> = {};
  const scoreSection = text.split("## Score Spread")[1]?.split("## ")[0] ?? "";
  for (const row of scoreSection.matchAll(/^\| (\d) \| [\d.]+ \| [\d.]+ \| [\d.]+ \| [\d.]+ \| ([\d.]+) \|$/gm)) {
    const seats = Number(row[1]);
    const gap = Number(row[2]);
    if (Number.isFinite(seats) && Number.isFinite(gap)) spreadGap[seats] = gap;
  }
  const growth = text.split("## Town & Track Growth per Round")[1]?.split("## ")[0] ?? "";
  const round15 = /\| 15 \| [\d.]+ \| [\d.]+ \| [\d.]+ \| [\d.]+ \| ([\d.]+) \|/.exec(growth);
  const townLevels = round15?.[1];
  return {
    tracksPerSeat,
    contestedPct: percent(/Contested builds \(rival on same corridor or adjacent segment\): \d+ \(([\d.]+)%\)/),
    regionalPct: percent(/Regional shipments: \d+ \(([\d.]+)% of all shipments\)/),
    bondPct: percent(/Seats ever issuing a bond: [\d/]+ \(([\d.]+)%\)/),
    arrearsPct: percent(/Seats hitting arrears: [\d/]+ \(([\d.]+)%\)/),
    spreadGap,
    townLevelsPerSeatRound15: townLevels === undefined ? null : Number(townLevels),
  };
}

export function roundsPlayed(state: GameState): number {
  return state.finished ? TOTAL_ROUNDS : state.round;
}
