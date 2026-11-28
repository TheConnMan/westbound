import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, test, vi } from "vitest";
import {
  applyTurn,
  RULES_VERSION,
  score,
  type Action,
  type GameState,
} from "../../packages/engine/src/index.ts";
import type { Match } from "../src/domain/game";
import {
  create,
  events,
  finishByPassing,
  gamePath,
  join,
  password,
  register,
  request,
  result,
  snapshot,
  submit,
  view,
  type Actor,
  type TestEnv,
  type View,
} from "./helpers";

let host: Actor;
let guest: Actor;

beforeAll(async () => {
  [host, guest] = await Promise.all([register("deliv_host"), register("deliv_guest")]);
});

describe("AI turns, deadlines, alarms, and push delivery with the real Westbound engine", () => {
  test("runs AI turns immediately after a human turn and persists final Westbound standings at game over", async () => {
    // 3-seat game: host (human 0), seat 1 AI (standard), seat 2 AI (easy)
    const { game, inviteUrl } = await create(host, 3, [
      { seat: 1, level: "standard" },
      { seat: 2, level: "easy" },
    ]);
    expect(inviteUrl).toBeNull();
    expect(game).toMatchObject({
      status: "active",
      rulesVersion: RULES_VERSION,
      currentSeat: 0,
      expectedTurn: 1,
    });
    expect(game.legalActions!.length).toBeGreaterThan(0);

    // Human plays a legal action; seats 1 & 2 run immediately, then round 2 opens with the human again.
    // Round 1: seat 0 (turn 1) -> seat 1 AI (turn 2) -> seat 2 AI (turn 3)
    // Round 2: seat 0 human (turn 4)
    const firstAction = game.legalActions!.find((a) => a.type === "ship") ?? { type: "issueBond" };
    const afterTurn1 = await result<{ game: View }>(await submit(game, host, 1, [firstAction]));
    expect(afterTurn1.game).toMatchObject({
      status: "active",
      expectedTurn: 4,
      currentSeat: 0,
      round: 2,
    });
    const logAfter1 = await events(game, host, 0);
    expect(logAfter1.turns.map((t) => ({ turn: t.turn, seat: t.seat, kind: t.kind }))).toEqual([
      { turn: 1, seat: 0, kind: "human" },
      { turn: 2, seat: 1, kind: "ai" },
      { turn: 3, seat: 2, kind: "ai" },
    ]);

    // Finish the game and verify final scores match pure engine score()
    const completed = await finishByPassing(afterTurn1.game, host);
    expect(completed).toMatchObject({
      status: "completed",
      currentSeat: null,
      expectedTurn: null,
      deadline: null,
    });
    expect(completed.scores).toEqual(score(completed.state!));
    expect(completed.scores!.standings).toHaveLength(3);
    expect((await events(game, host, 0)).latestTurn).toBe(48);

    // Submitting after game over returns 409
    await result(await submit(game, host, 49, []), 409);
  });

  test("continues an all-AI chain across more than 24 turns via the Durable Object alarm to completion", async () => {
    // 3-seat game (48 total turns): seat 0 human + seats 1 & 2 AI.
    // Once seat 0 misses twice (turns 1 and 6), all 3 seats are AI with 42 turns remaining (> 24 batch cap).
    const { game } = await create(host, 3, [
      { seat: 1, level: "standard" },
      { seat: 2, level: "easy" },
    ]);
    expect(game.expectedTurn).toBe(1);

    // Wait for both deadline expiries (2 * 2200ms) plus alarm-continued all-AI chain to finish all 48 turns.
    await vi.waitFor(
      async () => {
        const current = await view(game, host);
        expect(current.status).toBe("completed");
      },
      { timeout: 12_000, interval: 150 },
    );

    const finished = await view(game, host);
    expect(finished.seats[0]).toMatchObject({ kind: "ai", status: "dropped", missedTurns: 2 });
    expect(finished.scores).toEqual(score(finished.state!));

    const opening = await snapshot(game, host, 0);
    const fullLog = await events(game, host, 0);
    expect(fullLog.latestTurn).toBe(48);
    expect(fullLog.turns).toHaveLength(48);
    expect(fullLog.turns[0]).toMatchObject({ turn: 1, seat: 0, kind: "timeout", actions: [] });
    expect(fullLog.turns[3]).toMatchObject({ turn: 4, seat: 0, kind: "timeout", actions: [] });
    // Turns 5..48 (44 consecutive turns > 24-turn inline batch) were all played by AI via alarm continuation.
    expect(fullLog.turns.slice(4).every((t) => t.kind === "ai")).toBe(true);

    // Verify full replay from opening snapshot matches final stored state.
    let replayed: GameState = opening.state;
    for (const turn of fullLog.turns) {
      replayed = applyTurn(
        replayed,
        turn.seat,
        turn.actions as unknown as Action[],
        turn.seed,
      ).state;
    }
    expect(replayed).toEqual(finished.state);
  });

  test("sends turn and reminder notices from real alarms, passes expired turns, switches to AI after two misses, and restores on reclaim", async () => {
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-seat",
      keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) },
    };
    const path = "/api/push/subscriptions";
    await result(await request(path, host, "POST", subscription), 201);
    const directory = (env as TestEnv).DIRECTORY.getByName("global");
    const { game, inviteUrl } = await create(host, 2);
    const joined = await join(inviteUrl!, guest);
    expect(joined.game.deadline).toBeTypeOf("number");

    await vi.waitFor(
      async () => {
        expect(
          (await directory.deliveries()).filter(({ message }) => message.gameId === game.id),
        ).toMatchObject([
          { subscription, message: { turn: 1, kind: "your_turn", userId: host.id } },
          { subscription, message: { turn: 1, kind: "deadline_soon", userId: host.id } },
        ]);
      },
      { timeout: 5_000 },
    );
    await result(await request(path, host, "DELETE", { endpoint: subscription.endpoint }));

    // First deadline expiry submits a pass and advances to seat 1
    await vi.waitFor(
      async () => {
        expect(await view(game, host)).toMatchObject({
          expectedTurn: 2,
          currentSeat: 1,
          seats: [{ missedTurns: 1, kind: "human", status: "active" }, {}],
        });
      },
      { timeout: 6_500 },
    );
    const firstTurn = (await events(game, host, 0)).turns[0];
    expect(firstTurn).toMatchObject({ kind: "timeout", actions: [] });
    expect(firstTurn.events).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "turnEnded", actionsUsed: 0 })]),
    );

    // Guest submits turn 2 (round 1 slot 1); round 2 opens with seat 0 again
    await result(await submit(game, guest, 2, []));

    // Second consecutive miss on turn 3 switches seat 0 to AI
    await vi.waitFor(
      async () => {
        expect(await view(game, host)).toMatchObject({
          expectedTurn: 4,
          currentSeat: 1,
          seats: [{ userId: host.id, kind: "ai", status: "dropped", missedTurns: 2 }, {}],
        });
      },
      { timeout: 6_500 },
    );
    expect((await events(game, host, 2)).turns.map(({ kind }) => kind)).toEqual(["timeout"]);

    // The guest's turn 4 hands off to the AI-held seat 0, which plays turn 5 immediately
    await result(await submit(game, guest, 4, []));
    expect(await view(game, host)).toMatchObject({ expectedTurn: 6, currentSeat: 1 });
    expect((await events(game, host, 4)).turns.map(({ kind }) => kind)).toEqual(["ai"]);

    // Queue reclaim for seat 0; after guest plays turn 6, seat 0 is restored to human on turn 7
    expect(await result(await request(gamePath(game, "/reclaim"), host, "POST"))).toMatchObject({
      game: { seats: [{ kind: "ai", reclaimPending: true }, {}] },
    });
    await result(await submit(game, guest, 6, []));
    expect(await view(game, host)).toMatchObject({
      expectedTurn: 7,
      currentSeat: 0,
      seats: [{ kind: "human", status: "active", missedTurns: 0, reclaimPending: false }, {}],
    });
    await result(await submit(game, host, 7, []));
    expect(
      (await directory.deliveries()).filter(({ message }) => message.gameId === game.id),
    ).toHaveLength(2);
  });

  test("handles stale and duplicate alarms idempotently without advancing turns early", async () => {
    const owner = await register("deliv_stale_alarm", "192.0.2.20");
    const { game } = await create(owner, 2, [{ seat: 1, level: "easy" }], "Stale alarm check");
    const before = await view(game, owner);
    expect(before.expectedTurn).toBe(1);

    const stub = (env as TestEnv).GAMES.getByName(game.id);
    // Fire alarm twice right after creation (well before reminder/deadline)
    await runInDurableObject(stub, async (instance) => {
      await instance.alarm();
      await instance.alarm();
    });

    const after = await view(game, owner);
    expect(after.expectedTurn).toBe(1);
    expect(after.revision).toBe(before.revision);
    expect((await events(game, owner, 0)).turns).toHaveLength(0);
  });

  test("retries directory publish in alarm for waiting and completed games even if rules version changed", async () => {
    const games = (env as TestEnv).GAMES;
    const owner = await register("deliv_alarm_owner", "192.0.2.21");
    const waiting = await create(owner, 2, undefined, "Waiting original");
    const completedSetup = await create(
      owner,
      2,
      [{ seat: 1, level: "easy" }],
      "Completed original",
    );
    const completed = await finishByPassing(completedSetup.game, owner);
    expect(completed.status).toBe("completed");

    for (const [game, updatedTitle] of [
      [waiting.game, "Waiting retried"],
      [completed, "Completed retried"],
    ] as const) {
      const stub = games.getByName(game.id);
      await runInDurableObject(stub, async (instance, state) => {
        const row = state.storage.sql
          .exec<{ match_json: string }>("SELECT match_json FROM game WHERE singleton = 1")
          .one();
        const match = JSON.parse(row.match_json) as Match;
        match.rulesVersion = "retired-v0";
        match.title = updatedTitle;
        match.revision += 1;
        state.storage.sql.exec(
          "UPDATE game SET match_json = ?, published_revision = 0 WHERE singleton = 1",
          JSON.stringify(match),
        );
        await instance.alarm();
        const after = state.storage.sql
          .exec<{ published_revision: number }>(
            "SELECT published_revision FROM game WHERE singleton = 1",
          )
          .one();
        expect(after.published_revision).toBe(match.revision);
      });
    }

    const listed = await result<{ games: { id: string; title: string }[] }>(
      await request("/api/games", owner),
    );
    expect(listed.games).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: waiting.game.id, title: "Waiting retried" }),
        expect.objectContaining({ id: completed.id, title: "Completed retried" }),
      ]),
    );
  });

  test("deletes push subscriptions bound to a logged-out session while preserving other sessions", async () => {
    const owner = await register("deliv_push_owner", "192.0.2.23");
    const loginRes = await request(
      "/api/auth/login",
      undefined,
      "POST",
      { username: owner.username, password },
      { "X-Test-Client-IP": "192.0.2.23" },
    );
    const stolenSession: Actor = {
      ...owner,
      cookie: loginRes.headers.get("Set-Cookie")!.split(";")[0],
    };
    await result(loginRes);

    const keptSub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/kept-session",
      keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) },
    };
    const stolenSub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/stolen-session",
      keys: { p256dh: "B" + "B".repeat(86), auth: "B".repeat(22) },
    };
    await result(await request("/api/push/subscriptions", owner, "POST", keptSub), 201);
    await result(await request("/api/push/subscriptions", stolenSession, "POST", stolenSub), 201);
    await result(await request("/api/auth/logout", stolenSession, "POST"));

    const { game } = await create(owner, 2, [{ seat: 1, level: "easy" }], "Push logout test");
    const directory = (env as TestEnv).DIRECTORY.getByName("global");
    await vi.waitFor(
      async () => {
        const sent = (await directory.deliveries()).filter(
          ({ message }) => message.gameId === game.id && message.kind === "your_turn",
        );
        expect(sent).toHaveLength(1);
        expect(sent[0].subscription.endpoint).toBe(keptSub.endpoint);
      },
      { timeout: 5_000 },
    );
    await result(
      await request("/api/push/subscriptions", owner, "DELETE", { endpoint: keptSub.endpoint }),
    );
  });
});
