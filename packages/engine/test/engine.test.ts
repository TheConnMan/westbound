import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CONTRACT_TEMPLATES,
  ROUND_CALENDAR,
  RuleError,
  WINTER_CLOSED_EDGE_IDS,
  XorShift32,
  activeSeat,
  applyTurn,
  createGame,
  getBuildPrice,
  isOver,
  legalActions,
  previewTurn,
  score,
  validateEvent,
  validateSnapshot,
  type Action,
  type GameEvent,
  type GameState,
} from "../src/index.ts";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function advanceToRound(state: GameState, targetRound: number, seedBase = 500): GameState {
  let s = state;
  let step = 0;
  while (s.round < targetRound && !s.finished) {
    const seat = activeSeat(s)!;
    s = applyTurn(s, seat, [], seedBase + step++).state;
  }
  return s;
}

function advanceToSeat(state: GameState, targetSeat: number, seedBase = 700): GameState {
  let s = state;
  let step = 0;
  while (activeSeat(s) !== targetSeat && !s.finished) {
    const seat = activeSeat(s)!;
    s = applyTurn(s, seat, [], seedBase + step++).state;
  }
  return s;
}

describe("Package 3: rules engine", () => {
  it("implements xorshift32 with zero-seed fallback and deterministic replay", () => {
    const rngZero = new XorShift32(0);
    const rngFallback = new XorShift32(0x6d2b79f5);
    for (let i = 0; i < 10; i++) {
      assert.equal(rngZero.nextUint32(), rngFallback.nextUint32());
    }

    // Verify first step by hand for seed 1
    const rng1 = new XorShift32(1);
    let x = 1;
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    assert.equal(rng1.nextUint32(), x);

    // Same seeds + actions -> identical replay
    const a0 = createGame({ seatCount: 4 }, 12345);
    const b0 = createGame({ seatCount: 4 }, 12345);
    assert.deepEqual(a0, b0);

    // Every non-final turn uses its turn seed deterministically to advance the rolling regional market
    const t1a = applyTurn(a0, 0, [{ type: "issueBond" }], 111);
    const t1b = applyTurn(b0, 0, [{ type: "issueBond" }], 111);
    assert.deepEqual(t1a, t1b);
    const t1DifferentSeed = applyTurn(b0, 0, [{ type: "issueBond" }], 999);
    assert.notDeepEqual(
      t1a.state.contracts.map((c) => c.id),
      t1DifferentSeed.state.contracts.map((c) => c.id),
    );
  });

  it("initializes opening snapshot with spring context and Depot turn-open rent", () => {
    const state = createGame({ seatCount: 4 }, 42);
    assert.equal(state.round, 0);
    assert.equal(state.slot, 0);
    assert.equal(state.turn, 0);
    assert.equal(state.year, 1867);
    assert.equal(state.season, "spring");
    assert.equal(state.finished, false);
    assert.deepEqual(state.historyCardIds, ["railroad_workers"]);
    assert.deepEqual(state.closedEdgeIds, []);
    assert.equal(state.contracts.length, 12); // 6 local + 6 regional in spring
    assert.equal(activeSeat(state), 0);

    // Home Office earns $0 rent, so every seat starts at $5
    assert.equal(state.seats[0]!.cash, 5);
    assert.equal(state.seats[1]!.cash, 5);
    assert.equal(state.seats[2]!.cash, 5);
    assert.equal(state.seats[3]!.cash, 5);

    // Give seat 1 a Depot at home -> after seat 0 passes, seat 1 opens with +$1 rent -> $6
    const withDepot = clone(state);
    withDepot.towns[withDepot.seats[1]!.homeCityId] = { owner: 1, improvement: "depot" };
    const after0 = applyTurn(withDepot, 0, [], 1);
    assert.equal(after0.state.seats[1]!.cash, 6);
    const rentEv = after0.events.find((e) => e.type === "ledgerChanged" && e.reason === "rent");
    assert.ok(rentEv && rentEv.type === "ledgerChanged");
    assert.equal(rentEv.owner, 1);
    assert.equal(rentEv.cashDelta, 1);
    assert.equal(rentEv.seat, 0); // Envelope seat is the acting seat of the resolved turn
  });

  it("alternates seats strictly, seat 0 leading every one of the 16 rounds, for seat counts 2 through 6", () => {
    for (let seatCount = 2; seatCount <= 6; seatCount++) {
      let state = createGame({ seatCount }, 100 + seatCount);
      for (let r = 0; r < 16; r++) {
        assert.equal(state.round, r);
        assert.equal(state.year, ROUND_CALENDAR[r]!.year);
        assert.equal(state.season, ROUND_CALENDAR[r]!.season);
        assert.deepEqual(state.historyCardIds, [...ROUND_CALENDAR[r]!.historyCardIds]);

        for (let s = 0; s < seatCount; s++) {
          const expectedSeat = s;
          const expectedTurn = r * seatCount + s;
          assert.equal(activeSeat(state), expectedSeat);
          assert.equal(state.turn, expectedTurn);
          assert.equal(isOver(state), false);

          const res = applyTurn(state, expectedSeat, [], r * 100 + s);
          // Validate every emitted event and envelope index
          res.events.forEach((ev, idx) => {
            assert.equal(ev.index, idx);
            assert.equal(ev.turn, expectedTurn);
            assert.equal(ev.round, r);
            assert.equal(ev.seat, expectedSeat);
            validateEvent(JSON.parse(JSON.stringify(ev)));
          });

          state = res.state;
          validateSnapshot(JSON.parse(JSON.stringify(state)));
        }
      }

      assert.equal(isOver(state), true);
      assert.equal(activeSeat(state), null);
      assert.equal(state.turn, 16 * seatCount);
      assert.deepEqual(legalActions(state, 0), []);
      assert.throws(
        () => applyTurn(state, 0, [], 1),
        (err: unknown) => err instanceof RuleError && err.code === "GAME_OVER",
      );
    }
  });

  it("rejects turns atomically without mutating input state", () => {
    const state = createGame({ seatCount: 3 }, 77);
    const snapshotBefore = JSON.stringify(state);

    // Wrong seat
    assert.throws(
      () => applyTurn(state, 1, [], 1),
      (err: unknown) => err instanceof RuleError && err.code === "WRONG_SEAT",
    );
    assert.equal(JSON.stringify(state), snapshotBefore);

    // Action limit (> 2)
    assert.throws(
      () => applyTurn(state, 0, [{ type: "issueBond" }, { type: "repayBond" }, { type: "issueBond" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ACTION_LIMIT",
    );
    assert.equal(JSON.stringify(state), snapshotBefore);

    // Bad action shape
    assert.throws(
      () => applyTurn(state, 0, [{ type: "bogus" } as unknown as Action], 1),
      (err: unknown) => err instanceof RuleError && err.code === "BAD_ACTION",
    );
    assert.equal(JSON.stringify(state), snapshotBefore);

    // First action valid (issueBond), second action illegal (second issueBond in same turn) -> atomic reject
    assert.throws(
      () => applyTurn(state, 0, [{ type: "issueBond" }, { type: "issueBond" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
    assert.equal(JSON.stringify(state), snapshotBefore);
  });

  it("validates legalActions and previewTurn including bond limit and original crew positions", () => {
    const state = createGame({ seatCount: 2 }, 55);
    assert.deepEqual(legalActions(state, 1), []); // Not seat 1's turn

    const openingLegal = legalActions(state, 0);
    assert.ok(openingLegal.length > 0);
    // Every legal action succeeds in previewTurn
    for (const action of openingLegal) {
      const preview = previewTurn(state, 0, [action]);
      assert.equal(preview.remainingPoints, 1);
      assert.equal(preview.state.turn, state.turn); // Does not advance turn
    }

    // After drafting issueBond, issueBond is no longer in preview.legalActions
    const bondPreview = previewTurn(state, 0, [{ type: "issueBond" }]);
    assert.equal(bondPreview.remainingPoints, 1);
    assert.equal(bondPreview.state.seats[0]!.bonds, 1);
    assert.equal(
      bondPreview.legalActions.some((a) => a.type === "issueBond"),
      false,
    );
    assert.equal(
      bondPreview.legalActions.some((a) => a.type === "repayBond"),
      true,
    );

    // After 2 actions, remainingPoints === 0 and legalActions === []
    const fullPreview = previewTurn(state, 0, [{ type: "issueBond" }, { type: "repayBond" }]);
    assert.equal(fullPreview.remainingPoints, 0);
    assert.deepEqual(fullPreview.legalActions, []);
  });

  it("enforces movement rules including 1-2 steps, no node revisits, and winter H closures", () => {
    const base = createGame({ seatCount: 2 }, 9);
    // Construct deterministic state with seat 0 at cheyenne
    const state = clone(base);
    state.seats[0]!.crews = ["cheyenne", "omaha"];

    // Legal 1-step and 2-step moves
    const res = applyTurn(
      state,
      0,
      [
        { type: "move", crewId: 0, edgePath: ["cheyenne~denver#1", "denver~pueblo#1"] },
        { type: "move", crewId: 1, edgePath: ["north_platte~omaha#1"] },
      ],
      1,
    );
    assert.equal(res.state.seats[0]!.crews[0], "pueblo");
    assert.equal(res.state.seats[0]!.crews[1], "north_platte");
    const moveEv = res.events[0]!;
    assert.equal(moveEv.type, "crewMoved");
    if (moveEv.type === "crewMoved") {
      assert.deepEqual(moveEv.edgeIds, ["cheyenne~denver#1", "denver~pueblo#1"]);
      assert.equal(moveEv.fromNodeId, "cheyenne");
      assert.equal(moveEv.toNodeId, "pueblo");
    }

    // Backtracking even via parallel lane #2 is rejected
    assert.throws(
      () =>
        applyTurn(
          state,
          0,
          [{ type: "move", crewId: 1, edgePath: ["north_platte~omaha#1", "north_platte~omaha#2"] }],
          1,
        ),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // Winter closes H edges to movement
    const winter = advanceToRound(createGame({ seatCount: 2 }, 9), 3);
    assert.equal(winter.season, "winter");
    const winterSeat = activeSeat(winter)!;
    const winterMoveState = clone(winter);
    winterMoveState.seats[winterSeat]!.crews[0] = "cheyenne";
    assert.throws(
      () =>
        applyTurn(
          winterMoveState,
          winterSeat,
          [{ type: "move", crewId: 0, edgePath: ["cheyenne~sherman_summit#1"] }],
          1,
        ),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
  });

  it("enforces right-of-way (L/S) fees and started-the-turn-there rule", () => {
    // Move to summer so bridge price has no spring flood surcharge
    let state = advanceToRound(createGame({ seatCount: 2 }, 12), 1);
    assert.equal(state.season, "summer");
    const seat = activeSeat(state)!;

    // Place crew 0 at cheyenne, crew 1 at denver
    const testState = clone(state);
    testState.seats[seat]!.cash = 30;
    testState.seats[seat]!.crews = ["cheyenne", "denver"];

    // Crew 0 started at cheyenne -> CAN build cheyenne~deadwood#1 (2L: $2 build + $2 rightOfWay)
    const ok = applyTurn(
      testState,
      seat,
      [{ type: "build", crewId: 0, edgeId: "cheyenne~deadwood#1" }],
      1,
    );
    assert.equal(ok.state.trackOwners["cheyenne~deadwood#1"], seat);
    assert.equal(ok.state.seats[seat]!.crews[0], "deadwood");
    assert.equal(ok.state.seats[seat]!.cash, 26);
    assert.equal(ok.events[0]!.type, "trackBuilt");
    assert.equal(ok.events[1]!.type, "ledgerChanged");
    assert.equal(ok.events[2]!.type, "ledgerChanged");
    if (ok.events[1]!.type === "ledgerChanged" && ok.events[2]!.type === "ledgerChanged") {
      assert.equal(ok.events[1]!.reason, "build");
      assert.equal(ok.events[1]!.cashDelta, -2);
      assert.equal(ok.events[2]!.reason, "rightOfWay");
      assert.equal(ok.events[2]!.cashDelta, -2);
    }

    // Crew 0 CANNOT chain into a second L edge (deadwood~helena#1) on the same turn because it started at cheyenne!
    assert.throws(
      () =>
        applyTurn(
          testState,
          seat,
          [
            { type: "build", crewId: 0, edgeId: "cheyenne~deadwood#1" },
            { type: "build", crewId: 0, edgeId: "deadwood~helena#1" },
          ],
          1,
        ),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // Crew 1 started at denver, moves to cheyenne (where crew 0 started), still CANNOT build cheyenne~deadwood#1
    assert.throws(
      () =>
        applyTurn(
          testState,
          seat,
          [
            { type: "move", crewId: 1, edgePath: ["cheyenne~denver#1"] },
            { type: "build", crewId: 1, edgeId: "cheyenne~deadwood#1" },
          ],
          1,
        ),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // Preview also hides deadwood~helena#1 after building cheyenne~deadwood#1
    const preview = previewTurn(testState, seat, [{ type: "build", crewId: 0, edgeId: "cheyenne~deadwood#1" }]);
    assert.equal(
      preview.legalActions.some((a) => a.type === "build" && a.edgeId === "deadwood~helena#1"),
      false,
    );

    // Issuing a bond first does not move crew 0, so crew 0 can still build the S route from wyoming_junction
    const shoshoneState = clone(testState);
    shoshoneState.seats[seat]!.crews[0] = "wyoming_junction";
    shoshoneState.seats[seat]!.cash = 2;
    // south_pass~wyoming_junction#1 is 3HS ($4 + $2 rightOfWay = $6); issueBond gives +$5 -> $7 >= $6
    const shoshoneRes = applyTurn(
      shoshoneState,
      seat,
      [
        { type: "issueBond" },
        { type: "build", crewId: 0, edgeId: "south_pass~wyoming_junction#1" },
      ],
      1,
    );
    assert.equal(shoshoneRes.state.trackOwners["south_pass~wyoming_junction#1"], seat);
    assert.equal(shoshoneRes.state.seats[seat]!.cash, 1);
  });

  it("handles track races on single-lane and double-lane (P) corridors", () => {
    const state = clone(createGame({ seatCount: 2 }, 3));
    state.seats[0]!.crews = ["cheyenne", "cheyenne"];
    state.seats[1]!.crews = ["cheyenne", "cheyenne"];
    state.seats[0]!.cash = 20;
    state.seats[1]!.cash = 20;

    // Seat 0 builds single-lane cheyenne~denver#1 and double-lane cheyenne~north_platte#1
    const after0 = applyTurn(
      state,
      0,
      [
        { type: "build", crewId: 0, edgeId: "cheyenne~denver#1" },
        { type: "build", crewId: 1, edgeId: "cheyenne~north_platte#1" },
      ],
      1,
    ).state;

    // Seat 1 cannot build already-claimed cheyenne~denver#1 or cheyenne~north_platte#1
    assert.throws(
      () => applyTurn(after0, 1, [{ type: "build", crewId: 0, edgeId: "cheyenne~denver#1" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
    assert.throws(
      () => applyTurn(after0, 1, [{ type: "build", crewId: 0, edgeId: "cheyenne~north_platte#1" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // Seat 1 CAN build the independent second lane cheyenne~north_platte#2
    const after1 = applyTurn(
      after0,
      1,
      [{ type: "build", crewId: 0, edgeId: "cheyenne~north_platte#2" }],
      1,
    ).state;
    assert.equal(after1.trackOwners["cheyenne~north_platte#1"], 0);
    assert.equal(after1.trackOwners["cheyenne~north_platte#2"], 1);
  });

  it("handles both town development branches, ownership exclusivity, and winter office rules", () => {
    const base = clone(createGame({ seatCount: 2 }, 5));
    // Ensure seat 0 has crew at denver and an owned edge into denver
    base.seats[0]!.crews = ["denver", "pueblo"];
    base.seats[0]!.cash = 30;
    base.trackOwners["cheyenne~denver#1"] = 0;
    base.trackOwners["denver~pueblo#1"] = 0;
    base.towns["denver"] = null;
    base.towns["pueblo"] = null;

    // Branch 1: Denver -> office ($1) -> depot ($3) -> grain_elevator ($3)
    const t1 = applyTurn(
      base,
      0,
      [
        { type: "develop", townId: "denver", improvement: "office" },
        { type: "develop", townId: "denver", improvement: "depot" },
      ],
      1,
    );
    assert.equal(t1.state.towns["denver"]?.improvement, "depot");
    assert.equal(t1.state.seats[0]!.cash, 26);
    assert.equal(t1.events[0]!.type, "townDeveloped");
    if (t1.events[0]!.type === "townDeveloped") {
      assert.equal(t1.events[0]!.previousImprovement, null);
    }

    // Rival cannot develop seat 0's town even if rival has a crew there
    const rivalTurn = clone(t1.state);
    rivalTurn.seats[1]!.crews[0] = "denver";
    assert.throws(
      () => applyTurn(rivalTurn, 1, [{ type: "develop", townId: "denver", improvement: "grain_elevator" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    const backTo0 = advanceToSeat(t1.state, 0, 2);
    const t2 = applyTurn(
      backTo0,
      0,
      [
        { type: "develop", townId: "denver", improvement: "grain_elevator" },
        { type: "develop", townId: "pueblo", improvement: "office" },
      ],
      3,
    ).state;
    assert.equal(t2.towns["denver"]?.improvement, "grain_elevator");
    assert.equal(t2.towns["pueblo"]?.improvement, "office");

    // Branch 2: Pueblo -> depot -> freight_yard; Denver cannot switch branch
    const backTo0Again = advanceToSeat(t2, 0, 4);
    assert.throws(
      () => applyTurn(backTo0Again, 0, [{ type: "develop", townId: "denver", improvement: "freight_yard" }], 5),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
    const t3 = applyTurn(
      backTo0Again,
      0,
      [
        { type: "develop", townId: "pueblo", improvement: "depot" },
        { type: "develop", townId: "pueblo", improvement: "freight_yard" },
      ],
      5,
    ).state;
    assert.equal(t3.towns["pueblo"]?.improvement, "freight_yard");

    // Winter: establishing an Office fails if the ONLY owned incident edge is winter-closed H,
    // while upgrading an already-owned town in winter still succeeds.
    const winter = clone(advanceToRound(createGame({ seatCount: 2 }, 5), 3));
    const wSeat = activeSeat(winter)!;
    winter.seats[wSeat]!.crews[0] = "leadville";
    winter.trackOwners["colorado_junction~leadville#1"] = wSeat; // H edge
    winter.trackOwners["leadville~royal_gorge#1"] = null;
    assert.throws(
      () => applyTurn(winter, wSeat, [{ type: "develop", townId: "leadville", improvement: "office" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
    const winterOwned = clone(winter);
    winterOwned.towns["leadville"] = { owner: wSeat, improvement: "office" };
    const upgradedWinter = applyTurn(
      winterOwned,
      wSeat,
      [{ type: "develop", townId: "leadville", improvement: "depot" }],
      1,
    );
    assert.equal(upgradedWinter.state.towns["leadville"]?.improvement, "depot");
  });

  it("routes freight minimizing tolls, then segment count, then edge ID sequence, with exact ledger order", () => {
    // Use fall round (round 2) so grain gets +$2 bonus
    const fallBase = clone(advanceToRound(createGame({ seatCount: 3 }, 19), 2));
    const seat = activeSeat(fallBase)!;
    const rivalA = (seat + 1) % 3;
    const rivalB = (seat + 2) % 3;

    // Criterion 1: Minimize tolls even if longer
    // Contract 2~7: North Platte -> Ogden (grain, base $10, fall +$2 = $12)
    // Short northern route (4 segs, 2 tolls):
    //   cheyenne~north_platte#1 (rivalA) -> cheyenne~sherman_summit#1 (rivalB) -> sherman_summit~wyoming_junction#1 (seat) -> ogden~wyoming_junction#1 (seat)
    // Longer northern loop via Bismarck & Deadwood (6 segs, 1 toll):
    //   bismarck~north_platte#1 (seat) -> bismarck~deadwood#1 (seat) -> cheyenne~deadwood#1 (seat) -> cheyenne~sherman_summit#1 (rivalB) -> sherman_summit~wyoming_junction#1 (seat) -> ogden~wyoming_junction#1 (seat)
    const tollTest = clone(fallBase);
    tollTest.contracts[0] = { id: "2~7", templateIndex: 7, fulfilled: false };
    assert.equal(CONTRACT_TEMPLATES[7]!.origin, "north_platte");
    assert.equal(CONTRACT_TEMPLATES[7]!.destination, "ogden");
    for (const k of Object.keys(tollTest.trackOwners) as (keyof typeof tollTest.trackOwners)[]) {
      tollTest.trackOwners[k] = null;
    }
    tollTest.trackOwners["cheyenne~north_platte#1"] = rivalA;
    tollTest.trackOwners["cheyenne~sherman_summit#1"] = rivalB;
    tollTest.trackOwners["sherman_summit~wyoming_junction#1"] = seat;
    tollTest.trackOwners["ogden~wyoming_junction#1"] = seat;

    tollTest.trackOwners["bismarck~north_platte#1"] = seat;
    tollTest.trackOwners["bismarck~deadwood#1"] = seat;
    tollTest.trackOwners["cheyenne~deadwood#1"] = seat;
    tollTest.seats[seat]!.cash = 10;

    // 1 toll on the 6-segment loop beats 2 tolls on the 4-segment direct path!
    const tollRes = applyTurn(tollTest, seat, [{ type: "ship", contractId: "2~7" }], 1);
    const shipEv = tollRes.events[0]!;
    assert.equal(shipEv.type, "shipmentDelivered");
    if (shipEv.type === "shipmentDelivered") {
      assert.equal(shipEv.edgeIds.length, 6);
      assert.deepEqual(shipEv.tolls, [{ owner: rivalB, amount: 1 }]);
      assert.equal(shipEv.payout, 12); // $10 base + $2 fall grain
    }

    // Criterion 2: Equal tolls -> minimize segment count
    // Make cheyenne~north_platte#1 owned by seat so BOTH paths have 1 toll (cheyenne~sherman_summit#1 by rivalB):
    // 4-segment direct path now beats 6-segment loop!
    const segTest = clone(tollTest);
    segTest.trackOwners["cheyenne~north_platte#1"] = seat;
    const segRes = applyTurn(segTest, seat, [{ type: "ship", contractId: "2~7" }], 1);
    if (segRes.events[0]!.type === "shipmentDelivered") {
      assert.deepEqual(segRes.events[0]!.edgeIds, [
        "cheyenne~north_platte#1",
        "cheyenne~sherman_summit#1",
        "sherman_summit~wyoming_junction#1",
        "ogden~wyoming_junction#1",
      ]);
      assert.deepEqual(segRes.events[0]!.tolls, [{ owner: rivalB, amount: 1 }]);
    }

    // Criterion 3: Equal tolls and segment count -> lexicographic edge ID sequence
    // Template 9 is Abilene -> Denver (grain, base $7, fall +$2 = $9)
    const lexTest = clone(fallBase);
    lexTest.contracts[0] = { id: "2~9", templateIndex: 9, fulfilled: false };
    assert.equal(CONTRACT_TEMPLATES[9]!.origin, "abilene");
    assert.equal(CONTRACT_TEMPLATES[9]!.destination, "denver");
    for (const k of Object.keys(lexTest.trackOwners) as (keyof typeof lexTest.trackOwners)[]) {
      lexTest.trackOwners[k] = null;
    }
    // Both #1 and #2 owned by seat on abilene~dodge_city and dodge_city~pueblo -> must choose #1 over #2
    lexTest.trackOwners["abilene~dodge_city#1"] = seat;
    lexTest.trackOwners["abilene~dodge_city#2"] = seat;
    lexTest.trackOwners["dodge_city~pueblo#1"] = seat;
    lexTest.trackOwners["dodge_city~pueblo#2"] = seat;
    lexTest.trackOwners["denver~pueblo#1"] = seat;
    // Also give seat a Grain Elevator at BOTH terminals -> must add +$2 ONLY ONCE!
    lexTest.towns["abilene"] = { owner: seat, improvement: "grain_elevator" };
    lexTest.towns["denver"] = { owner: seat, improvement: "grain_elevator" };

    const lexRes = applyTurn(lexTest, seat, [{ type: "ship", contractId: "2~9" }], 1);
    if (lexRes.events[0]!.type === "shipmentDelivered") {
      assert.deepEqual(lexRes.events[0]!.edgeIds, [
        "abilene~dodge_city#1",
        "dodge_city~pueblo#1",
        "denver~pueblo#1",
      ]);
      // $7 base + $2 fall grain + $2 Grain Elevator (once) = $11
      assert.equal(lexRes.events[0]!.payout, 11);
    }

    // Shipper must afford tolls BEFORE payout; ledger emits toll debit, credits in ascending seat order, then payout
    const multiToll = clone(fallBase);
    multiToll.contracts[0] = { id: "2~9", templateIndex: 9, fulfilled: false };
    for (const k of Object.keys(multiToll.trackOwners) as (keyof typeof multiToll.trackOwners)[]) {
      multiToll.trackOwners[k] = null;
    }
    multiToll.trackOwners["abilene~dodge_city#1"] = rivalB;
    multiToll.trackOwners["dodge_city~pueblo#1"] = rivalA;
    multiToll.trackOwners["denver~pueblo#1"] = seat; // satisfies terminal eligibility at denver

    // Cash = 1 < 2 tolls -> rejected even though payout is $9
    multiToll.seats[seat]!.cash = 1;
    assert.throws(
      () => applyTurn(multiToll, seat, [{ type: "ship", contractId: "2~9" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // Cash = 2 -> succeeds with exact event order
    multiToll.seats[seat]!.cash = 2;
    const multiRes = applyTurn(multiToll, seat, [{ type: "ship", contractId: "2~9" }], 1);
    const lowRival = Math.min(rivalA, rivalB);
    const highRival = Math.max(rivalA, rivalB);
    assert.equal(multiRes.events[0]!.type, "shipmentDelivered");
    assert.deepEqual(
      multiRes.events.slice(1, 5).map((e) =>
        e.type === "ledgerChanged" ? [e.owner, e.cashDelta, e.reason] : null,
      ),
      [
        [seat, -2, "toll"],
        [lowRival, 1, "toll"],
        [highRival, 1, "toll"],
        [seat, 9, "shipment"],
      ],
    );
    assert.equal(multiRes.state.seats[seat]!.cash, 9);
    // Cannot fulfill same contract twice in same round
    assert.throws(
      () =>
        applyTurn(
          multiToll,
          seat,
          [
            { type: "ship", contractId: "2~9" },
            { type: "ship", contractId: "2~9" },
          ],
          1,
        ),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
  });

  it("applies all four seasons' effects including spring floods, summer drought, fall harvest, winter closures", () => {
    // Spring floods: bridge adds +$2 on top of +$1 bridge fee
    assert.deepEqual(getBuildPrice("north_platte~omaha#1", "spring"), {
      constructionCost: 4, // 1 + 1 bridge + 2 spring flood
      rightOfWayFee: 0,
      totalCost: 4,
    });
    assert.deepEqual(getBuildPrice("north_platte~omaha#1", "summer"), {
      constructionCost: 2, // 1 + 1 bridge
      rightOfWayFee: 0,
      totalCost: 2,
    });
    assert.deepEqual(getBuildPrice("bismarck~deadwood#1", "spring"), {
      constructionCost: 5, // 2 + 1 bridge + 2 spring flood
      rightOfWayFee: 2,
      totalCost: 7,
    });

    // Summer drought: cattle -$2 (and Freight Yard adds +$2)
    // Template 12 is Fort Worth -> Santa Fe, cattle $13
    const summer = clone(advanceToRound(createGame({ seatCount: 2 }, 15), 1));
    const sSeat = activeSeat(summer)!;
    summer.contracts[0] = { id: "1~12", templateIndex: 12, fulfilled: false };
    assert.equal(CONTRACT_TEMPLATES[12]!.origin, "fort_worth");
    assert.equal(CONTRACT_TEMPLATES[12]!.destination, "santa_fe");
    summer.trackOwners["el_paso~fort_worth#1"] = sSeat;
    summer.trackOwners["albuquerque~el_paso#1"] = sSeat;
    summer.trackOwners["albuquerque~santa_fe#1"] = sSeat;
    summer.towns["fort_worth"] = { owner: sSeat, improvement: "freight_yard" };
    // $13 cattle - $2 summer drought + $2 Freight Yard = $13
    const summerShip = applyTurn(summer, sSeat, [{ type: "ship", contractId: "1~12" }], 1);
    if (summerShip.events[0]!.type === "shipmentDelivered") {
      assert.equal(summerShip.events[0]!.payout, 13);
    }

    // Winter: Freight Yard applies to shipment even when town earns no rent (only H edge owned)
    const winter = clone(advanceToRound(createGame({ seatCount: 2 }, 15), 3));
    assert.deepEqual(winter.closedEdgeIds, [...WINTER_CLOSED_EDGE_IDS]);
    const wSeat = activeSeat(winter)!;
    // Template 11 is Pueblo -> Leadville, supplies $8
    winter.contracts[0] = { id: "3~11", templateIndex: 11, fulfilled: false };
    assert.equal(CONTRACT_TEMPLATES[11]!.origin, "pueblo");
    assert.equal(CONTRACT_TEMPLATES[11]!.destination, "leadville");
    winter.trackOwners["leadville~royal_gorge#1"] = wSeat; // open
    winter.trackOwners["pueblo~royal_gorge#1"] = wSeat; // H -> closed!
    // Cannot ship over closed H edge
    assert.throws(
      () => applyTurn(winter, wSeat, [{ type: "ship", contractId: "3~11" }], 1),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // Town with Freight Yard whose ONLY owned incident edge is H still boosts eligible shipment on rival open track
    const yardWinter = clone(winter);
    const otherSeat = 1 - wSeat;
    for (const k of Object.keys(yardWinter.trackOwners) as (keyof typeof yardWinter.trackOwners)[]) {
      yardWinter.trackOwners[k] = null;
    }
    // Spokane -> Seattle (template 20, timber $10) has an open winter route via Columbia Gorge & Portland,
    // while wSeat only owns the winter-closed H edge spokane~stampede_pass#1 into Spokane.
    yardWinter.contracts[0] = { id: "3~20", templateIndex: 20, fulfilled: false }; // Spokane -> Seattle, timber $10
    assert.equal(CONTRACT_TEMPLATES[20]!.origin, "spokane");
    assert.equal(CONTRACT_TEMPLATES[20]!.destination, "seattle");
    yardWinter.towns[yardWinter.seats[wSeat]!.homeCityId] = { owner: wSeat, improvement: "depot" }; // $1 rent at home
    yardWinter.towns["spokane"] = { owner: wSeat, improvement: "freight_yard" };
    yardWinter.trackOwners["spokane~stampede_pass#1"] = wSeat; // closed H edge -> spokane earns NO rent in winter!
    yardWinter.trackOwners["columbia_gorge~spokane#1"] = otherSeat; // open rival edges
    yardWinter.trackOwners["columbia_gorge~portland#1"] = otherSeat;
    yardWinter.trackOwners["portland~seattle#1"] = otherSeat;
    yardWinter.seats[wSeat]!.cash = 10;

    // Verify spokane earns NO rent in winter (only H edge owned), while home Depot still earns $1:
    // Give otherSeat (who opens slot 1 of winter right after wSeat acts) a home Depot + spokane Freight Yard with only closed H edge.
    yardWinter.towns[yardWinter.seats[otherSeat]!.homeCityId] = { owner: otherSeat, improvement: "depot" };
    yardWinter.towns["leadville"] = { owner: otherSeat, improvement: "freight_yard" };
    yardWinter.trackOwners["colorado_junction~leadville#1"] = otherSeat; // closed H edge -> leadville earns NO rent in winter!

    const yardRes = applyTurn(yardWinter, wSeat, [{ type: "ship", contractId: "3~20" }], 1);
    if (yardRes.events[0]!.type === "shipmentDelivered") {
      assert.equal(yardRes.events[0]!.payout, 12); // $10 timber + $2 Freight Yard
      assert.deepEqual(yardRes.events[0]!.tolls, [{ owner: otherSeat, amount: 3 }]);
    }

    // Opening otherSeat's winter turn emits only $1 rent (home Depot), NOT leadville ($1)!
    const rentEvents = yardRes.events.filter(
      (e): e is Extract<GameEvent, { type: "ledgerChanged" }> =>
        e.type === "ledgerChanged" && e.reason === "rent",
    );
    assert.equal(rentEvents.length, 1);
    assert.equal(rentEvents[0]!.owner, otherSeat);
    assert.equal(rentEvents[0]!.cashDelta, 1);
  });

  it("handles bond limits, per-bond interest, arrears carry/repayment, and insolvency", () => {
    const base = clone(createGame({ seatCount: 2 }, 31));
    // Give seat 1 a Depot at home ($1 rent), 2 bonds ($2 interest/turn), cash = $0, arrears = $0
    base.towns[base.seats[1]!.homeCityId] = { owner: 1, improvement: "depot" };
    base.seats[1]!.bonds = 2;
    base.seats[1]!.cash = 0;
    base.seats[1]!.arrears = 0;

    // Seat 0 passes -> opens seat 1's turn:
    // Rent +$1 -> cash becomes $1. Interest due = $2 -> pays $1, arrears becomes $1, cash becomes $0.
    const t1 = applyTurn(base, 0, [], 1);
    assert.equal(t1.state.seats[1]!.cash, 0);
    assert.equal(t1.state.seats[1]!.arrears, 1);
    const ledger1 = t1.events.filter((e) => e.type === "ledgerChanged");
    assert.deepEqual(
      ledger1.map((e) =>
        e.type === "ledgerChanged"
          ? [e.owner, e.cashDelta, e.bondDelta, e.arrearsDelta, e.reason]
          : null,
      ),
      [
        [1, 1, 0, 0, "rent"],
        [1, -1, 0, 1, "interest"],
      ],
    );

    // Seat 1 plays through insolvency: passes with $0 cash; round 1 opens with seat 0, who passes, then seat 1
    // gets +$1 rent, owing $1 arrears + $2 interest = $3 -> pays $1, arrears becomes $2, cash $0.
    const round1 = applyTurn(t1.state, 1, [], 2).state;
    assert.equal(activeSeat(round1), 0);
    const t2 = applyTurn(round1, 0, [], 3);
    assert.equal(activeSeat(t2.state), 1);
    assert.equal(t2.state.seats[1]!.cash, 0);
    assert.equal(t2.state.seats[1]!.arrears, 2);

    // Seat 1 issues a bond (+$5 cash, 3 bonds, interest = $3)
    const t4 = applyTurn(t2.state, 1, [{ type: "issueBond" }], 4).state;
    assert.equal(t4.seats[1]!.cash, 5);
    assert.equal(t4.seats[1]!.bonds, 3);

    // Round 2 opens with seat 0, who passes -> opens seat 1's turn:
    // rent +$1 -> cash $6; totalDue = 2 arrears + 3 interest = 5 -> pays $5, arrears drops to 0, cash becomes $1
    assert.equal(activeSeat(t4), 0);
    const t5 = applyTurn(t4, 0, [], 6);
    assert.equal(activeSeat(t5.state), 1);
    assert.equal(t5.state.seats[1]!.cash, 1);
    assert.equal(t5.state.seats[1]!.arrears, 0);
    const interestEv = t5.events.find((e) => e.type === "ledgerChanged" && e.reason === "interest");
    assert.ok(interestEv && interestEv.type === "ledgerChanged");
    assert.equal(interestEv.cashDelta, -5);
    assert.equal(interestEv.arrearsDelta, -2);

    // Arrears with 0 bonds still get paid down from cash at turn open
    const zeroBondArrears = clone(t5.state);
    zeroBondArrears.towns[zeroBondArrears.seats[0]!.homeCityId] = { owner: 0, improvement: "depot" };
    zeroBondArrears.seats[0]!.bonds = 0;
    zeroBondArrears.seats[0]!.arrears = 2;
    zeroBondArrears.seats[0]!.cash = 3;
    // Seat 1 passes -> round 3 opens with seat 0
    const opened0 = applyTurn(zeroBondArrears, 1, [], 7);
    assert.equal(activeSeat(opened0.state), 0);
    assert.equal(opened0.state.seats[0]!.arrears, 0);
    assert.equal(opened0.state.seats[0]!.cash, 2); // 3 + 1 rent - 2 arrears

    // Max 6 bonds enforced
    const maxBondState = clone(t5.state);
    maxBondState.seats[1]!.bonds = 6;
    assert.throws(
      () => applyTurn(maxBondState, 1, [{ type: "issueBond" }], 6),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );

    // RepayBond requires cash >= 5 and bonds >= 1
    maxBondState.seats[1]!.cash = 4;
    assert.throws(
      () => applyTurn(maxBondState, 1, [{ type: "repayBond" }], 6),
      (err: unknown) => err instanceof RuleError && err.code === "ILLEGAL_ACTION",
    );
    maxBondState.seats[1]!.cash = 5;
    const repaid = applyTurn(maxBondState, 1, [{ type: "repayBond" }], 6);
    assert.equal(repaid.state.seats[1]!.bonds, 5);
    assert.equal(repaid.state.seats[1]!.cash, 0);
  });

  it("rolls the regional contract market after every turn and keeps spring locals only in spring", () => {
    // 1. Quiet turn (no regional shipment): expires the oldest regional contract and appends 1 fresh replacement
    const opening = createGame({ seatCount: 3 }, 2026);
    const initialRegionals = opening.contracts.slice(6);
    assert.equal(initialRegionals.length, 6);
    const expired = initialRegionals[0]!;

    const afterPass = applyTurn(opening, 0, [], 77).state;
    const afterPassLocals = afterPass.contracts.slice(0, 6);
    const afterPassRegionals = afterPass.contracts.slice(6);
    assert.equal(afterPassLocals.length, 6);
    assert.deepEqual(afterPassLocals, opening.contracts.slice(0, 6));
    assert.equal(afterPassRegionals.length, 6);
    // Remaining 5 regional contracts shifted forward in order; 1 fresh replacement appended for turn 1
    assert.deepEqual(afterPassRegionals.slice(0, 5), initialRegionals.slice(1));
    const replacement = afterPassRegionals[5]!;
    assert.equal(replacement.fulfilled, false);
    assert.equal(replacement.id, `1~${replacement.templateIndex}`);
    assert.ok(replacement.templateIndex >= 6 && replacement.templateIndex <= 21);
    assert.notEqual(replacement.templateIndex, expired.templateIndex);
    assert.equal(new Set(afterPassRegionals.map((c) => c.templateIndex)).size, 6);

    // 2. Round boundary (spring -> summer): drops spring locals but keeps the rolling regional row (only 1 expires on pass)
    const beforeSummer = applyTurn(afterPass, 1, [], 78).state;
    assert.equal(beforeSummer.round, 0);
    assert.equal(beforeSummer.slot, 2);
    const preSummerRegionals = beforeSummer.contracts.slice(6);
    const summerTurn = applyTurn(beforeSummer, 2, [], 79);
    assert.equal(summerTurn.state.round, 1);
    assert.equal(summerTurn.state.season, "summer");
    assert.equal(summerTurn.state.contracts.length, 6); // locals cleared, 6 rolling regionals remain
    assert.deepEqual(summerTurn.state.contracts.slice(0, 5), preSummerRegionals.slice(1));
    assert.equal(summerTurn.state.contracts[5]!.id, `3~${summerTurn.state.contracts[5]!.templateIndex}`);

    // 3. Turn with regional shipments: removes all fulfilled regional contracts (without expiring oldest unfulfilled) and refills to 6
    const shipState = clone(summerTurn.state);
    const seat = activeSeat(shipState)!;
    // Place two known regional contracts in slots 1 and 3 (leaving slot 0 unshipped so we verify slot 0 survives!)
    // Template 6: North Platte -> Denver (grain 7); Template 9: Abilene -> Denver (grain 7)
    const distinctTemplates = [10, 6, 11, 9, 12, 13];
    shipState.contracts = distinctTemplates.map((t) => ({ id: `${shipState.turn}~${t}`, templateIndex: t, fulfilled: false }));
    shipState.trackOwners["cheyenne~north_platte#1"] = seat;
    shipState.trackOwners["cheyenne~denver#1"] = seat;
    shipState.trackOwners["abilene~dodge_city#1"] = seat;
    shipState.trackOwners["dodge_city~pueblo#1"] = seat;
    shipState.trackOwners["denver~pueblo#1"] = seat;
    shipState.seats[seat]!.cash = 10;

    const afterShip = applyTurn(
      shipState,
      seat,
      [
        { type: "ship", contractId: `${shipState.turn}~6` },
        { type: "ship", contractId: `${shipState.turn}~9` },
      ],
      88,
    ).state;
    assert.equal(afterShip.contracts.length, 6);
    // Unshipped contracts [10, 11, 12, 13] all survived (slot 0 template 10 was NOT expired!)
    assert.deepEqual(
      afterShip.contracts.slice(0, 4).map((c) => c.templateIndex),
      [10, 11, 12, 13],
    );
    // Two newly drawn replacements are distinct, unfulfilled, stamped with nextTurn, and neither 6 nor 9 nor already on board
    const newTwo = afterShip.contracts.slice(4);
    for (const c of newTwo) {
      assert.equal(c.fulfilled, false);
      assert.equal(c.id, `${afterShip.turn}~${c.templateIndex}`);
      assert.ok(c.templateIndex >= 6 && c.templateIndex <= 21);
      assert.ok(![10, 6, 11, 9, 12, 13].includes(c.templateIndex));
    }
    assert.equal(new Set(afterShip.contracts.map((c) => c.templateIndex)).size, 6);

    // 4. Next spring round (round 4) reposts 6 fresh local contracts stamped with roundStartTurn
    const spring2 = advanceToRound(afterShip, 4, 300);
    assert.equal(spring2.season, "spring");
    assert.equal(spring2.turn, 12);
    assert.equal(spring2.contracts.length, 12);
    for (let i = 0; i < 6; i++) {
      assert.equal(spring2.contracts[i]!.templateIndex, i);
      assert.equal(spring2.contracts[i]!.id, `12~${i}`);
      assert.equal(spring2.contracts[i]!.fulfilled, false);
    }
  });

  it("draws 6 local + 6 regional in spring and 6 regional in other seasons, playing a full 16-round game deterministically", () => {
    function playFullGame(seed: number) {
      let state = createGame({ seatCount: 4 }, seed);
      const rng = new XorShift32(seed ^ 0x9e3779b9);
      const allEvents: GameEvent[] = [];

      while (!isOver(state)) {
        const seat = activeSeat(state)!;
        // Verify contract structure every turn
        const isSpring = state.season === "spring";
        const localCount = isSpring ? 6 : 0;
        const roundStartTurn = state.round * state.seatCount;
        assert.equal(state.contracts.length, localCount + 6);
        for (let i = 0; i < localCount; i++) {
          assert.equal(state.contracts[i]!.templateIndex, i);
          assert.equal(state.contracts[i]!.id, `${roundStartTurn}~${i}`);
        }
        const seenRegional = new Set<number>();
        for (let j = localCount; j < state.contracts.length; j++) {
          const c = state.contracts[j]!;
          assert.ok(c.templateIndex >= 6 && c.templateIndex <= 21);
          assert.equal(c.fulfilled, false);
          assert.ok(!seenRegional.has(c.templateIndex));
          seenRegional.add(c.templateIndex);
        }

        const chosen: Action[] = [];
        let draftState = state;
        for (let step = 0; step < 2; step++) {
          const preview = previewTurn(state, seat, chosen);
          draftState = preview.state;
          if (preview.legalActions.length === 0) break;
          // Prefer ship > develop > build > move to exercise all mechanics
          const byPriority =
            preview.legalActions.filter((a) => a.type === "ship").length > 0
              ? preview.legalActions.filter((a) => a.type === "ship")
              : preview.legalActions.filter((a) => a.type === "develop").length > 0
                ? preview.legalActions.filter((a) => a.type === "develop")
                : preview.legalActions.filter((a) => a.type === "build").length > 0
                  ? preview.legalActions.filter((a) => a.type === "build")
                  : preview.legalActions;
          const pick = byPriority[rng.nextIndex(byPriority.length)]!;
          chosen.push(pick);
        }
        assert.ok(draftState.seats[seat]!.cash >= 0);

        const res = applyTurn(state, seat, chosen, seed + state.turn + 1);
        for (const ev of res.events) {
          validateEvent(JSON.parse(JSON.stringify(ev)));
          allEvents.push(ev);
        }
        validateSnapshot(JSON.parse(JSON.stringify(res.state)));
        state = res.state;
      }

      return { state, allEvents, finalScore: score(state) };
    }

    const runA = playFullGame(1869);
    const runB = playFullGame(1869);
    assert.deepEqual(runA, runB);
    assert.equal(runA.state.turn, 64);
    assert.equal(runA.allEvents.filter((e) => e.type === "roundOpened").length, 15);
    assert.equal(runA.allEvents.filter((e) => e.type === "gameEnded").length, 1);
    assert.ok(runA.allEvents.some((e) => e.type === "trackBuilt"));
    assert.ok(runA.allEvents.some((e) => e.type === "townDeveloped"));
    assert.ok(runA.allEvents.some((e) => e.type === "shipmentDelivered"));
  });

  it("computes final score components and competition ranking (1, 1, 3) regardless of winter or connectivity", () => {
    const state = clone(advanceToRound(createGame({ seatCount: 3 }, 2025), 15));
    // Clear track & non-home towns to control exact scores
    for (const k of Object.keys(state.trackOwners) as (keyof typeof state.trackOwners)[]) {
      state.trackOwners[k] = null;
    }
    for (const c of Object.keys(state.towns) as (keyof typeof state.towns)[]) {
      state.towns[c] = null;
    }
    for (const s of state.seats) {
      state.towns[s.homeCityId] = { owner: s.seat, improvement: "office" };
    }

    // Seat 0: cash 20, owns both lanes of north_platte~omaha (counts Omaha 5 + North Platte 3 = 8 ONCE!),
    //   plus winter-closed H edge pueblo~raton_pass#1 (counts Pueblo 4 even in winter & disconnected!),
    //   home office (1) + depot at denver (2) + grain_elevator at pueblo (3) = 6 townLevels,
    //   1 bond (-5), 2 arrears (-2) => total = 20 + 12 + 6 - 5 - 2 = 31
    state.seats[0]!.cash = 20;
    state.seats[0]!.bonds = 1;
    state.seats[0]!.arrears = 2;
    state.trackOwners["north_platte~omaha#1"] = 0;
    state.trackOwners["north_platte~omaha#2"] = 0;
    state.trackOwners["pueblo~raton_pass#1"] = 0;
    state.towns["denver"] = { owner: 0, improvement: "depot" };
    state.towns["pueblo"] = { owner: 0, improvement: "grain_elevator" };

    // Seat 1: tie with seat 0 at 31 -> cash 30, 0 track (0 cityValue), home office (1), 0 bonds, 0 arrears => 31
    state.seats[1]!.cash = 30;
    state.seats[1]!.bonds = 0;
    state.seats[1]!.arrears = 0;

    // Seat 2: cash 15, 0 track, home freight_yard (3), 0 bonds, 0 arrears => 18
    state.seats[2]!.cash = 15;
    state.seats[2]!.bonds = 0;
    state.seats[2]!.arrears = 0;
    state.towns[state.seats[2]!.homeCityId] = { owner: 2, improvement: "freight_yard" };

    const result = score(state);
    assert.deepEqual(
      result.standings.map((st) => ({
        rank: st.rank,
        seat: st.seat,
        total: st.total,
        cash: st.cash,
        cityValue: st.cityValue,
        townLevels: st.townLevels,
        bondPenalty: st.bondPenalty,
        arrears: st.arrears,
      })),
      [
        { rank: 1, seat: 0, total: 31, cash: 20, cityValue: 12, townLevels: 6, bondPenalty: 5, arrears: 2 },
        { rank: 1, seat: 1, total: 31, cash: 30, cityValue: 0, townLevels: 1, bondPenalty: 0, arrears: 0 },
        { rank: 3, seat: 2, total: 18, cash: 15, cityValue: 0, townLevels: 3, bondPenalty: 0, arrears: 0 },
      ],
    );

    // Finish the final turns of round 15 and verify gameEnded carries standings
    let fin = advanceToSeat(state, (15 + 2) % 3, 900);
    // Ensure we are at slot 2 of round 15
    while (fin.slot < 2) {
      fin = applyTurn(fin, activeSeat(fin)!, [], 950).state;
    }
    const endRes = applyTurn(fin, activeSeat(fin)!, [], 999);
    assert.equal(isOver(endRes.state), true);
    assert.equal(endRes.events.length, 2);
    assert.equal(endRes.events[0]!.type, "turnEnded");
    assert.equal(endRes.events[1]!.type, "gameEnded");
    if (endRes.events[1]!.type === "gameEnded") {
      assert.deepEqual(endRes.events[1]!.standings, score(endRes.state).standings);
    }
  });
});
