import { EDGE_BY_ID, TOTAL_ROUNDS, type EdgeId, type NodeId } from "../map-data.ts";
import { activeSeat, legalActions, previewTurn } from "../engine.ts";
import { XorShift32 } from "../rng.ts";
import { MAX_BONDS, type Action, type GameState, type MoveAction, type PreviewResult } from "../types.ts";
import { evaluateState, scoreMoveDestination, type BotLevel } from "./evaluate.ts";
import { ALL_PAIRS_DIST, SIBLING_EDGE, WINTER_PAIRS_DIST } from "./precomputed.ts";

function normalizeLevel(level: string): BotLevel {
  return level === "easy" ? "easy" : "standard";
}

function moveDestination(startNode: NodeId, edgePath: readonly EdgeId[]): NodeId {
  let node = startNode;
  for (let i = 0; i < edgePath.length; i++) {
    const [a, b] = EDGE_BY_ID[edgePath[i]!].endpoints;
    node = a === node ? b : a;
  }
  return node;
}

/**
 * Deduplicate actions that produce identical board states:
 * - Move actions with the same `(crewId, destinationNode)` keep the first canonical path.
 * - Build actions on double-track corridors where both lanes are unowned keep lane 1 (`#1`).
 */
function deduplicateActions(state: GameState, seat: number, actions: readonly Action[]): Action[] {
  const seatState = state.seats[seat]!;
  const seenMoves = new Set<string>();
  const result: Action[] = [];

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]!;
    if (action.type === "move") {
      const dest = moveDestination(seatState.crews[action.crewId], action.edgePath);
      const key = `${action.crewId}:${dest}`;
      if (seenMoves.has(key)) continue;
      seenMoves.add(key);
      result.push(action);
      continue;
    }

    if (action.type === "build") {
      const edge = EDGE_BY_ID[action.edgeId];
      if (edge.lane === 2) {
        const sib = SIBLING_EDGE[action.edgeId];
        if (sib !== null && state.trackOwners[sib] === null) {
          continue;
        }
      }
      result.push(action);
      continue;
    }

    result.push(action);
  }

  return result;
}

/**
 * Keep all non-move actions plus up to `maxMovesPerCrew` highest-potential moves per crew.
 */
function pruneCandidateActions(
  state: GameState,
  seat: number,
  actions: readonly Action[],
  maxMovesPerCrew: number,
  isStandard: boolean,
  forbidReturnTo?: readonly [NodeId, NodeId],
): Action[] {
  const seatState = state.seats[seat]!;
  const roundsLeft = TOTAL_ROUNDS - 1 - state.round;
  const distTable = state.season === "winter" ? WINTER_PAIRS_DIST : ALL_PAIRS_DIST;

  const nonMoves: Action[] = [];
  const movesByCrew: [
    { action: MoveAction; score: number }[],
    { action: MoveAction; score: number }[],
  ] = [[], []];

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]!;
    if (action.type !== "move") {
      nonMoves.push(action);
      continue;
    }
    if (maxMovesPerCrew <= 0) continue;
    const dest = moveDestination(seatState.crews[action.crewId], action.edgePath);
    if (forbidReturnTo !== undefined && dest === forbidReturnTo[action.crewId]) {
      continue;
    }
    const posScore = scoreMoveDestination(
      state,
      seat,
      dest,
      Math.max(roundsLeft, 1),
      distTable,
      isStandard,
    );
    const otherCrewNode = seatState.crews[action.crewId === 0 ? 1 : 0];
    const sepBonus = dest !== otherCrewNode ? 0.15 : 0;
    movesByCrew[action.crewId].push({ action, score: posScore + sepBonus });
  }

  const kept: Action[] = nonMoves;
  for (let c = 0; c < 2; c++) {
    const crewMoves = movesByCrew[c]!;
    crewMoves.sort((a, b) => b.score - a.score);
    const limit = Math.min(crewMoves.length, maxMovesPerCrew);
    for (let i = 0; i < limit; i++) {
      kept.push(crewMoves[i]!.action);
    }
  }
  return kept;
}

function tinyNoise(rng: XorShift32, magnitude: number): number {
  return ((rng.nextUint32() % 1000) / 1000) * magnitude;
}

/**
 * Easy bot: greedy over one action at a time.
 */
function easyBotTurn(state: GameState, seat: number, rng: XorShift32): Action[] {
  const firstLegal = deduplicateActions(state, seat, legalActions(state, seat));
  if (firstLegal.length === 0) return [];

  const roundsLeft = TOTAL_ROUNDS - 1 - state.round;
  const firstCandidates = pruneCandidateActions(state, seat, firstLegal, roundsLeft > 0 ? 3 : 0, false);

  const passScore = evaluateState(state, seat, "easy") + tinyNoise(rng, 0.25);
  let best1Score = passScore;
  let best1Action: Action | null = null;
  let best1Preview: PreviewResult | null = null;

  for (let i = 0; i < firstCandidates.length; i++) {
    const action = firstCandidates[i]!;
    const preview = previewTurn(state, seat, [action]);
    const score = evaluateState(preview.state, seat, "easy") + tinyNoise(rng, 0.25);
    if (score > best1Score) {
      best1Score = score;
      best1Action = action;
      best1Preview = preview;
    }
  }

  if (best1Action === null || best1Preview === null || best1Preview.remainingPoints <= 0) {
    return [];
  }

  const secondLegal = deduplicateActions(best1Preview.state, seat, best1Preview.legalActions);
  if (secondLegal.length === 0) return [best1Action];

  const secondCandidates = pruneCandidateActions(
    best1Preview.state,
    seat,
    secondLegal,
    roundsLeft > 0 ? 2 : 0,
    false,
    state.seats[seat]!.crews,
  );

  let best2Score = best1Score;
  let best2Action: Action | null = null;

  for (let i = 0; i < secondCandidates.length; i++) {
    const action2 = secondCandidates[i]!;
    if (
      (best1Action.type === "issueBond" && action2.type === "repayBond") ||
      (best1Action.type === "repayBond" && action2.type === "issueBond")
    ) {
      continue;
    }
    const preview2 = previewTurn(state, seat, [best1Action, action2]);
    const score2 = evaluateState(preview2.state, seat, "easy") + tinyNoise(rng, 0.25);
    if (score2 > best2Score) {
      best2Score = score2;
      best2Action = action2;
    }
  }

  return best2Action === null ? [best1Action] : [best1Action, best2Action];
}

