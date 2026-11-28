import type { GameRules, Json, Notice } from "./ports";

export type GameStatus = "waiting" | "active" | "completed";

export interface Seat {
  seat: number;
  kind: "human" | "ai";
  userId: string | null;
  aiLevel: string | null;
  status: "active" | "dropped";
  missedTurns: number;
  reclaimPending: boolean;
}

export interface Match {
  id: string;
  title: string;
  hostId: string;
  seats: Seat[];
  status: GameStatus;
  inviteHash: string | null;
  config: Json;
  seed: string;
  rulesVersion: string;
  state: Json;
  scores: Json;
  turn: number;
  deadline: number | null;
  reminded: boolean;
  notice: Notice | null;
  timing: Timing;
  revision: number;
  lastActivity: number;
  createdAt: number;
}

export type SeedProvider = (turn: number) => number;

export interface Timing {
  turnMs: number;
  reminderLeadMs: number;
  maxMisses: number;
}

export interface TurnRecord {
  turn: number;
  round: number;
  seat: number;
  kind: "human" | "ai" | "timeout";
  actions: Json[];
  seed: number;
  events: Json[];
  completedAt: number;
}

export interface Snapshot {
  turn: number;
  state: Json;
}

export interface Changes {
  turns: TurnRecord[];
  snapshots: Snapshot[];
}

export class GameError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const DEFAULT_AI = "standard";

export function createLobby(options: Pick<Match, "id" | "title" | "hostId" | "seed" | "config" | "rulesVersion" | "timing" | "inviteHash">,
  seatCount: number, aiSeats: Map<number, string>, now: number): Match {
  const seats: Seat[] = Array.from({ length: seatCount }, (_, seat) => {
    const aiLevel = aiSeats.get(seat) ?? null;
    return {
      seat, kind: aiLevel === null ? "human" : "ai", userId: seat === 0 ? options.hostId : null,
      aiLevel, status: "active", missedTurns: 0, reclaimPending: false,
    };
  });
  return {
    ...options, seats, status: "waiting", state: null, scores: null, turn: 0,
    deadline: null, reminded: false, notice: null, revision: 0, lastActivity: now, createdAt: now,
  };
}

export function openSeats(match: Match): Seat[] {
  return match.seats.filter((seat) => seat.kind === "human" && seat.userId === null);
}

export function assertLobbyLink(match: Match, hash: string): void {
  if (match.status !== "waiting" || match.inviteHash !== hash || openSeats(match).length === 0) {
    throw new GameError("lobby_closed", "This lobby link is no longer available");
  }
}

export function claimSeat(match: Match, userId: string, hash: string): void {
  assertLobbyLink(match, hash);
  if (match.seats.some((seat) => seat.userId === userId)) {
    throw new GameError("already_seated", "You already have a seat");
  }
  openSeats(match)[0].userId = userId;
}

function requireHostLobby(match: Match, userId: string): void {
  if (userId !== match.hostId) throw new GameError("host_required", "Only the host can do this");
  if (match.status !== "waiting") throw new GameError("lobby_closed", "The lobby is closed");
}

export function setLobbyLink(match: Match, userId: string, hash: string | null): void {
  requireHostLobby(match, userId);
  match.inviteHash = hash;
}

export function hostStart(match: Match, userId: string, fillWithAi: boolean, level: string): void {
  requireHostLobby(match, userId);
  const vacant = openSeats(match);
  if (vacant.length && !fillWithAi) throw new GameError("seats_open", "Fill the open seats before starting");
  for (const seat of vacant) {
    seat.kind = "ai";
    seat.aiLevel = level;
  }
}

export function startIfFull(match: Match, rules: GameRules, changes: Changes, seedFor: SeedProvider): void {
  if (match.status !== "waiting" || openSeats(match).length > 0) return;
  match.state = rules.createGame(match.config, seedFor(0));
  changes.snapshots.push({ turn: 0, state: match.state });
  match.inviteHash = null;
  if (rules.isOver(match.state)) {
    finishGame(match, rules);
    return;
  }
  match.status = "active";
  match.turn = 1;
}

export function roundOf(match: Match): number {
  return Math.floor((match.turn - 1) / match.seats.length) + 1;
}

