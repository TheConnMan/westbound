import {
  CARGO_TYPES,
  CHAPTER_YEARS,
  CITY_IDS,
  CONTRACT_TEMPLATES,
  EDGE_IDS,
  HISTORY_CARD_IDS,
  LOCAL_CONTRACT_COUNT,
  NODE_IDS,
  REGION_IDS,
  REGIONAL_CONTRACT_DRAW_COUNT,
  ROUND_CALENDAR,
  SEASONS,
  TOTAL_ROUNDS,
  WINTER_CLOSED_EDGE_IDS,
  type CargoType,
  type ChapterYear,
  type CityId,
  type EdgeId,
  type HistoryCardId,
  type NodeId,
  type RegionId,
  type Season,
} from "./map-data.ts";
import {
  ACTION_BUDGET,
  IMPROVEMENTS,
  LEDGER_REASONS,
  MAX_BONDS,
  MAX_SEATS,
  MIN_SEATS,
  RULES_VERSION,
  RuleError,
  type Action,
  type CrewId,
  type GameEvent,
  type GameState,
  type Improvement,
  type LedgerReason,
  type RoundContractState,
  type ScoreStanding,
  type SeatState,
  type TollPayment,
  type TownState,
  type TurnSubmission,
} from "./types.ts";

const REGION_ID_SET: ReadonlySet<string> = new Set(REGION_IDS);
const CITY_ID_SET: ReadonlySet<string> = new Set(CITY_IDS);
const NODE_ID_SET: ReadonlySet<string> = new Set(NODE_IDS);
const EDGE_ID_SET: ReadonlySet<string> = new Set(EDGE_IDS);
const CARGO_TYPE_SET: ReadonlySet<string> = new Set(CARGO_TYPES);
const IMPROVEMENT_SET: ReadonlySet<string> = new Set(IMPROVEMENTS);
const SEASON_SET: ReadonlySet<string> = new Set(SEASONS);
const CHAPTER_YEAR_SET: ReadonlySet<number> = new Set(CHAPTER_YEARS);
const HISTORY_CARD_SET: ReadonlySet<string> = new Set(HISTORY_CARD_IDS);
const LEDGER_REASON_SET: ReadonlySet<string> = new Set(LEDGER_REASONS);

// Untrusted JSON can carry objects whose toString is not callable, so never coerce with String() in messages.
function describe(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? typeof value;
  } catch {
    return typeof value;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function assertExactKeys(obj: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const keys = Object.keys(obj);
  if (keys.length !== allowed.length) {
    throw new RuleError("BAD_ACTION", `${label} must have exact keys: ${allowed.join(", ")}`);
  }
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) {
      throw new RuleError("BAD_ACTION", `${label} missing key "${key}"`);
    }
  }
}

export function isRegionId(value: unknown): value is RegionId {
  return typeof value === "string" && REGION_ID_SET.has(value);
}

export function isCityId(value: unknown): value is CityId {
  return typeof value === "string" && CITY_ID_SET.has(value);
}

export function isNodeId(value: unknown): value is NodeId {
  return typeof value === "string" && NODE_ID_SET.has(value);
}

export function isEdgeId(value: unknown): value is EdgeId {
  return typeof value === "string" && EDGE_ID_SET.has(value);
}

export function isCargoType(value: unknown): value is CargoType {
  return typeof value === "string" && CARGO_TYPE_SET.has(value);
}

export function isImprovement(value: unknown): value is Improvement {
  return typeof value === "string" && IMPROVEMENT_SET.has(value);
}

export function isSeason(value: unknown): value is Season {
  return typeof value === "string" && SEASON_SET.has(value);
}

export function isChapterYear(value: unknown): value is ChapterYear {
  return typeof value === "number" && CHAPTER_YEAR_SET.has(value);
}

export function isHistoryCardId(value: unknown): value is HistoryCardId {
  return typeof value === "string" && HISTORY_CARD_SET.has(value);
}

export function isLedgerReason(value: unknown): value is LedgerReason {
  return typeof value === "string" && LEDGER_REASON_SET.has(value);
}

export function isCrewId(value: unknown): value is CrewId {
  return value === 0 || value === 1;
}

