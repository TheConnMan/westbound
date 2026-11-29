import { env, evictDurableObject, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, test } from "vitest";
import { RULES_VERSION } from "../../packages/engine/src/index.ts";
import { GAME_MIGRATIONS } from "../src/adapters/schema";
import type { Match } from "../src/domain/game";
import {
  create,
  finishByPassing,
  gamePath,
  join,
  lobbyPath,
  origin,
  password,
  register,
  request,
  result,
  type Actor,
  type TestEnv,
  type View,
} from "./helpers";

let host: Actor;
let guest: Actor;
let rival: Actor;

beforeAll(async () => {
  [host, guest, rival] = await Promise.all([
    register("lobby_host"),
    register("lobby_guest"),
    register("lobby_rival"),
  ]);
});

describe("Directory and lobby", () => {
  test("registers, logs in, accepts bearer auth, and invalidates a logged-out session", async () => {
    const response = await request("/api/auth/login", undefined, "POST", {
      username: " LOBBY_HOST ",
      password,
    });
    const newCookie = response.headers.get("Set-Cookie")!.split(";")[0];
    const { user } = await result<{ user: { id: string } }>(response);
    expect(user.id).toBe(host.id);
    const token = newCookie.split("=")[1];
    const bearer = { Authorization: `Bearer ${token}` };
    await result(await request("/api/me", undefined, "GET", undefined, bearer));
    await result(await request("/api/auth/logout", { ...host, cookie: newCookie }, "POST"));
    await result(await request("/api/me", undefined, "GET", undefined, bearer), 401);
    await result(await request("/api/me", host));
  });

  test("rejects cross-site mutations and caps bodies without trusting Content-Length", async () => {
    await result(
      await request("/api/games", host, "POST", { seatCount: 2 }, { Origin: "https://other.test" }),
      403,
    );
    await result(
      await request("/api/auth/register", undefined, "POST", { content: "a".repeat(17_000) }),
      413,
    );
    const makeStream = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(10_000).fill(97));
          controller.enqueue(new Uint8Array(10_000).fill(98));
          controller.close();
        },
      });
    const streamedNoLength = await SELF.fetch(origin + "/api/auth/register", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: makeStream(),
    });
    expect(await result(streamedNoLength, 413)).toMatchObject({ code: "body_too_large" });
    const streamedSmallLength = await SELF.fetch(origin + "/api/auth/register", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "Content-Length": "10" },
      body: makeStream(),
    });
    expect(await result(streamedSmallLength, 413)).toMatchObject({ code: "body_too_large" });
  });

  test("locks repeated logins by username and configured client IP", async () => {
    const login = (value: string, ip: string) =>
      request(
        "/api/auth/login",
        undefined,
        "POST",
        { username: guest.username, password: value },
        { "X-Test-Client-IP": ip },
      );
    for (let i = 0; i < 8; i++) await result(await login("wrong sample password", "192.0.2.1"), 401);
    await result(await login(password, "192.0.2.1"), 429);
    await result(await login(password, "192.0.2.2"));
  });

  test("reuses the lobby link and assigns the final human seat exactly once during a race", async () => {
    const { game, inviteUrl } = await create(host, 4, [{ seat: 3 }]);
    const lobby = lobbyPath(inviteUrl!);
    expect(await result(await request(lobby))).toMatchObject({
      gameId: game.id,
      openSeats: 2,
      seatCount: 4,
    });
    await result(await request(lobby + "/claim", host, "POST"), 409);
    await join(inviteUrl!, guest);
    expect(await result(await request(lobby))).toMatchObject({ openSeats: 1 });
    const extra = await register("lobby_extra");
    const contenders = [rival, extra];
    const claims = await Promise.all(
      contenders.map((actor) => request(lobby + "/claim", actor, "POST")),
    );
    expect(claims.map(({ status }) => status).sort()).toEqual([200, 409]);
    const won = claims.findIndex((claim) => claim.status === 200);
    const accepted = await result<{ game: View }>(claims[won]);
    expect(accepted.game).toMatchObject({
      status: "active",
      rulesVersion: RULES_VERSION,
      currentSeat: 0,
      yourSeat: 2,
    });
    expect(await result<{ games: unknown[] }>(await request("/api/games", contenders[won]))).toMatchObject({
      games: expect.arrayContaining([
        expect.objectContaining({ id: game.id, currentSeat: 0, yourSeat: 2 }),
      ]),
    });
    await result(await request(gamePath(game), contenders[1 - won]), 404);
    await result(await request(lobby), 404);
  });

  test("rotates and closes invites and allows only the host to start with AI fill", async () => {
    const first = await create(host, 3);
    await join(first.inviteUrl!, guest);
    await result(await request(gamePath(first.game, "/start"), guest, "POST", { fillWithAi: true }), 403);
    await result(await request(gamePath(first.game, "/start"), host, "POST", {}), 409);
    const rotated = await result<{ inviteUrl: string }>(
      await request(gamePath(first.game, "/lobby"), host, "POST"),
    );
    expect(rotated.inviteUrl).not.toBe(first.inviteUrl);
    await result(await request(lobbyPath(first.inviteUrl!)), 404);
    await result(await request(lobbyPath(rotated.inviteUrl)));
    await result(await request(gamePath(first.game, "/lobby"), host, "DELETE"));
    await result(await request(lobbyPath(rotated.inviteUrl) + "/claim", rival, "POST"), 409);
    const { game } = await result<{ game: View }>(
      await request(gamePath(first.game, "/start"), host, "POST", {
        fillWithAi: true,
        aiLevel: "easy",
      }),
    );
    expect(game).toMatchObject({
      currentSeat: 0,
      status: "active",
      rulesVersion: RULES_VERSION,
      seats: [{ kind: "human" }, { kind: "human" }, { kind: "ai", aiLevel: "easy" }],
    });
  });

  test("does not commit Game storage on unknown IDs or invalid creates, and still migrates existing games", async () => {
    const games = (env as TestEnv).GAMES;
    const missingGetId = crypto.randomUUID();
    const missingWsId = crypto.randomUUID();
    const invalidCreateId = crypto.randomUUID();

    await result(await request(`/api/games/${missingGetId}`, host), 404);
    await result(
      await request(`/ws/games/${missingWsId}`, host, "GET", undefined, {
        Upgrade: "websocket",
        Origin: origin,
      }),
      404,
    );
    await result(await request("/api/games", host, "POST", { title: "Bad", seatCount: 99 }), 400);
    const invalidDirect = await games.getByName(invalidCreateId).fetch(
      new Request(origin + "/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Westbound-Game": invalidCreateId,
          "X-Westbound-User": host.id,
          "X-Westbound-Invite-Hash": "unused-hash",
        },
        body: JSON.stringify({ title: "Bad", seatCount: 99 }),
      }),
    );
    await result(invalidDirect, 400);

    const emptySize = await runInDurableObject(
      games.getByName(crypto.randomUUID()),
      (_instance, state) => state.storage.sql.databaseSize,
    );
    for (const id of [missingGetId, missingWsId, invalidCreateId]) {
      const stateInfo = await runInDurableObject(games.getByName(id), (_instance, state) => ({
        size: state.storage.sql.databaseSize,
        tables: state.storage.sql
          .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
          .toArray(),
      }));
      expect(stateInfo).toEqual({ size: emptySize, tables: [] });
    }

    const legacyId = crypto.randomUUID();
    const legacyMatch: Match = {
      id: legacyId,
      title: "Legacy game",
      hostId: host.id,
      seats: [
        {
          seat: 0,
          kind: "human",
          userId: host.id,
          aiLevel: null,
          status: "active",
          missedTurns: 0,
          reclaimPending: false,
        },
        {
          seat: 1,
          kind: "human",
          userId: null,
          aiLevel: null,
          status: "active",
          missedTurns: 0,
          reclaimPending: false,
        },
      ],
      status: "waiting",
      inviteHash: null,
      config: { seatCount: 2, options: null },
      seed: "legacy-secret",
      rulesVersion: RULES_VERSION,
      state: null,
      scores: null,
      turn: 0,
      deadline: null,
      reminded: false,
      notice: null,
      timing: { turnMs: 2200, reminderLeadMs: 500, maxMisses: 2 },
      revision: 1,
      lastActivity: Date.now(),
      createdAt: Date.now(),
    };
    await runInDurableObject(games.getByName(legacyId), (_instance, state) => {
      state.storage.transactionSync(() => {
        state.storage.sql.exec("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY)");
        state.storage.sql.exec(GAME_MIGRATIONS[0]);
        state.storage.sql.exec("INSERT INTO schema_migrations (version) VALUES (1)");
        state.storage.sql.exec("INSERT INTO game VALUES (1, ?, 1)", JSON.stringify(legacyMatch));
      });
    });
    await evictDurableObject(games.getByName(legacyId));
    expect(await result(await request(`/api/games/${legacyId}/messages`, host))).toEqual({
      messages: [],
      hasMoreMessages: false,
    });
    // Migration 3 adds member names and replay cursors to a populated store: old seats read as unnamed at turn 0.
    const legacyView = (await result<{ game: View }>(await request(`/api/games/${legacyId}`, host))).game;
    expect(legacyView.seats.map((s) => [s.displayName, s.replayCursor])).toEqual([[null, 0], [null, 0]]);
    const migrated = await runInDurableObject(games.getByName(legacyId), (_instance, state) =>
      state.storage.sql.exec<{ version: number }>("SELECT MAX(version) AS version FROM schema_migrations").one().version);
    expect(migrated).toBe(GAME_MIGRATIONS.length);
  });

  test("shows each occupant by username in the seats of the game view", async () => {
    const named = await register("lobby_named");
    const { game, inviteUrl } = await create(named, 3, [{ seat: 2 }]);
    expect(game.seats.map((s) => s.displayName)).toEqual(["lobby_named", null, null]);
    const joined = await result<{ game: View }>(await request(lobbyPath(inviteUrl!) + "/claim", guest, "POST"));
    expect(joined.game.seats.map((s) => s.displayName)).toEqual(["lobby_named", "lobby_guest", null]);
    const seen = (await result<{ game: View }>(await request(gamePath(game), named))).game;
    expect(seen.seats.map((s) => s.displayName)).toEqual(["lobby_named", "lobby_guest", null]);
  });

  test("ignores a submitted display name so other players only ever see the username", async () => {
    const response = await request("/api/auth/register", undefined, "POST",
      { username: "lobby_plain", displayName: "Someone Else", password: "a-long-enough-password" },
      { "X-Test-Client-IP": "192.0.2.41" });
    const { user } = await result<{ user: Record<string, unknown> }>(response, 201);
    expect(user).toEqual({ id: expect.any(String), username: "lobby_plain" });
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    const { game } = await create({ id: user.id as string, username: "lobby_plain", cookie }, 2, [{ seat: 1 }]);
    expect(game.seats.map((s) => s.displayName)).toEqual(["lobby_plain", null]);
  });

  test("caps hosted waiting/active games at 10 and rate-limits game creation to 20 per hour", async () => {
    const capUser = await register("lobby_cap_owner", "192.0.2.25");
    const activeGame = await create(capUser, 2, [{ seat: 1, level: "easy" }], "Active 0");
    for (let i = 1; i < 10; i++) {
      await create(capUser, 2, undefined, `Waiting ${i}`);
    }
    expect(
      await result(
        await request("/api/games", capUser, "POST", { title: "Over cap", seatCount: 2 }),
        409,
      ),
    ).toMatchObject({ code: "hosted_game_limit" });

    // Completing one hosted game frees a slot.
    const completed = await finishByPassing(activeGame.game, capUser);
    expect(completed.status).toBe("completed");
    await create(capUser, 2, undefined, "Freed slot");

    const rateUser = await register("lobby_rate_owner", "192.0.2.26");
    for (let i = 0; i < 11; i++) {
      const created = await create(rateUser, 2, [{ seat: 1, level: "easy" }], `Fast ${i}`);
      const done = await finishByPassing(created.game, rateUser);
      expect(done.status).toBe("completed");
    }
    for (let i = 0; i < 9; i++) {
      await create(rateUser, 2, undefined, `Open ${i}`);
    }
    expect(
      await result(
        await request("/api/games", rateUser, "POST", { title: "Rate limited", seatCount: 2 }),
        429,
      ),
    ).toMatchObject({ code: "rate_limited" });
  });
});