export function currentSeat(match: Match): Seat | null {
  if (match.status !== "active") return null;
  // Seats strictly alternate in seat order every round, matching the engine's active seat.
  return match.seats[(match.turn - 1) % match.seats.length];
}

function finishGame(match: Match, rules: GameRules): void {
  match.status = "completed";
  match.scores = rules.score(match.state);
}

function completeTurn(match: Match, rules: GameRules, changes: Changes, seat: Seat,
  kind: TurnRecord["kind"], actions: Json[], now: number, seedFor: SeedProvider): void {
  const seed = seedFor(match.turn);
  const { state, events } = rules.applyTurn(match.state, seat.seat, actions, seed);
  changes.turns.push({
    turn: match.turn, round: roundOf(match), seat: seat.seat, kind, actions, seed, events, completedAt: now,
  });
  changes.snapshots.push({ turn: match.turn, state });
  match.state = state;
  match.deadline = null;
  match.reminded = false;
  match.notice = null;
  match.turn++;
  if (rules.isOver(state)) finishGame(match, rules);
}

export function submitTurn(match: Match, rules: GameRules, changes: Changes, seat: Seat,
  expectedTurn: number, actions: Json[], now: number, seedFor: SeedProvider): void {
  if (match.turn !== expectedTurn) throw new GameError("stale_turn", "The game advanced; refresh and try again");
  const current = currentSeat(match);
  if (!current) throw new GameError("game_inactive", "This game is not active");
  if (current !== seat || seat.kind !== "human") throw new GameError("out_of_turn", "It is not your turn");
  if (match.deadline === null || now >= match.deadline) throw new GameError("deadline_elapsed", "The turn deadline passed");
  completeTurn(match, rules, changes, seat, "human", actions, now, seedFor);
  seat.missedTurns = 0;
}

export function queueReclaim(match: Match, seat: Seat): void {
  if (match.status !== "active" || seat.status !== "dropped") {
    throw new GameError("seat_not_dropped", "This seat is not eligible for reclaim");
  }
  seat.reclaimPending = true;
}

export function advanceClock(match: Match, rules: GameRules, changes: Changes, now: number, seedFor: SeedProvider): boolean {
  const seat = currentSeat(match);
  if (!seat || match.deadline === null) return false;
  if (now >= match.deadline) {
    completeTurn(match, rules, changes, seat, "timeout", [], now, seedFor);
    seat.missedTurns++;
    if (seat.missedTurns >= match.timing.maxMisses) {
      seat.kind = "ai";
      seat.aiLevel = DEFAULT_AI;
      seat.status = "dropped";
    }
    return true;
  }
  if (!match.reminded && now >= match.deadline - match.timing.reminderLeadMs) {
    match.reminded = true;
    match.notice = { userId: seat.userId!, kind: "deadline_soon", turn: match.turn, deadline: match.deadline };
    return true;
  }
  return false;
}

export function advanceBots(match: Match, rules: GameRules, changes: Changes, now: number, seedFor: SeedProvider): boolean {
  let changed = false;
  // Bound each batch so an all-AI game can continue in a fresh alarm invocation.
  for (let i = 0; i < 24; i++) {
    const seat = currentSeat(match);
    if (!seat || match.deadline !== null) return changed;
    if (seat.reclaimPending) {
      seat.kind = "human";
      seat.aiLevel = null;
      seat.status = "active";
      seat.missedTurns = 0;
      seat.reclaimPending = false;
    }
    if (seat.kind === "human") {
      match.deadline = now + match.timing.turnMs;
      match.notice = { userId: seat.userId!, kind: "your_turn", turn: match.turn, deadline: match.deadline };
      return true;
    }
    // A bot or engine disagreement must never wedge the game: fall back to a pass, which every adapter accepts.
    try {
      const actions = rules.botTurn(match.state, seat.seat, seedFor(match.turn), seat.aiLevel!);
      completeTurn(match, rules, changes, seat, "ai", actions, now, seedFor);
    } catch (error) {
      console.error(`bot turn ${match.turn} for seat ${seat.seat} failed, passing instead`, error);
      completeTurn(match, rules, changes, seat, "ai", [], now, seedFor);
    }
    changed = true;
  }
  return changed;
}