export function parseContractId(value: unknown): { turn: number; templateIndex: number } | null {
  if (typeof value !== "string") return null;
  const parts = value.split("~");
  if (parts.length !== 2) return null;
  const turnStr = parts[0]!;
  const templateStr = parts[1]!;
  if (!/^(0|[1-9]\d*)$/.test(turnStr) || !/^(0|[1-9]\d*)$/.test(templateStr)) {
    return null;
  }
  const turn = Number(turnStr);
  const templateIndex = Number(templateStr);
  if (turn < 0 || turn >= TOTAL_ROUNDS * MAX_SEATS) return null;
  if (templateIndex < 0 || templateIndex >= CONTRACT_TEMPLATES.length) return null;
  return { turn, templateIndex };
}

export function isContractId(value: unknown): value is string {
  return parseContractId(value) !== null;
}

export function assertRulesVersion(
  rulesVersion: unknown,
  expected: string = RULES_VERSION,
): asserts rulesVersion is string {
  if (typeof rulesVersion !== "string" || rulesVersion !== expected) {
    throw new RuleError(
      "VERSION_MISMATCH",
      `Expected rulesVersion "${expected}", got ${JSON.stringify(rulesVersion)}`,
    );
  }
}

export function validateAction(raw: unknown): Action {
  if (!isRecord(raw)) {
    throw new RuleError("BAD_ACTION", "Action must be a JSON object");
  }
  const type = raw.type;
  switch (type) {
    case "move": {
      assertExactKeys(raw, ["type", "crewId", "edgePath"], "MoveAction");
      if (!isCrewId(raw.crewId)) {
        throw new RuleError("BAD_ACTION", "MoveAction.crewId must be 0 or 1");
      }
      if (!Array.isArray(raw.edgePath) || (raw.edgePath.length !== 1 && raw.edgePath.length !== 2)) {
        throw new RuleError("BAD_ACTION", "MoveAction.edgePath must contain 1 or 2 edge IDs");
      }
      for (const edgeId of raw.edgePath) {
        if (!isEdgeId(edgeId)) {
          throw new RuleError("BAD_ACTION", `Unknown edgeId in MoveAction.edgePath: ${describe(edgeId)}`);
        }
      }
      const edgePath: [EdgeId] | [EdgeId, EdgeId] =
        raw.edgePath.length === 1
          ? [raw.edgePath[0] as EdgeId]
          : [raw.edgePath[0] as EdgeId, raw.edgePath[1] as EdgeId];
      return { type: "move", crewId: raw.crewId, edgePath };
    }
    case "build": {
      assertExactKeys(raw, ["type", "crewId", "edgeId"], "BuildAction");
      if (!isCrewId(raw.crewId)) {
        throw new RuleError("BAD_ACTION", "BuildAction.crewId must be 0 or 1");
      }
      if (!isEdgeId(raw.edgeId)) {
        throw new RuleError("BAD_ACTION", `Unknown edgeId in BuildAction: ${describe(raw.edgeId)}`);
      }
      return { type: "build", crewId: raw.crewId, edgeId: raw.edgeId };
    }
    case "develop": {
      assertExactKeys(raw, ["type", "townId", "improvement"], "DevelopAction");
      if (!isCityId(raw.townId)) {
        throw new RuleError("BAD_ACTION", `Unknown city townId in DevelopAction: ${describe(raw.townId)}`);
      }
      if (!isImprovement(raw.improvement)) {
        throw new RuleError("BAD_ACTION", `Invalid improvement in DevelopAction: ${describe(raw.improvement)}`);
      }
      return { type: "develop", townId: raw.townId, improvement: raw.improvement };
    }
    case "ship": {
      assertExactKeys(raw, ["type", "contractId"], "ShipAction");
      if (!isContractId(raw.contractId)) {
        throw new RuleError("BAD_ACTION", `Invalid contractId in ShipAction: ${describe(raw.contractId)}`);
      }
      return { type: "ship", contractId: raw.contractId };
    }
    case "issueBond": {
      assertExactKeys(raw, ["type"], "IssueBondAction");
      return { type: "issueBond" };
    }
    case "repayBond": {
      assertExactKeys(raw, ["type"], "RepayBondAction");
      return { type: "repayBond" };
    }
    default:
      throw new RuleError("BAD_ACTION", `Unknown action type: ${describe(type)}`);
  }
}

export function validateActions(raw: unknown): Action[] {
  if (!Array.isArray(raw)) {
    throw new RuleError("BAD_ACTION", "Actions must be an array");
  }
  if (raw.length > ACTION_BUDGET) {
    throw new RuleError("ACTION_LIMIT", `At most ${ACTION_BUDGET} actions allowed per turn`);
  }
  return raw.map((item) => validateAction(item));
}

