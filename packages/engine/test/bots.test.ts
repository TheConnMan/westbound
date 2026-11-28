import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  activeSeat,
  applyTurn,
  botTurn,
  createGame,
  isOver,
  score,
  validateEvent,
  validateSnapshot,
  type BotLevel,
  type GameState,
} from "../src/index.ts";

function playFullGame(seatCount: number, levels: readonly BotLevel[], baseSeed: number) {
  let state = createGame({ seatCount }, baseSeed);
  const openingState = structuredClone(state);
  const log: { seat: number; actions: ReturnType<typeof botTurn>; seed: number }[] = [];
  let maxStandardMs = 0;
  let totalStandardMs = 0;
  let standardTurns = 0;

  let turnSeed = (baseSeed ^ 0x9e3779b9) >>> 0;
  while (!isOver(state)) {
    const seat = activeSeat(state);
    assert.notEqual(seat, null);
    const level = levels[seat!]!;
    turnSeed = (Math.imul(turnSeed, 1664525) + 1013904223) >>> 0;

    const t0 = performance.now();
    const actions = botTurn(state, seat!, turnSeed, level);
    const elapsed = performance.now() - t0;
    if (level === "standard") {
      standardTurns++;
      totalStandardMs += elapsed;
      if (elapsed > maxStandardMs) maxStandardMs = elapsed;
    }

    const beforeCash = state.seats.map((s) => s.cash);
    const beforeBonds = state.seats.map((s) => s.bonds);
    const beforeArrears = state.seats.map((s) => s.arrears);

    const res = applyTurn(state, seat!, actions, turnSeed);
    log.push({ seat: seat!, actions, seed: turnSeed });

    // Validate every event and verify ledger arithmetic matches state deltas exactly.
    const cashDeltas = Array.from({ length: seatCount }, () => 0);
    const bondDeltas = Array.from({ length: seatCount }, () => 0);
    const arrearsDeltas = Array.from({ length: seatCount }, () => 0);
    for (const ev of res.events) {
      validateEvent(ev);
      if (ev.type === "ledgerChanged") {
        cashDeltas[ev.owner]! += ev.cashDelta;
        bondDeltas[ev.owner]! += ev.bondDelta;
        arrearsDeltas[ev.owner]! += ev.arrearsDelta;
      }
    }
    for (let i = 0; i < seatCount; i++) {
      assert.equal(res.state.seats[i]!.cash, beforeCash[i]! + cashDeltas[i]!);
      assert.equal(res.state.seats[i]!.bonds, beforeBonds[i]! + bondDeltas[i]!);
      assert.equal(res.state.seats[i]!.arrears, beforeArrears[i]! + arrearsDeltas[i]!);
    }

    state = res.state;
  }

  validateSnapshot(state);

  // Verify deterministic replay from opening state + stored seeds & actions.
  let replay: GameState = openingState;
  for (const entry of log) {
    replay = applyTurn(replay, entry.seat, entry.actions, entry.seed).state;
  }
  assert.deepEqual(replay, state);

  return {
    finalState: state,
    standings: score(state).standings,
    maxStandardMs,
    avgStandardMs: standardTurns > 0 ? totalStandardMs / standardTurns : 0,
  };
}

describe("Package 4: bots", () => {
  it("returns empty actions when inactive or finished, and handles unknown level gracefully", () => {
    const state = createGame({ seatCount: 3 }, 1869);
    assert.deepEqual(botTurn(state, 1, 42, "standard"), []);
    assert.deepEqual(botTurn(state, 2, 42, "easy"), []);
    assert.deepEqual(botTurn(state, -1, 42, "standard"), []);

    const fromUnknown = botTurn(state, 0, 42, "custom_unknown");
    const fromStandard = botTurn(state, 0, 42, "standard");
    assert.deepEqual(fromUnknown, fromStandard);

    // Play to completion and verify botTurn returns [] on finished state.
    const finished = playFullGame(2, ["easy", "easy"], 777).finalState;
    assert.equal(isOver(finished), true);
    assert.deepEqual(botTurn(finished, 0, 1, "standard"), []);
    assert.deepEqual(botTurn(finished, 1, 1, "easy"), []);
  });

  it("is deterministic for a given seed for both easy and standard levels", () => {
    for (const level of ["easy", "standard"] as const) {
      const state = createGame({ seatCount: 4 }, 2026);
      const a = botTurn(state, 0, 9999, level);
      const b = botTurn(state, 0, 9999, level);
      assert.deepEqual(a, b);

      // Advance several turns and check determinism mid-game.
      let mid = state;
      for (let i = 0; i < 10; i++) {
        const s = activeSeat(mid)!;
        mid = applyTurn(mid, s, botTurn(mid, s, 500 + i, level), 500 + i).state;
      }
      const seat = activeSeat(mid)!;
      assert.deepEqual(botTurn(mid, seat, 123456, level), botTurn(mid, seat, 123456, level));
    }
  });

  it("plays legal, ledger-consistent, replay-identical games across 2 to 6 seats within speed budget", () => {
    const configs: { seatCount: number; levels: BotLevel[]; seed: number }[] = [
      { seatCount: 2, levels: ["standard", "easy"], seed: 101 },
      { seatCount: 3, levels: ["easy", "standard", "standard"], seed: 202 },
      { seatCount: 4, levels: ["standard", "easy", "standard", "easy"], seed: 303 },
      { seatCount: 5, levels: ["standard", "standard", "easy", "standard", "easy"], seed: 404 },
      { seatCount: 6, levels: ["standard", "standard", "standard", "standard", "standard", "standard"], seed: 505 },
    ];

    let worstMaxMs = 0;
    for (const cfg of configs) {
      const result = playFullGame(cfg.seatCount, cfg.levels, cfg.seed);
      if (result.maxStandardMs > worstMaxMs) worstMaxMs = result.maxStandardMs;
      assert.ok(
        result.avgStandardMs < 20,
        `Expected standard avg < 20 ms, got ${result.avgStandardMs.toFixed(2)} ms`,
      );
      assert.ok(
        // Wall-clock max is noisy on a loaded host (GC, other processes); the average is the real budget.
        result.maxStandardMs < 250,
        `Expected standard max < 250 ms, got ${result.maxStandardMs.toFixed(2)} ms`,
      );
    }
  });

  it("standard bot outperforms easy bot in mirrored head-to-head matches", () => {
    let standardPairWins = 0;
    let standardTotalScore = 0;
    let easyTotalScore = 0;
    const pairs = 12;

    for (let i = 0; i < pairs; i++) {
      const seed = 3000 + i;
      const runA = playFullGame(2, ["standard", "easy"], seed);
      const runB = playFullGame(2, ["easy", "standard"], seed);

      const stdA = runA.standings.find((s) => s.seat === 0)!.total;
      const easyA = runA.standings.find((s) => s.seat === 1)!.total;
      const easyB = runB.standings.find((s) => s.seat === 0)!.total;
      const stdB = runB.standings.find((s) => s.seat === 1)!.total;

      const stdPair = stdA + stdB;
      const easyPair = easyA + easyB;
      standardTotalScore += stdPair;
      easyTotalScore += easyPair;
      if (stdPair > easyPair) standardPairWins++;
    }

    assert.ok(
      standardTotalScore > easyTotalScore,
      `Expected standard total score (${standardTotalScore}) > easy (${easyTotalScore})`,
    );
    assert.ok(
      standardPairWins >= Math.ceil(pairs * 0.75),
      `Expected standard to win at least 75% of mirrored pairs, won ${standardPairWins}/${pairs}`,
    );
  });
});