interface Depth1Entry {
  action: Action;
  preview: PreviewResult;
  score: number;
}

/**
 * Standard bot: bounded search over legal two-action drafts using previewTurn.
 */
function standardBotTurn(state: GameState, seat: number, rng: XorShift32): Action[] {
  const firstLegal = deduplicateActions(state, seat, legalActions(state, seat));
  if (firstLegal.length === 0) return [];

  const seatState = state.seats[seat]!;
  const roundsLeft = TOTAL_ROUNDS - 1 - state.round;
  const firstCandidates = pruneCandidateActions(
    state,
    seat,
    firstLegal,
    roundsLeft > 0 ? 2 : 1,
    true,
  );

  let bestDraft: Action[] = [];
  let bestScore = evaluateState(state, seat, "standard") + tinyNoise(rng, 0.02);

  const depth1: Depth1Entry[] = [];
  let bondEntry: Depth1Entry | null = null;
  let repayEntry: Depth1Entry | null = null;
  let bestBuildEntry: Depth1Entry | null = null;
  let bestMoveEntry: Depth1Entry | null = null;
  let bestShipEntry: Depth1Entry | null = null;

  for (let i = 0; i < firstCandidates.length; i++) {
    const action = firstCandidates[i]!;
    const preview = previewTurn(state, seat, [action]);
    const score = evaluateState(preview.state, seat, "standard") + tinyNoise(rng, 0.02);
    if (score > bestScore) {
      bestScore = score;
      bestDraft = [action];
    }
    const entry: Depth1Entry = { action, preview, score };
    depth1.push(entry);

    if (action.type === "issueBond") {
      bondEntry = entry;
    } else if (action.type === "repayBond") {
      repayEntry = entry;
    } else if (action.type === "build") {
      if (bestBuildEntry === null || score > bestBuildEntry.score) {
        bestBuildEntry = entry;
      }
    } else if (action.type === "move") {
      if (bestMoveEntry === null || score > bestMoveEntry.score) {
        bestMoveEntry = entry;
      }
    } else if (action.type === "ship") {
      if (bestShipEntry === null || score > bestShipEntry.score) {
        bestShipEntry = entry;
      }
    }
  }

  depth1.sort((a, b) => b.score - a.score);
  const beamLimit = 4;
  const beam: Depth1Entry[] = depth1.slice(0, beamLimit);

  const addToBeam = (entry: Depth1Entry | null): void => {
    if (entry !== null && !beam.includes(entry)) {
      beam.push(entry);
    }
  };
  if (seatState.cash < 10 && seatState.bonds < MAX_BONDS && roundsLeft > 0) {
    addToBeam(bondEntry);
  }
  addToBeam(repayEntry);
  addToBeam(bestBuildEntry);
  addToBeam(bestMoveEntry);
  addToBeam(bestShipEntry);

  const originalCrews = seatState.crews;

  for (let b = 0; b < beam.length; b++) {
    const d1 = beam[b]!;
    if (d1.preview.remainingPoints <= 0) continue;
    const secondLegal = deduplicateActions(d1.preview.state, seat, d1.preview.legalActions);
    if (secondLegal.length === 0) continue;

    const secondCandidates = pruneCandidateActions(
      d1.preview.state,
      seat,
      secondLegal,
      roundsLeft > 0 ? 1 : 0,
      true,
      originalCrews,
    );

    for (let j = 0; j < secondCandidates.length; j++) {
      const action2 = secondCandidates[j]!;
      if (
        (d1.action.type === "issueBond" && action2.type === "repayBond") ||
        (d1.action.type === "repayBond" && action2.type === "issueBond")
      ) {
        continue;
      }
      if (roundsLeft <= 0 && action2.type === "issueBond") {
        continue;
      }

      const preview2 = previewTurn(state, seat, [d1.action, action2]);
      const score2 = evaluateState(preview2.state, seat, "standard") + tinyNoise(rng, 0.02);
      if (score2 > bestScore) {
        bestScore = score2;
        bestDraft = [d1.action, action2];
      }
    }
  }

  return bestDraft;
}

/**
 * Compute a legal, deterministic action list for `seat` at the given bot level.
 * Levels: "easy" (greedy over one action at a time) and "standard" (bounded
 * search over legal two-action drafts using previewTurn). Unknown levels default
 * to "standard".
 */
export function botTurn(
  state: GameState,
  seat: number,
  seed: number,
  level: BotLevel | string = "standard",
): Action[] {
  if (state.finished || !Number.isInteger(seat) || seat !== activeSeat(state)) {
    return [];
  }
  const rng = new XorShift32(seed);
  const resolvedLevel = normalizeLevel(level);
  if (resolvedLevel === "easy") {
    return easyBotTurn(state, seat, rng);
  }
  return standardBotTurn(state, seat, rng);
}