export function validateTurnSubmission(
  raw: unknown,
  expectedRulesVersion: string = RULES_VERSION,
): TurnSubmission {
  if (!isRecord(raw)) {
    throw new RuleError("BAD_ACTION", "TurnSubmission must be a JSON object");
  }
  assertRulesVersion(raw.rulesVersion, expectedRulesVersion);
  assertExactKeys(raw, ["expectedTurn", "actions", "requestId", "rulesVersion"], "TurnSubmission");
  if (!isInt(raw.expectedTurn) || raw.expectedTurn < 0) {
    throw new RuleError("BAD_ACTION", "TurnSubmission.expectedTurn must be a non-negative integer");
  }
  if (typeof raw.requestId !== "string" || raw.requestId.length === 0) {
    throw new RuleError("BAD_ACTION", "TurnSubmission.requestId must be a non-empty string");
  }
  const actions = validateActions(raw.actions);
  return {
    expectedTurn: raw.expectedTurn,
    actions,
    requestId: raw.requestId,
    rulesVersion: raw.rulesVersion,
  };
}

function validateStanding(raw: unknown): ScoreStanding {
  if (!isRecord(raw)) {
    throw new RuleError("BAD_ACTION", "ScoreStanding must be a JSON object");
  }
  assertExactKeys(
    raw,
    ["rank", "seat", "total", "cash", "cityValue", "townLevels", "bonds", "bondPenalty", "arrears"],
    "ScoreStanding",
  );
  if (!isInt(raw.rank) || raw.rank < 1 || raw.rank > MAX_SEATS) {
    throw new RuleError("BAD_ACTION", "ScoreStanding.rank must be an integer in 1..6");
  }
  if (!isInt(raw.seat) || raw.seat < 0 || raw.seat >= MAX_SEATS) {
    throw new RuleError("BAD_ACTION", "ScoreStanding.seat must be an integer in 0..5");
  }
  if (
    !isInt(raw.total) ||
    !isInt(raw.cash) ||
    !isInt(raw.cityValue) ||
    !isInt(raw.townLevels) ||
    !isInt(raw.bonds) ||
    !isInt(raw.bondPenalty) ||
    !isInt(raw.arrears)
  ) {
    throw new RuleError("BAD_ACTION", "ScoreStanding numeric fields must be integers");
  }
  if (raw.cash < 0 || raw.cityValue < 0 || raw.townLevels < 0 || raw.bonds < 0 || raw.bonds > MAX_BONDS || raw.arrears < 0) {
    throw new RuleError("BAD_ACTION", "ScoreStanding component out of range");
  }
  if (raw.bondPenalty !== raw.bonds * 5) {
    throw new RuleError("BAD_ACTION", "ScoreStanding.bondPenalty must equal bonds * 5");
  }
  if (raw.total !== raw.cash + raw.cityValue + raw.townLevels - raw.bondPenalty - raw.arrears) {
    throw new RuleError("BAD_ACTION", "ScoreStanding.total does not match components");
  }
  return {
    rank: raw.rank,
    seat: raw.seat,
    total: raw.total,
    cash: raw.cash,
    cityValue: raw.cityValue,
    townLevels: raw.townLevels,
    bonds: raw.bonds,
    bondPenalty: raw.bondPenalty,
    arrears: raw.arrears,
  };
}

function validateSeatIndex(value: unknown, label: string): number {
  if (!isInt(value) || value < 0 || value >= MAX_SEATS) {
    throw new RuleError("BAD_ACTION", `${label} must be an integer seat ID in 0..5`);
  }
  return value;
}

