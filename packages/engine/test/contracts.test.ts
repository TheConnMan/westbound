import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EDGE_IDS,
  RULES_VERSION,
  RuleError,
  activeSeat,
  applyTurn,
  assertRulesVersion,
  createGame,
  isCityId,
  isContractId,
  isEdgeId,
  isHistoryCardId,
  isNodeId,
  isRegionId,
  legalActions,
  previewTurn,
  score,
  validateAction,
  validateActions,
  validateEvent,
  validateSnapshot,
  validateTurnSubmission,
  type Action,
  type GameEvent,
  type TurnSubmission,
} from "../src/index.ts";

function roundTrip<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value));
}

describe("Package 1: engine and sync contracts", () => {
  it("exports RULES_VERSION and validates map IDs", () => {
    assert.equal(typeof RULES_VERSION, "string");
    assert.ok(RULES_VERSION.length > 0);

    assert.equal(isRegionId("plains"), true);
    assert.equal(isRegionId("atlantis"), false);
    assert.equal(isCityId("omaha"), true);
    assert.equal(isCityId("sherman_summit"), false);
    assert.equal(isNodeId("sherman_summit"), true);
    assert.equal(isNodeId("nowhere"), false);
    assert.equal(isEdgeId("north_platte~omaha#1"), true);
    assert.equal(isEdgeId("omaha~north_platte#1"), false);
    assert.equal(isHistoryCardId("promontory"), true);
    assert.equal(isHistoryCardId("unknown_card"), false);
    assert.equal(isContractId("0~0"), true);
    assert.equal(isContractId("15~21"), true);
    assert.equal(isContractId("16~0"), false);
    assert.equal(isContractId("0~22"), false);
    assert.equal(isContractId("00~0"), false);
  });

  it("round-trips every action type through JSON and rejects malformed actions", () => {
    const actions: Action[] = [
      { type: "move", crewId: 0, edgePath: ["north_platte~omaha#1"] },
      { type: "move", crewId: 1, edgePath: ["north_platte~omaha#1", "cheyenne~north_platte#1"] },
      { type: "build", crewId: 0, edgeId: "cheyenne~north_platte#2" },
      { type: "develop", townId: "omaha", improvement: "depot" },
      { type: "ship", contractId: "0~0" },
      { type: "issueBond" },
      { type: "repayBond" },
    ];

    for (const action of actions) {
      const validated = validateAction(roundTrip(action));
      assert.deepEqual(validated, action);
    }

    assert.throws(() => validateAction(null), (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION");
    assert.throws(
      () => validateAction({ type: "move", crewId: 2, edgePath: ["north_platte~omaha#1"] }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
    assert.throws(
      () => validateAction({ type: "move", crewId: 0, edgePath: [] }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
    assert.throws(
      () => validateAction({ type: "develop", townId: "sherman_summit", improvement: "office" }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
    assert.throws(
      () => validateAction({ type: "issueBond", extra: true }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
    assert.throws(
      () => validateAction({ type: "teleport" }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
  });

  it("round-trips TurnSubmission and rejects bad version, excess actions, or bad metadata", () => {
    const submission: TurnSubmission = {
      expectedTurn: 4,
      actions: [
        { type: "issueBond" },
        { type: "develop", townId: "omaha", improvement: "depot" },
      ],
      requestId: "req-abc-123",
      rulesVersion: RULES_VERSION,
    };

    const validated = validateTurnSubmission(roundTrip(submission));
    assert.deepEqual(validated, submission);

    // Version rejection
    assert.throws(
      () => assertRulesVersion("westbound-v999"),
      (err: unknown) => err instanceof RuleError && err.code === "VERSION_MISMATCH",
    );
    assert.throws(
      () => validateTurnSubmission({ ...submission, rulesVersion: "westbound-v0" }),
      (err: unknown) => err instanceof RuleError && err.code === "VERSION_MISMATCH",
    );

    // Action budget exceeded
    assert.throws(
      () =>
        validateTurnSubmission({
          ...submission,
          actions: [{ type: "issueBond" }, { type: "issueBond" }, { type: "issueBond" }],
        }),
      (err: unknown) => err instanceof RuleError && err.code === "ACTION_LIMIT",
    );

    // Empty requestId or negative turn
    assert.throws(
      () => validateTurnSubmission({ ...submission, requestId: "" }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
    assert.throws(
      () => validateTurnSubmission({ ...submission, expectedTurn: -1 }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
  });

  it("round-trips every Replay Event type through JSON and validates invariants", () => {
    const sampleState = createGame({ seatCount: 3 }, 42);
    const { standings } = score(sampleState);

    const events: GameEvent[] = [
      {
        type: "crewMoved",
        turn: 0,
        round: 0,
        seat: 0,
        index: 0,
        owner: 0,
        crewId: 0,
        edgeIds: ["north_platte~omaha#1"],
        fromNodeId: "omaha",
        toNodeId: "north_platte",
      },
      {
        type: "trackBuilt",
        turn: 0,
        round: 0,
        seat: 0,
        index: 1,
        owner: 0,
        edgeId: "cheyenne~north_platte#1",
        crewId: 0,
        fromNodeId: "north_platte",
        toNodeId: "cheyenne",
      },
      {
        type: "townDeveloped",
        turn: 0,
        round: 0,
        seat: 0,
        index: 2,
        townId: "omaha",
        owner: 0,
        improvement: "depot",
        previousImprovement: "office",
      },
      {
        type: "shipmentDelivered",
        turn: 0,
        round: 0,
        seat: 0,
        index: 3,
        shipper: 0,
        contractId: "0~0",
        edgeIds: ["north_platte~omaha#1"],
        payout: 2,
        tolls: [{ owner: 1, amount: 1 }],
      },
      {
        type: "ledgerChanged",
        turn: 0,
        round: 0,
        seat: 0,
        index: 4,
        owner: 0,
        cashDelta: -2,
        bondDelta: 0,
        arrearsDelta: 0,
        reason: "build",
      },
      {
        type: "turnEnded",
        turn: 0,
        round: 0,
        seat: 0,
        index: 5,
        actionsUsed: 2,
      },
      {
        type: "roundOpened",
        turn: 2,
        round: 0,
        seat: 2,
        index: 1,
        roundIndex: 1,
        year: 1867,
        season: "summer",
        contractIds: ["1~0", "1~1", "1~2", "1~3", "1~4", "1~5", "1~6", "1~8", "1~12"],
        closedEdgeIds: [],
        historyCardIds: ["chinese_workers_strike"],
      },
      {
        type: "turnOpened",
        turn: 0,
        round: 0,
        seat: 0,
        index: 6,
        nextSeat: 1,
        nextTurn: 1,
      },
      {
        type: "gameEnded",
        turn: 47,
        round: 15,
        seat: 2,
        index: 1,
        standings,
      },
    ];

    for (const event of events) {
      const validated = validateEvent(roundTrip(event));
      assert.deepEqual(validated, event);
    }

    // Zero-change ledger event must be rejected
    assert.throws(
      () =>
        validateEvent({
          type: "ledgerChanged",
          turn: 0,
          round: 0,
          seat: 0,
          index: 0,
          owner: 0,
          cashDelta: 0,
          bondDelta: 0,
          arrearsDelta: 0,
          reason: "interest",
        }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );

    // Unsorted tolls must be rejected
    assert.throws(
      () =>
        validateEvent({
          type: "shipmentDelivered",
          turn: 0,
          round: 0,
          seat: 0,
          index: 0,
          shipper: 0,
          contractId: "0~0",
          edgeIds: ["north_platte~omaha#1"],
          payout: 5,
          tolls: [
            { owner: 2, amount: 1 },
            { owner: 1, amount: 1 },
          ],
        }),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
  });

  it("round-trips a mid-game snapshot across reconnect and rejects mismatched rulesVersion", () => {
    let state = createGame({ seatCount: 3 }, 1869);

    // Play 5 turns across a round boundary with real actions
    for (let t = 0; t < 5; t++) {
      const seat = activeSeat(state)!;
      const legal = legalActions(state, seat);
      const chosen: Action[] = [];
      const dev = legal.find((a) => a.type === "develop");
      if (dev) chosen.push(dev);
      const ship = legal.find((a) => a.type === "ship");
      if (ship && chosen.length < 2) chosen.push(ship);
      const res = applyTurn(state, seat, chosen, 1000 + t);
      for (const ev of res.events) {
        assert.deepEqual(validateEvent(roundTrip(ev)), ev);
      }
      state = res.state;
    }

    // Snapshot is pure JSON with all 60 edge keys and no undefined values
    const serialized = JSON.stringify(state);
    assert.ok(!serialized.includes("undefined"));
    assert.equal(Object.keys(state.trackOwners).length, EDGE_IDS.length);

    // Reconnect: parse + validate snapshot
    const restored = validateSnapshot(JSON.parse(serialized));
    assert.deepEqual(restored, state);

    // Version rejection on snapshot
    const tampered = { ...(JSON.parse(serialized) as Record<string, unknown>), rulesVersion: "westbound-v0" };
    assert.throws(
      () => validateSnapshot(tampered),
      (err: unknown) => err instanceof RuleError && err.code === "VERSION_MISMATCH",
    );

    // Resuming from restored snapshot yields identical result to original state
    const seat = activeSeat(state)!;
    const nextAction = legalActions(state, seat).slice(0, 1);
    const fromOriginal = applyTurn(state, seat, nextAction, 9999);
    const fromRestored = applyTurn(restored, seat, nextAction, 9999);
    assert.deepEqual(fromRestored, fromOriginal);
  });
});

describe("untrusted action JSON", () => {
  it("rejects values whose toString is not callable with BAD_ACTION, not a TypeError", () => {
    const state = createGame({ seatCount: 2 }, 1);
    const hostile = JSON.parse('[{"type":{"toString":null}}]');
    for (const run of [
      () => applyTurn(state, 0, hostile, 1),
      () => previewTurn(state, 0, hostile),
      () => validateActions(hostile),
    ]) {
      assert.throws(run, (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION");
    }
  });
});
