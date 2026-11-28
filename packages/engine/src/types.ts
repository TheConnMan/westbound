import type {
  ChapterYear,
  CityId,
  EdgeId,
  HistoryCardId,
  NodeId,
  Season,
} from "./map-data.ts";

export const RULES_VERSION = "westbound-v1";

export const MIN_SEATS = 2;
export const MAX_SEATS = 6;
export const ACTION_BUDGET = 2;
export const STARTING_CASH = 20;
export const MAX_BONDS = 6;
export const BOND_AMOUNT = 5;

export const IMPROVEMENTS = ["office", "depot", "grain_elevator", "freight_yard"] as const;
export type Improvement = (typeof IMPROVEMENTS)[number];

export const LEDGER_REASONS = [
  "build",
  "rightOfWay",
  "develop",
  "toll",
  "shipment",
  "issueBond",
  "repayBond",
  "rent",
  "interest",
] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];

export const EVENT_TYPES = [
  "crewMoved",
  "trackBuilt",
  "townDeveloped",
  "shipmentDelivered",
  "ledgerChanged",
  "turnEnded",
  "roundOpened",
  "turnOpened",
  "gameEnded",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const RULE_ERROR_CODES = [
  "GAME_OVER",
  "WRONG_SEAT",
  "BAD_ACTION",
  "ACTION_LIMIT",
  "ILLEGAL_ACTION",
  "VERSION_MISMATCH",
] as const;
export type RuleErrorCode = (typeof RULE_ERROR_CODES)[number];

export class RuleError extends Error {
  readonly code: RuleErrorCode;

  constructor(code: RuleErrorCode, message: string) {
    super(message);
    this.name = "RuleError";
    this.code = code;
  }
}

export type CrewId = 0 | 1;

export interface MoveAction {
  type: "move";
  crewId: CrewId;
  edgePath: [EdgeId] | [EdgeId, EdgeId];
}

export interface BuildAction {
  type: "build";
  crewId: CrewId;
  edgeId: EdgeId;
}

export interface DevelopAction {
  type: "develop";
  townId: CityId;
  improvement: Improvement;
}

export interface ShipAction {
  type: "ship";
  contractId: string;
}

export interface IssueBondAction {
  type: "issueBond";
}

export interface RepayBondAction {
  type: "repayBond";
}

export type Action =
  | MoveAction
  | BuildAction
  | DevelopAction
  | ShipAction
  | IssueBondAction
  | RepayBondAction;

export interface TurnSubmission {
  expectedTurn: number;
  actions: Action[];
  requestId: string;
  rulesVersion: string;
}

export interface TollPayment {
  owner: number;
  amount: number;
}

export interface ScoreStanding {
  rank: number;
  seat: number;
  total: number;
  cash: number;
  cityValue: number;
  townLevels: number;
  bonds: number;
  bondPenalty: number;
  arrears: number;
}

export interface ScoreResult {
  standings: ScoreStanding[];
}

export interface EventEnvelope {
  type: EventType;
  turn: number;
  round: number;
  seat: number;
  index: number;
}

export interface CrewMovedEvent extends EventEnvelope {
  type: "crewMoved";
  owner: number;
  crewId: CrewId;
  edgeIds: EdgeId[];
  fromNodeId: NodeId;
  toNodeId: NodeId;
}

export interface TrackBuiltEvent extends EventEnvelope {
  type: "trackBuilt";
  owner: number;
  edgeId: EdgeId;
  crewId: CrewId;
  fromNodeId: NodeId;
  toNodeId: NodeId;
}

export interface TownDevelopedEvent extends EventEnvelope {
  type: "townDeveloped";
  townId: CityId;
  owner: number;
  improvement: Improvement;
  previousImprovement: Improvement | null;
}

export interface ShipmentDeliveredEvent extends EventEnvelope {
  type: "shipmentDelivered";
  shipper: number;
  contractId: string;
  edgeIds: EdgeId[];
  payout: number;
  tolls: TollPayment[];
}

export interface LedgerChangedEvent extends EventEnvelope {
  type: "ledgerChanged";
  owner: number;
  cashDelta: number;
  bondDelta: number;
  arrearsDelta: number;
  reason: LedgerReason;
}

export interface TurnEndedEvent extends EventEnvelope {
  type: "turnEnded";
  actionsUsed: number;
}

export interface RoundOpenedEvent extends EventEnvelope {
  type: "roundOpened";
  roundIndex: number;
  year: ChapterYear;
  season: Season;
  contractIds: string[];
  closedEdgeIds: EdgeId[];
  historyCardIds: HistoryCardId[];
}

export interface TurnOpenedEvent extends EventEnvelope {
  type: "turnOpened";
  nextSeat: number;
  nextTurn: number;
}

export interface GameEndedEvent extends EventEnvelope {
  type: "gameEnded";
  standings: ScoreStanding[];
}

export type GameEvent =
  | CrewMovedEvent
  | TrackBuiltEvent
  | TownDevelopedEvent
  | ShipmentDeliveredEvent
  | LedgerChangedEvent
  | TurnEndedEvent
  | RoundOpenedEvent
  | TurnOpenedEvent
  | GameEndedEvent;

export interface SeatState {
  seat: number;
  homeCityId: CityId;
  cash: number;
  bonds: number;
  arrears: number;
  crews: [NodeId, NodeId];
}

export interface TownState {
  owner: number;
  improvement: Improvement;
}

export interface RoundContractState {
  id: string;
  templateIndex: number;
  fulfilled: boolean;
}

export interface GameState {
  rulesVersion: string;
  seatCount: number;
  round: number;
  slot: number;
  turn: number;
  year: ChapterYear;
  season: Season;
  finished: boolean;
  seats: SeatState[];
  trackOwners: Record<EdgeId, number | null>;
  towns: Record<CityId, TownState | null>;
  contracts: RoundContractState[];
  closedEdgeIds: EdgeId[];
  historyCardIds: HistoryCardId[];
}

export interface GameConfig {
  seatCount: number;
}

export interface TurnResult {
  state: GameState;
  events: GameEvent[];
}

export interface PreviewResult {
  state: GameState;
  remainingPoints: number;
  legalActions: Action[];
  events: GameEvent[];
}