export function validateEvent(raw: unknown): GameEvent {
  if (!isRecord(raw)) {
    throw new RuleError("BAD_ACTION", "Event must be a JSON object");
  }
  if (!isInt(raw.turn) || raw.turn < 0) {
    throw new RuleError("BAD_ACTION", "Event.turn must be a non-negative integer");
  }
  if (!isInt(raw.round) || raw.round < 0 || raw.round >= TOTAL_ROUNDS) {
    throw new RuleError("BAD_ACTION", "Event.round must be an integer in 0..15");
  }
  const seat = validateSeatIndex(raw.seat, "Event.seat");
  if (!isInt(raw.index) || raw.index < 0) {
    throw new RuleError("BAD_ACTION", "Event.index must be a non-negative integer");
  }
  const base = { turn: raw.turn, round: raw.round, seat, index: raw.index };

  switch (raw.type) {
    case "crewMoved": {
      assertExactKeys(
        raw,
        ["type", "turn", "round", "seat", "index", "owner", "crewId", "edgeIds", "fromNodeId", "toNodeId"],
        "crewMoved",
      );
      const owner = validateSeatIndex(raw.owner, "crewMoved.owner");
      if (!isCrewId(raw.crewId)) throw new RuleError("BAD_ACTION", "crewMoved.crewId must be 0 or 1");
      if (!Array.isArray(raw.edgeIds) || (raw.edgeIds.length !== 1 && raw.edgeIds.length !== 2)) {
        throw new RuleError("BAD_ACTION", "crewMoved.edgeIds must have length 1 or 2");
      }
      const edgeIds: EdgeId[] = [];
      for (const e of raw.edgeIds) {
        if (!isEdgeId(e)) throw new RuleError("BAD_ACTION", `Invalid edgeId in crewMoved: ${describe(e)}`);
        edgeIds.push(e);
      }
      if (!isNodeId(raw.fromNodeId) || !isNodeId(raw.toNodeId)) {
        throw new RuleError("BAD_ACTION", "crewMoved endpoints must be valid NodeIds");
      }
      return {
        ...base,
        type: "crewMoved",
        owner,
        crewId: raw.crewId,
        edgeIds,
        fromNodeId: raw.fromNodeId,
        toNodeId: raw.toNodeId,
      };
    }
    case "trackBuilt": {
      assertExactKeys(
        raw,
        ["type", "turn", "round", "seat", "index", "owner", "edgeId", "crewId", "fromNodeId", "toNodeId"],
        "trackBuilt",
      );
      const owner = validateSeatIndex(raw.owner, "trackBuilt.owner");
      if (!isEdgeId(raw.edgeId)) throw new RuleError("BAD_ACTION", "trackBuilt.edgeId must be a valid EdgeId");
      if (!isCrewId(raw.crewId)) throw new RuleError("BAD_ACTION", "trackBuilt.crewId must be 0 or 1");
      if (!isNodeId(raw.fromNodeId) || !isNodeId(raw.toNodeId)) {
        throw new RuleError("BAD_ACTION", "trackBuilt endpoints must be valid NodeIds");
      }
      return {
        ...base,
        type: "trackBuilt",
        owner,
        edgeId: raw.edgeId,
        crewId: raw.crewId,
        fromNodeId: raw.fromNodeId,
        toNodeId: raw.toNodeId,
      };
    }
    case "townDeveloped": {
      assertExactKeys(
        raw,
        ["type", "turn", "round", "seat", "index", "townId", "owner", "improvement", "previousImprovement"],
        "townDeveloped",
      );
      if (!isCityId(raw.townId)) throw new RuleError("BAD_ACTION", "townDeveloped.townId must be a valid CityId");
      const owner = validateSeatIndex(raw.owner, "townDeveloped.owner");
      if (!isImprovement(raw.improvement)) {
        throw new RuleError("BAD_ACTION", "townDeveloped.improvement is invalid");
      }
      if (raw.previousImprovement !== null && !isImprovement(raw.previousImprovement)) {
        throw new RuleError("BAD_ACTION", "townDeveloped.previousImprovement must be an Improvement or null");
      }
      return {
        ...base,
        type: "townDeveloped",
        townId: raw.townId,
        owner,
        improvement: raw.improvement,
        previousImprovement: raw.previousImprovement,
      };
    }
    case "shipmentDelivered": {
      assertExactKeys(
        raw,
        ["type", "turn", "round", "seat", "index", "shipper", "contractId", "edgeIds", "payout", "tolls"],
        "shipmentDelivered",
      );
      const shipper = validateSeatIndex(raw.shipper, "shipmentDelivered.shipper");
      if (!isContractId(raw.contractId)) {
        throw new RuleError("BAD_ACTION", "shipmentDelivered.contractId is invalid");
      }
      if (!Array.isArray(raw.edgeIds) || raw.edgeIds.length === 0) {
        throw new RuleError("BAD_ACTION", "shipmentDelivered.edgeIds must be a non-empty array");
      }
      const edgeIds: EdgeId[] = [];
      for (const e of raw.edgeIds) {
        if (!isEdgeId(e)) throw new RuleError("BAD_ACTION", `Invalid edgeId in shipmentDelivered: ${describe(e)}`);
        edgeIds.push(e);
      }
      if (!isInt(raw.payout) || raw.payout < 0) {
        throw new RuleError("BAD_ACTION", "shipmentDelivered.payout must be a non-negative integer");
      }
      if (!Array.isArray(raw.tolls)) {
        throw new RuleError("BAD_ACTION", "shipmentDelivered.tolls must be an array");
      }
      const tolls: TollPayment[] = [];
      let prevOwner = -1;
      for (const t of raw.tolls) {
        if (!isRecord(t)) throw new RuleError("BAD_ACTION", "Toll entry must be an object");
        assertExactKeys(t, ["owner", "amount"], "TollPayment");
        const owner = validateSeatIndex(t.owner, "TollPayment.owner");
        if (owner <= prevOwner) {
          throw new RuleError("BAD_ACTION", "shipmentDelivered.tolls must be strictly sorted by owner");
        }
        prevOwner = owner;
        if (!isInt(t.amount) || t.amount <= 0) {
          throw new RuleError("BAD_ACTION", "TollPayment.amount must be a positive integer");
        }
        tolls.push({ owner, amount: t.amount });
      }
      return {
        ...base,
        type: "shipmentDelivered",
        shipper,
        contractId: raw.contractId,
        edgeIds,
        payout: raw.payout,
        tolls,
      };
    }
    case "ledgerChanged": {
      assertExactKeys(
        raw,
        ["type", "turn", "round", "seat", "index", "owner", "cashDelta", "bondDelta", "arrearsDelta", "reason"],
        "ledgerChanged",
      );
      const owner = validateSeatIndex(raw.owner, "ledgerChanged.owner");
      if (!isInt(raw.cashDelta) || !isInt(raw.bondDelta) || !isInt(raw.arrearsDelta)) {
        throw new RuleError("BAD_ACTION", "ledgerChanged deltas must be integers");
      }
      if (raw.cashDelta === 0 && raw.bondDelta === 0 && raw.arrearsDelta === 0) {
        throw new RuleError("BAD_ACTION", "Zero-change ledgerChanged events must be omitted");
      }
      if (!isLedgerReason(raw.reason)) {
        throw new RuleError("BAD_ACTION", `Invalid ledgerChanged.reason: ${describe(raw.reason)}`);
      }
      return {
        ...base,
        type: "ledgerChanged",
        owner,
        cashDelta: raw.cashDelta,
        bondDelta: raw.bondDelta,
        arrearsDelta: raw.arrearsDelta,
        reason: raw.reason,
      };
    }
    case "turnEnded": {
      assertExactKeys(raw, ["type", "turn", "round", "seat", "index", "actionsUsed"], "turnEnded");
      if (!isInt(raw.actionsUsed) || raw.actionsUsed < 0 || raw.actionsUsed > ACTION_BUDGET) {
        throw new RuleError("BAD_ACTION", "turnEnded.actionsUsed must be in 0..2");
      }
      return { ...base, type: "turnEnded", actionsUsed: raw.actionsUsed };
    }
    case "roundOpened": {
      assertExactKeys(
        raw,
        [
          "type",
          "turn",
          "round",
          "seat",
          "index",
          "roundIndex",
          "year",
          "season",
          "contractIds",
          "closedEdgeIds",
          "historyCardIds",
        ],
        "roundOpened",
      );
      if (!isInt(raw.roundIndex) || raw.roundIndex < 0 || raw.roundIndex >= TOTAL_ROUNDS) {
        throw new RuleError("BAD_ACTION", "roundOpened.roundIndex must be in 0..15");
      }
      if (!isChapterYear(raw.year)) throw new RuleError("BAD_ACTION", "roundOpened.year is invalid");
      if (!isSeason(raw.season)) throw new RuleError("BAD_ACTION", "roundOpened.season is invalid");
      if (!Array.isArray(raw.contractIds)) {
        throw new RuleError("BAD_ACTION", "roundOpened.contractIds must be an array");
      }
      const contractIds: string[] = [];
      for (const cid of raw.contractIds) {
        if (!isContractId(cid)) throw new RuleError("BAD_ACTION", `Invalid contractId: ${describe(cid)}`);
        contractIds.push(cid);
      }
      if (!Array.isArray(raw.closedEdgeIds)) {
        throw new RuleError("BAD_ACTION", "roundOpened.closedEdgeIds must be an array");
      }
      const closedEdgeIds: EdgeId[] = [];
      for (const eid of raw.closedEdgeIds) {
        if (!isEdgeId(eid)) throw new RuleError("BAD_ACTION", `Invalid closedEdgeId: ${describe(eid)}`);
        closedEdgeIds.push(eid);
      }
      if (!Array.isArray(raw.historyCardIds)) {
        throw new RuleError("BAD_ACTION", "roundOpened.historyCardIds must be an array");
      }
      const historyCardIds: HistoryCardId[] = [];
      for (const hid of raw.historyCardIds) {
        if (!isHistoryCardId(hid)) throw new RuleError("BAD_ACTION", `Invalid historyCardId: ${describe(hid)}`);
        historyCardIds.push(hid);
      }
      return {
        ...base,
        type: "roundOpened",
        roundIndex: raw.roundIndex,
        year: raw.year,
        season: raw.season,
        contractIds,
        closedEdgeIds,
        historyCardIds,
      };
    }
    case "turnOpened": {
      assertExactKeys(raw, ["type", "turn", "round", "seat", "index", "nextSeat", "nextTurn"], "turnOpened");
      const nextSeat = validateSeatIndex(raw.nextSeat, "turnOpened.nextSeat");
      if (!isInt(raw.nextTurn) || raw.nextTurn < 0) {
        throw new RuleError("BAD_ACTION", "turnOpened.nextTurn must be a non-negative integer");
      }
      return { ...base, type: "turnOpened", nextSeat, nextTurn: raw.nextTurn };
    }
    case "gameEnded": {
      assertExactKeys(raw, ["type", "turn", "round", "seat", "index", "standings"], "gameEnded");
      if (!Array.isArray(raw.standings) || raw.standings.length < MIN_SEATS || raw.standings.length > MAX_SEATS) {
        throw new RuleError("BAD_ACTION", "gameEnded.standings must contain 2..6 entries");
      }
      const standings = raw.standings.map((entry) => validateStanding(entry));
      return { ...base, type: "gameEnded", standings };
    }
    default:
      throw new RuleError("BAD_ACTION", `Unknown event type: ${describe(raw.type)}`);
  }
}

