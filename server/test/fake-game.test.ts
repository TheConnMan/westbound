import { describe, expect, test } from "vitest";
import { fakeGame } from "../src/adapters/fake-game";
import {
  advanceBots,
  advanceClock,
  claimSeat,
  createLobby,
  currentSeat,
  GameError,
  queueReclaim,
  startIfFull,
  submitTurn,
  type Changes,
  type SeedProvider,
} from "../src/domain/game";
import { IllegalActions } from "../src/domain/ports";

const seedFor: SeedProvider = (turn) => (turn * 2654435761) >>> 0;

function emptyChanges(): Changes {
  return { turns: [], snapshots: [] };
}

describe("Generic sync domain with fake race-to-10 adapter", () => {
  test("drives lobby claim, turns, illegal action rejection, AI advance, timeout drop, reclaim, and finish", () => {
    const now = 10_000;
    const match = createLobby(
      {
        id: "fake-match-1",
        title: "Race to 10",
        hostId: "u0",
        seed: "secret",
        config: { seatCount: 2, options: null },
        rulesVersion: fakeGame.version,
        timing: { turnMs: 5_000, reminderLeadMs: 1_000, maxMisses: 2 },
        inviteHash: "hash-1",
      },
      2,
      new Map(),
      now,
    );

    claimSeat(match, "u1", "hash-1");
    const changes = emptyChanges();
    startIfFull(match, fakeGame, changes, seedFor);
    advanceBots(match, fakeGame, changes, now, seedFor);

    expect(match.status).toBe("active");
    expect(match.turn).toBe(1);
    expect(currentSeat(match)?.seat).toBe(0);
    expect(changes.snapshots).toHaveLength(1);

    // Illegal action throws IllegalActions without advancing turn
    expect(() =>
      submitTurn(match, fakeGame, changes, match.seats[0], 1, [99], now + 100, seedFor),
    ).toThrow(IllegalActions);
    expect(match.turn).toBe(1);

    // Stale turn throws GameError("stale_turn")
    expect(() =>
      submitTurn(match, fakeGame, changes, match.seats[0], 99, [2], now + 100, seedFor),
    ).toThrow(GameError);

    // Two consecutive misses drop seat 0 to AI
    expect(advanceClock(match, fakeGame, changes, now + 5_000, seedFor)).toBe(true);
    expect(match.seats[0].missedTurns).toBe(1);
    advanceBots(match, fakeGame, changes, now + 5_000, seedFor);
    submitTurn(match, fakeGame, changes, match.seats[1], 2, [1], now + 5_100, seedFor);
    advanceBots(match, fakeGame, changes, now + 5_100, seedFor);

    // Round 2 opens with seat 0 again; its second miss on turn 3 drops it to AI
    expect(advanceClock(match, fakeGame, changes, now + 10_100, seedFor)).toBe(true);
    expect(match.seats[0]).toMatchObject({ kind: "ai", status: "dropped", missedTurns: 2 });
    expect(match.turn).toBe(4);
    advanceBots(match, fakeGame, changes, now + 10_100, seedFor);

    // Seat 1 plays turn 4, then AI seat 0 plays turn 5
    submitTurn(match, fakeGame, changes, match.seats[1], 4, [1], now + 10_200, seedFor);
    advanceBots(match, fakeGame, changes, now + 10_200, seedFor);
    expect(changes.turns.at(-1)).toMatchObject({ seat: 0, kind: "ai" });

    // Reclaim queues restore for seat 0's next turn boundary
    queueReclaim(match, match.seats[0]);
    expect(match.seats[0].reclaimPending).toBe(true);

    // Seat 1 plays turn 6, then reclaim triggers as seat 0's turn 7 opens
    submitTurn(match, fakeGame, changes, match.seats[1], 6, [1], now + 10_250, seedFor);
    advanceBots(match, fakeGame, changes, now + 10_250, seedFor);
    expect(match.seats[0].kind).toBe("human");
    expect(match.seats[0].reclaimPending).toBe(false);

    // Finish the game to 10
    submitTurn(match, fakeGame, changes, match.seats[0], match.turn, [3], now + 10_300, seedFor);
    advanceBots(match, fakeGame, changes, now + 10_300, seedFor);
    while (match.status === "active") {
      const seat = currentSeat(match)!;
      submitTurn(match, fakeGame, changes, seat, match.turn, [3], now + 10_400, seedFor);
      advanceBots(match, fakeGame, changes, now + 10_400, seedFor);
    }
    expect(match.status).toBe("completed");
    expect(match.scores).toBeTruthy();
  });
});

describe("bot failures", () => {
  test("a bot move the rules reject becomes a pass instead of wedging the game", () => {
    const badBot = { ...fakeGame, botTurn: () => [99] };
    const match = createLobby(
      {
        id: "fake-match-bad-bot", title: "Bad bot", hostId: "u0", seed: "secret",
        config: { seatCount: 2, options: null }, rulesVersion: fakeGame.version,
        timing: { turnMs: 5_000, reminderLeadMs: 1_000, maxMisses: 2 }, inviteHash: null,
      },
      2,
      new Map([[1, "standard"]]),
      0,
    );
    const changes = emptyChanges();
    startIfFull(match, badBot, changes, seedFor);
    expect(match.status).toBe("active");
    const human = currentSeat(match)!;
    expect(human.seat).toBe(0);
    advanceBots(match, badBot, changes, 0, seedFor);
    submitTurn(match, badBot, changes, human, 1, [1], 1, seedFor);
    advanceBots(match, badBot, changes, 1, seedFor);
    // Seat 1's rejected turn becomes a pass and closes round 1; round 2 opens with the human again.
    const botTurns = changes.turns.filter((t) => t.seat === 1);
    expect(botTurns.map((t) => [t.kind, t.actions])).toEqual([["ai", []]]);
    expect(match.turn).toBe(3);
    expect(currentSeat(match)!.seat).toBe(0);
  });
});
