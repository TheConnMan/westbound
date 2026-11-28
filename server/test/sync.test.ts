import { env, evictDurableObject, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, test } from "vitest";
import {
  applyTurn,
  RULES_VERSION,
  score,
  type Action,
  type GameState,
} from "../../packages/engine/src/index.ts";
import { deriveTurnSeeds } from "../src/adapters/crypto";
import type { Match, TurnRecord } from "../src/domain/game";
import {
  create,
  events,
  gamePath,
  join,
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
  [host, guest] = await Promise.all([register("sync_host"), register("sync_guest")]);
});

describe("Game persistence and sync with the real Westbound engine", () => {
  test("enforces turn order, returns 409 on stale expectedTurn, and returns 422 on illegal actions with state unchanged", async () => {
    const { game, inviteUrl } = await create(host, 2);
    const joined = await join(inviteUrl!, guest);
    expect(joined.game).toMatchObject({
      status: "active",
      rulesVersion: RULES_VERSION,
      expectedTurn: 1,
      currentSeat: 0,
      round: 1,
    });
    // Non-active seat does not receive legalActions; active seat does.
    expect(joined.game.legalActions).toBeUndefined();
    const hostOpening = await view(game, host);
    expect(Array.isArray(hostOpening.legalActions)).toBe(true);
    expect(hostOpening.legalActions!.length).toBeGreaterThan(0);

    // Wrong seat -> 409 out_of_turn
    expect(await result(await submit(game, guest, 1, []), 409)).toMatchObject({
      code: "out_of_turn",
    });

    // Illegal actions -> 422 illegal_actions, state completely unchanged
    const beforeIllegal = await view(game, host);
    expect(
      await result(await submit(game, host, 1, [{ type: "repayBond" }]), 422),
    ).toMatchObject({ code: "illegal_actions" });
    expect(
      await result(
        await submit(game, host, 1, [
          { type: "issueBond" },
          { type: "issueBond" },
        ]),
        422,
      ),
    ).toMatchObject({ code: "illegal_actions" });
    expect(
      await result(
        await submit(game, host, 1, [
          { type: "issueBond" },
          { type: "repayBond" },
          { type: "repayBond" },
        ]),
        422,
      ),
    ).toMatchObject({ code: "illegal_actions" });

    const afterIllegal = await view(game, host);
    expect(afterIllegal.expectedTurn).toBe(beforeIllegal.expectedTurn);
    expect(afterIllegal.revision).toBe(beforeIllegal.revision);
    expect(afterIllegal.state).toEqual(beforeIllegal.state);

    // Pick a real legal action (e.g. ship local contract) and race two concurrent submissions
    const shipAction = hostOpening.legalActions!.find((a) => a.type === "ship");
    expect(shipAction).toBeDefined();
    const race = await Promise.all([
      submit(game, host, 1, [shipAction!]),
      submit(game, host, 1, [shipAction!]),
    ]);
    expect(race.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(
      await result(race.find(({ status }) => status === 409)!, 409),
    ).toMatchObject({ code: "stale_turn" });

    // Stale expectedTurn after commit -> 409 stale_turn
    expect(await result(await submit(game, guest, 1, []), 409)).toMatchObject({
      code: "stale_turn",
    });

    // Guest takes turn 2 -> round 2 opens with seat 0 again; seats strictly alternate.
    const roundTwo = await result<{ game: View }>(await submit(game, guest, 2, [{ type: "issueBond" }]));
    expect(roundTwo.game).toMatchObject({
      expectedTurn: 3,
      currentSeat: 0,
      round: 2,
    });
    expect(roundTwo.game.state?.round).toBe(1);
    expect(roundTwo.game.state?.season).toBe("summer");
  });

  test("pins rulesVersion, stores snapshots, and makes a repeated requestId return the committed result", async () => {
    const { game, inviteUrl } = await create(host, 2);
    await join(inviteUrl!, guest);
    const hostView = await view(game, host);
    const action: Action = hostView.legalActions!.find((a) => a.type === "develop") ?? {
      type: "issueBond",
    };

    // Wrong rulesVersion -> 409
    expect(
      await result(
        await submit(game, host, 1, [action], { rulesVersion: "other-version" }),
        409,
      ),
    ).toMatchObject({ code: "rules_version_mismatch" });

    // Commit with requestId
    const accepted = await result<{ game: View }>(
      await submit(game, host, 1, [action], {
        rulesVersion: RULES_VERSION,
        requestId: "real-engine-req-1",
      }),
    );
    expect(accepted.game.expectedTurn).toBe(2);

    // Advance the game to turn 3 via guest
    await result(await submit(game, guest, 2, []));

    // Repeating exact same requestId returns original committed view verbatim
    const retried = await result<{ game: View }>(
      await submit(game, host, 1, [action], {
        rulesVersion: RULES_VERSION,
        requestId: "real-engine-req-1",
      }),
    );
    expect(retried).toEqual(accepted);

    // Reusing requestId with different payload -> 409 request_id_reused
    expect(
      await result(
        await submit(game, host, 1, [], {
          rulesVersion: RULES_VERSION,
          requestId: "real-engine-req-1",
        }),
        409,
      ),
    ).toMatchObject({ code: "request_id_reused" });

    // Snapshots at turn 0 and turn 1 exist and match rulesVersion
    const snap0 = await snapshot(game, guest, 0);
    const snap1 = await snapshot(game, guest, 1);
    expect(snap0.rulesVersion).toBe(RULES_VERSION);
    expect(snap1.rulesVersion).toBe(RULES_VERSION);
    expect(snap0.state.turn).toBe(0);
    expect(snap1.state.turn).toBe(1);
  });

  test("replays events-since across a reconnect to match a fresh engine replay from the opening snapshot", async () => {
    // 3-seat game: host (human 0), guest (human 1), AI standard (seat 2)
    const { game, inviteUrl } = await create(host, 3, [{ seat: 2, level: "standard" }]);
    await join(inviteUrl!, guest);

    const opening = await snapshot(game, host, 0);
    expect(opening.turn).toBe(0);
    expect(opening.state.seatCount).toBe(3);

    // Play several turns before disconnect/eviction
    let current = await view(game, host);
    const hostAction1 = current.legalActions!.find((a) => a.type === "ship") ?? { type: "issueBond" };
    current = (await result<{ game: View }>(await submit(game, host, current.expectedTurn!, [hostAction1]))).game;
    expect(current.currentSeat).toBe(1);

    const guestView1 = await view(game, guest);
    const guestAction1 = guestView1.legalActions!.find((a) => a.type === "ship") ?? [];
    current = (
      await result<{ game: View }>(
        await submit(
          game,
          guest,
          guestView1.expectedTurn!,
          Array.isArray(guestAction1) ? guestAction1 : [guestAction1],
        ),
      )
    ).game;
    // Seat 2 (AI) ran immediately after guest's turn, opening round 2 (starting at seat 0: host)
    expect(current.round).toBe(2);
    expect(current.currentSeat).toBe(0);

    // Client records events up to a mid-game cursor before disconnecting
    const beforeDisconnect = await events(game, host, 0);
    const reconnectCursor = beforeDisconnect.latestTurn;
    expect(reconnectCursor).toBe(3);

    // Evict Durable Object from memory to simulate cold reconnect
    await evictDurableObject((env as TestEnv).GAMES.getByName(game.id));

    // Play another full round after eviction (host -> guest -> AI seat 2)
    const hostView2 = await view(game, host);
    const hostAction2 = hostView2.legalActions!.find((a) => a.type === "develop");
    current = (
      await result<{ game: View }>(
        await submit(game, host, hostView2.expectedTurn!, hostAction2 ? [hostAction2] : []),
      )
    ).game;
    expect(current.currentSeat).toBe(1);

    const guestView2 = await view(game, guest);
    const guestAction2 = guestView2.legalActions!.find((a) => a.type === "develop");
    current = (
      await result<{ game: View }>(
        await submit(game, guest, guestView2.expectedTurn!, guestAction2 ? [guestAction2] : []),
      )
    ).game;
    // AI seat 2 ran immediately after guest -> round 3 opens with the host (seat 0)
    expect(current.currentSeat).toBe(0);

    // Fetch incremental events since reconnect cursor via both /events and /poll
    const afterReconnect = await events(game, host, reconnectCursor);
    expect(afterReconnect.hasMoreTurns).toBe(false);
    expect(afterReconnect.turns.length).toBeGreaterThanOrEqual(3);
    expect(afterReconnect.turns[0].turn).toBe(reconnectCursor + 1);

    const polled = await result<{ game: View; turns: TurnRecord[]; latestTurn: number }>(
      await request(gamePath(game, `/poll?since=${reconnectCursor}`), host),
    );
    expect(polled.turns).toEqual(afterReconnect.turns);
    expect(polled.latestTurn).toBe(afterReconnect.latestTurn);

    // Combine chunks across reconnect and replay from opening snapshot through the pure engine
    const allTurns = [...beforeDisconnect.turns, ...afterReconnect.turns];
    let replayed: GameState = opening.state;
    for (const record of allTurns) {
      const applied = applyTurn(
        replayed,
        record.seat,
        record.actions as unknown as Action[],
        record.seed,
      );
      expect(applied.events).toEqual(record.events);
      replayed = applied.state;
    }

    const latestSnap = await snapshot(game, host);
    expect(latestSnap.turn).toBe(afterReconnect.latestTurn);
    expect(replayed).toEqual(latestSnap.state);
    expect(replayed).toEqual(polled.game.state);
    expect(score(replayed).standings.length).toBe(3);
  });

  test("derives deterministic one-way turn seeds without exposing the master secret", async () => {
    const owner = await register("sync_seed_owner", "192.0.2.22");
    const { game } = await create(owner, 2, [{ seat: 1, level: "easy" }], "Seeded match");
    await result(await submit(game, owner, 1, [{ type: "issueBond" }]));
    await result(await submit(game, owner, 3, []));
    const log = await events(game, owner, 0);
    expect(log.turns.length).toBeGreaterThanOrEqual(3);
    const [s1, s2, s3] = log.turns.map((turn) => turn.seed);
    expect((s1 + 0x9e3779b9) >>> 0).not.toBe(s2);
    expect((s2 + 0x9e3779b9) >>> 0).not.toBe(s3);
    expect("seed" in game).toBe(false);

    const games = (env as TestEnv).GAMES;
    const masterSeed = await runInDurableObject(games.getByName(game.id), (_instance, state) => {
      const row = state.storage.sql
        .exec<{ match_json: string }>("SELECT match_json FROM game WHERE singleton = 1")
        .one();
      return (JSON.parse(row.match_json) as Match).seed;
    });
    const replayed = await deriveTurnSeeds(masterSeed, 1, 3);
    expect([replayed.get(1), replayed.get(2), replayed.get(3)]).toEqual([s1, s2, s3]);
  });
  test("keeps a monotonic replay cursor per seat, written only by that seat's member", async () => {
    const outsider = await register("sync_outsider");
    const { game, inviteUrl } = await create(host, 2);
    await join(inviteUrl!, guest);
    await result(await submit(game, host, 1, []));
    await result(await submit(game, guest, 2, []));
    const ack = (actor: Actor, turn: unknown) => request(gamePath(game, "/replay-ack"), actor, "POST", { turn });
    const cursors = (v: View) => v.seats.map((s) => s.replayCursor);

    expect(cursors(await view(game, guest))).toEqual([0, 0]);
    expect(cursors((await result<{ game: View }>(await ack(guest, 1))).game)).toEqual([0, 1]);
    // Monotonic: an older acknowledgement keeps the later cursor.
    expect(cursors((await result<{ game: View }>(await ack(guest, 0))).game)).toEqual([0, 1]);
    expect(cursors((await result<{ game: View }>(await ack(host, 2))).game)).toEqual([2, 1]);
    // A cursor cannot run ahead of the game, must be a whole turn, and only members may write one.
    expect(await result(await ack(guest, 3), 400)).toMatchObject({ code: "invalid_request" });
    await result(await ack(guest, "2"), 400);
    await result(await ack(guest, -1), 400);
    await result(await ack(outsider, 1), 404);
    // Acknowledging does not count as a game change.
    const before = await view(game, host);
    await result(await ack(guest, 2));
    const after = await view(game, host);
    expect(after.revision).toBe(before.revision);
    expect(cursors(after)).toEqual([2, 2]);
  });
});