export function validateSnapshot(
  raw: unknown,
  expectedRulesVersion: string = RULES_VERSION,
): GameState {
  if (!isRecord(raw)) {
    throw new RuleError("BAD_ACTION", "GameState snapshot must be a JSON object");
  }
  assertRulesVersion(raw.rulesVersion, expectedRulesVersion);
  assertExactKeys(
    raw,
    [
      "rulesVersion",
      "seatCount",
      "round",
      "slot",
      "turn",
      "year",
      "season",
      "finished",
      "seats",
      "trackOwners",
      "towns",
      "contracts",
      "closedEdgeIds",
      "historyCardIds",
    ],
    "GameState",
  );

  if (!isInt(raw.seatCount) || raw.seatCount < MIN_SEATS || raw.seatCount > MAX_SEATS) {
    throw new RuleError("BAD_ACTION", "GameState.seatCount must be an integer in 2..6");
  }
  const seatCount = raw.seatCount;

  if (!isInt(raw.round) || raw.round < 0 || raw.round >= TOTAL_ROUNDS) {
    throw new RuleError("BAD_ACTION", "GameState.round must be an integer in 0..15");
  }
  if (!isInt(raw.slot) || raw.slot < 0 || raw.slot >= seatCount) {
    throw new RuleError("BAD_ACTION", "GameState.slot must be an integer in 0..seatCount-1");
  }
  if (typeof raw.finished !== "boolean") {
    throw new RuleError("BAD_ACTION", "GameState.finished must be a boolean");
  }
  const expectedTurn = raw.finished
    ? TOTAL_ROUNDS * seatCount
    : raw.round * seatCount + raw.slot;
  if (!isInt(raw.turn) || raw.turn !== expectedTurn) {
    throw new RuleError("BAD_ACTION", `GameState.turn must be ${expectedTurn}`);
  }
  if (raw.finished && (raw.round !== TOTAL_ROUNDS - 1 || raw.slot !== seatCount - 1)) {
    throw new RuleError("BAD_ACTION", "Finished GameState must be at final round and slot");
  }

  const cal = ROUND_CALENDAR[raw.round]!;
  if (raw.year !== cal.year || raw.season !== cal.season) {
    throw new RuleError("BAD_ACTION", "GameState year/season does not match round calendar");
  }

  if (!Array.isArray(raw.seats) || raw.seats.length !== seatCount) {
    throw new RuleError("BAD_ACTION", "GameState.seats length must equal seatCount");
  }
  const seenHomes = new Set<CityId>();
  const seats: SeatState[] = raw.seats.map((entry, idx) => {
    if (!isRecord(entry)) throw new RuleError("BAD_ACTION", `Seat ${idx} must be an object`);
    assertExactKeys(entry, ["seat", "homeCityId", "cash", "bonds", "arrears", "crews"], `SeatState[${idx}]`);
    if (entry.seat !== idx) throw new RuleError("BAD_ACTION", `SeatState[${idx}].seat must equal ${idx}`);
    if (!isCityId(entry.homeCityId)) throw new RuleError("BAD_ACTION", `Invalid homeCityId for seat ${idx}`);
    if (seenHomes.has(entry.homeCityId)) {
      throw new RuleError("BAD_ACTION", `Duplicate homeCityId ${entry.homeCityId}`);
    }
    seenHomes.add(entry.homeCityId);
    if (!isInt(entry.cash) || entry.cash < 0) {
      throw new RuleError("BAD_ACTION", `Seat ${idx} cash must be a non-negative integer`);
    }
    if (!isInt(entry.bonds) || entry.bonds < 0 || entry.bonds > MAX_BONDS) {
      throw new RuleError("BAD_ACTION", `Seat ${idx} bonds must be in 0..${MAX_BONDS}`);
    }
    if (!isInt(entry.arrears) || entry.arrears < 0) {
      throw new RuleError("BAD_ACTION", `Seat ${idx} arrears must be a non-negative integer`);
    }
    if (!Array.isArray(entry.crews) || entry.crews.length !== 2) {
      throw new RuleError("BAD_ACTION", `Seat ${idx} must have exactly 2 crews`);
    }
    if (!isNodeId(entry.crews[0]) || !isNodeId(entry.crews[1])) {
      throw new RuleError("BAD_ACTION", `Seat ${idx} crew positions must be valid NodeIds`);
    }
    return {
      seat: idx,
      homeCityId: entry.homeCityId,
      cash: entry.cash,
      bonds: entry.bonds,
      arrears: entry.arrears,
      crews: [entry.crews[0], entry.crews[1]],
    };
  });

  if (!isRecord(raw.trackOwners)) {
    throw new RuleError("BAD_ACTION", "GameState.trackOwners must be an object");
  }
  assertExactKeys(raw.trackOwners, EDGE_IDS, "GameState.trackOwners");
  const trackOwners = {} as Record<EdgeId, number | null>;
  for (const edgeId of EDGE_IDS) {
    const owner = raw.trackOwners[edgeId];
    if (owner !== null && (!isInt(owner) || owner < 0 || owner >= seatCount)) {
      throw new RuleError("BAD_ACTION", `Invalid owner for edge ${edgeId}`);
    }
    trackOwners[edgeId] = owner;
  }

  if (!isRecord(raw.towns)) {
    throw new RuleError("BAD_ACTION", "GameState.towns must be an object");
  }
  assertExactKeys(raw.towns, CITY_IDS, "GameState.towns");
  const towns = {} as Record<CityId, TownState | null>;
  for (const cityId of CITY_IDS) {
    const t = raw.towns[cityId];
    if (t === null) {
      towns[cityId] = null;
    } else if (isRecord(t)) {
      assertExactKeys(t, ["owner", "improvement"], `TownState[${cityId}]`);
      if (!isInt(t.owner) || t.owner < 0 || t.owner >= seatCount) {
        throw new RuleError("BAD_ACTION", `Invalid town owner for ${cityId}`);
      }
      if (!isImprovement(t.improvement)) {
        throw new RuleError("BAD_ACTION", `Invalid town improvement for ${cityId}`);
      }
      towns[cityId] = { owner: t.owner, improvement: t.improvement };
    } else {
      throw new RuleError("BAD_ACTION", `TownState[${cityId}] must be object or null`);
    }
  }
  for (const s of seats) {
    const homeTown = towns[s.homeCityId];
    if (!homeTown || homeTown.owner !== s.seat) {
      throw new RuleError("BAD_ACTION", `Seat ${s.seat} must own its home city ${s.homeCityId}`);
    }
  }

  const hasLocalContracts = cal.season === "spring";
  const localExpected = hasLocalContracts ? LOCAL_CONTRACT_COUNT : 0;
  const expectedContractCount = localExpected + REGIONAL_CONTRACT_DRAW_COUNT;
  if (!Array.isArray(raw.contracts) || raw.contracts.length !== expectedContractCount) {
    throw new RuleError("BAD_ACTION", `GameState.contracts must have ${expectedContractCount} entries`);
  }
  const contracts: RoundContractState[] = [];
  const roundStartTurn = raw.round * seatCount;
  const maxPublishedTurn = Math.min(raw.turn, TOTAL_ROUNDS * seatCount - 1);
  const seenRegional = new Set<number>();
  for (let i = 0; i < raw.contracts.length; i++) {
    const entry = raw.contracts[i];
    if (!isRecord(entry)) throw new RuleError("BAD_ACTION", `Contract ${i} must be an object`);
    assertExactKeys(entry, ["id", "templateIndex", "fulfilled"], `RoundContractState[${i}]`);
    if (typeof entry.id !== "string") {
      throw new RuleError("BAD_ACTION", `Contract ${i} id must be a string`);
    }
    if (!isInt(entry.templateIndex) || entry.templateIndex < 0 || entry.templateIndex >= CONTRACT_TEMPLATES.length) {
      throw new RuleError("BAD_ACTION", `Invalid templateIndex for contract ${i}`);
    }
    if (typeof entry.fulfilled !== "boolean") {
      throw new RuleError("BAD_ACTION", `Contract ${i} fulfilled must be boolean`);
    }
    if (i < localExpected) {
      if (entry.templateIndex !== i) {
        throw new RuleError("BAD_ACTION", `Local contract slot ${i} must have templateIndex ${i}`);
      }
      if (entry.id !== `${roundStartTurn}~${i}`) {
        throw new RuleError("BAD_ACTION", `Local contract ID ${describe(entry.id)} does not match spring round opening turn`);
      }
    } else {
      if (entry.templateIndex < LOCAL_CONTRACT_COUNT) {
        throw new RuleError("BAD_ACTION", `Regional contract slot ${i} must have a regional templateIndex`);
      }
      if (seenRegional.has(entry.templateIndex)) {
        throw new RuleError("BAD_ACTION", `Duplicate regional contract templateIndex ${entry.templateIndex}`);
      }
      seenRegional.add(entry.templateIndex);
      const parsed = parseContractId(entry.id);
      if (
        parsed === null ||
        parsed.templateIndex !== entry.templateIndex ||
        parsed.turn > maxPublishedTurn
      ) {
        throw new RuleError("BAD_ACTION", `Regional contract ID ${describe(entry.id)} does not match turn/templateIndex`);
      }
      if (!raw.finished && entry.fulfilled) {
        throw new RuleError("BAD_ACTION", `Active regional contract ${entry.id} must be unfulfilled between turns`);
      }
    }
    contracts.push({
      id: entry.id,
      templateIndex: entry.templateIndex,
      fulfilled: entry.fulfilled,
    });
  }

  const expectedClosed: readonly EdgeId[] = cal.season === "winter" ? WINTER_CLOSED_EDGE_IDS : [];
  if (
    !Array.isArray(raw.closedEdgeIds) ||
    raw.closedEdgeIds.length !== expectedClosed.length ||
    raw.closedEdgeIds.some((id, idx) => id !== expectedClosed[idx])
  ) {
    throw new RuleError("BAD_ACTION", "GameState.closedEdgeIds does not match current season");
  }

  if (
    !Array.isArray(raw.historyCardIds) ||
    raw.historyCardIds.length !== cal.historyCardIds.length ||
    raw.historyCardIds.some((id, idx) => id !== cal.historyCardIds[idx])
  ) {
    throw new RuleError("BAD_ACTION", "GameState.historyCardIds does not match current round");
  }

  return {
    rulesVersion: raw.rulesVersion,
    seatCount,
    round: raw.round,
    slot: raw.slot,
    turn: raw.turn,
    year: cal.year,
    season: cal.season,
    finished: raw.finished,
    seats,
    trackOwners,
    towns,
    contracts,
    closedEdgeIds: [...expectedClosed],
    historyCardIds: [...cal.historyCardIds],
  };
}
