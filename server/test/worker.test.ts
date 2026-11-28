import { env, evictDurableObject, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { Env } from "../src/adapters/contracts";
import { deriveTurnSeeds, sha256 } from "../src/adapters/crypto";
import { GAME_MIGRATIONS } from "../src/adapters/schema";
import type { Match, Seat, TurnRecord } from "../src/domain/game";
import type { ChatMessage } from "../src/domain/chat";
import type { Directory } from "./worker-entry";

const origin = "https://westbound.test";
const password = "arena sample password";

type TestEnv = Omit<Env, "DIRECTORY"> & { DIRECTORY: DurableObjectNamespace<Directory> };

type Actor = { id: string; username: string; cookie: string };
type View = {
  id: string;
  status: string;
  seats: Seat[];
  state: unknown;
  scores: number[] | null;
  currentSeat: number | null;
  expectedTurn: number | null;
  deadline: number | null;
  round: number | null;
  yourSeat: number;
  revision: number;
};

let host: Actor;
let guest: Actor;
let rival: Actor;

function request(path: string, actor?: Actor, method = "GET", body?: unknown, extra?: HeadersInit) {
  const headers = new Headers(extra);
  if (actor) headers.set("Cookie", actor.cookie);
  if (method !== "GET" && !headers.has("Origin")) headers.set("Origin", origin);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return SELF.fetch(origin + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function result<T>(response: Response, status = 200): Promise<T> {
  const value = await response.json<T>();
  expect(response.status, JSON.stringify(value)).toBe(status);
  return value;
}

async function register(username: string, ip?: string): Promise<Actor> {
  const response = await request(
    "/api/auth/register", undefined, "POST", { username, displayName: username, password },
    ip ? { "X-Test-Client-IP": ip } : undefined,
  );
  const cookie = response.headers.get("Set-Cookie")!;
  expect(cookie).toContain("; HttpOnly; Secure; SameSite=Lax;");
  const { user } = await result<{ user: { id: string; username: string } }>(response, 201);
  return { ...user, cookie: cookie.split(";")[0] };
}

function gamePath(game: View, suffix = ""): string {
  return `/api/games/${game.id}${suffix}`;
}

function lobbyPath(inviteUrl: string): string {
  return "/api/lobbies/" + new URL(inviteUrl).pathname.split("/").at(-1);
}

async function create(seatCount: number, aiSeats?: { seat: number; level?: string }[]) {
  return result<{ game: View; inviteUrl: string | null }>(
    await request("/api/games", host, "POST", { title: "Sample match", seatCount, aiSeats }), 201,
  );
}

async function join(inviteUrl: string, actor: Actor) {
  return result<{ game: View }>(await request(lobbyPath(inviteUrl) + "/claim", actor, "POST"));
}

async function view(game: View, actor = host) {
  return (await result<{ game: View }>(await request(gamePath(game), actor))).game;
}

function submit(game: View, actor: Actor, expectedTurn: number, actions: number[] = [3]) {
  return request(gamePath(game, "/turns"), actor, "POST", { expectedTurn, actions });
}

async function events(game: View, since = 0) {
  return result<{ turns: TurnRecord[]; latestTurn: number; hasMoreTurns: boolean }>(
    await request(gamePath(game, `/events?since=${since}`), host),
  );
}

beforeAll(async () => {
  [host, guest, rival] = await Promise.all([register("seat_host"), register("seat_guest"), register("seat_rival")]);
});

describe("Worker with SQLite Durable Objects", () => {
  test("registers, logs in, accepts bearer auth, and invalidates a logged-out session", async () => {
    const response = await request("/api/auth/login", undefined, "POST", { username: " SEAT_HOST ", password });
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
    await result(await request("/api/games", host, "POST", { seatCount: 2 }, { Origin: "https://other.test" }), 403);
    await result(await request("/api/auth/register", undefined, "POST", { content: "a".repeat(17_000) }), 413);
    const makeStream = () => new ReadableStream<Uint8Array>({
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
    const login = (value: string, ip: string) => request("/api/auth/login", undefined, "POST",
      { username: guest.username, password: value }, { "X-Test-Client-IP": ip });
    for (let i = 0; i < 8; i++) await result(await login("wrong sample password", "192.0.2.1"), 401);
    await result(await login(password, "192.0.2.1"), 429);
    await result(await login(password, "192.0.2.2"));
  });

  test("reuses the lobby link and assigns the final human seat exactly once during a race", async () => {
    const { game, inviteUrl } = await create(4, [{ seat: 3 }]);
    const lobby = lobbyPath(inviteUrl!);
    expect(await result(await request(lobby))).toMatchObject({ gameId: game.id, openSeats: 2, seatCount: 4 });
    await result(await request(lobby + "/claim", host, "POST"), 409);
    await join(inviteUrl!, guest);
    expect(await result(await request(lobby))).toMatchObject({ openSeats: 1 });
    const extra = await register("seat_extra");
    const contenders = [rival, extra];
    const claims = await Promise.all(contenders.map((actor) => request(lobby + "/claim", actor, "POST")));
    expect(claims.map(({ status }) => status).sort()).toEqual([200, 409]);
    const won = claims.findIndex((claim) => claim.status === 200);
    const accepted = await result<{ game: View }>(claims[won]);
    expect(accepted.game).toMatchObject({ status: "active", currentSeat: 0, yourSeat: 2 });
    expect(await result<{ games: unknown[] }>(await request("/api/games", contenders[won]))).toMatchObject({
      games: expect.arrayContaining([expect.objectContaining({ id: game.id, currentSeat: 0, yourSeat: 2 })]),
    });
    await result(await request(gamePath(game), contenders[1 - won]), 404);
    await result(await request(lobby), 404);
  });

  test("rotates and closes invites and allows only the host to start with AI fill", async () => {
    const first = await create(3);
    await join(first.inviteUrl!, guest);
    await result(await request(gamePath(first.game, "/start"), guest, "POST", { fillWithAi: true }), 403);
    await result(await request(gamePath(first.game, "/start"), host, "POST", {}), 409);
    const rotated = await result<{ inviteUrl: string }>(await request(gamePath(first.game, "/lobby"), host, "POST"));
    expect(rotated.inviteUrl).not.toBe(first.inviteUrl);
    await result(await request(lobbyPath(first.inviteUrl!)), 404);
    await result(await request(lobbyPath(rotated.inviteUrl)));
    await result(await request(gamePath(first.game, "/lobby"), host, "DELETE"));
    await result(await request(lobbyPath(rotated.inviteUrl) + "/claim", rival, "POST"), 409);
    const { game } = await result<{ game: View }>(await request(gamePath(first.game, "/start"), host, "POST",
      { fillWithAi: true, aiLevel: "easy" }));
    expect(game).toMatchObject({ currentSeat: 0, status: "active", seats: [
      { kind: "human" }, { kind: "human" }, { kind: "ai", aiLevel: "easy" },
    ] });
  });

  test("checks order and concurrency, replays events, and rotates the starting seat", async () => {
    const { game, inviteUrl } = await create(2);
    await join(inviteUrl!, guest);
    expect(await result(await submit(game, guest, 1), 409)).toMatchObject({ code: "out_of_turn" });
    expect(await result(await submit(game, host, 1, [99]), 422)).toMatchObject({ code: "illegal_actions" });
    const results = await Promise.all([submit(game, host, 1), submit(game, host, 1)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await result(results.find(({ status }) => status === 409)!, 409)).toMatchObject({ code: "stale_turn" });
    const roundTwo = await result<{ game: View }>(await submit(game, guest, 2));
    expect(roundTwo.game).toMatchObject({ expectedTurn: 3, currentSeat: 1, round: 2 });
    await result(await submit(game, guest, 3, [2]));
    expect(await events(game, 1)).toMatchObject({
      latestTurn: 3, hasMoreTurns: false,
      turns: [
        { seat: 1, round: 1, turn: 2, events: [{ type: "added", amount: 3 }] },
        { seat: 1, round: 2, turn: 3, events: [{ type: "added", amount: 2 }] },
      ],
    });
    const polled = await result(await request(gamePath(game, "/poll?since=2"), guest));
    expect(polled).toMatchObject({ game: { expectedTurn: 4, currentSeat: 0, yourSeat: 1 }, turns: [{ turn: 3 }] });
  });

  test("pins rules, stores snapshots, and makes a committed request safe to retry", async () => {
    const { game, inviteUrl } = await create(2);
    await join(inviteUrl!, guest);
    const path = gamePath(game, "/turns");
    await result(await request(path, host, "POST", { expectedTurn: 1, actions: [3], rulesVersion: "other" }), 409);
    const body = { expectedTurn: 1, actions: [3], rulesVersion: "race-v1", requestId: "submission-1" };
    const accepted = await result(await request(path, host, "POST", body));
    await result(await submit(game, guest, 2, [1]));
    expect(await result(await request(path, host, "POST", body))).toEqual(accepted);
    expect(await result(await request(path, host, "POST", { ...body, actions: [2] }), 409)).toMatchObject({
      code: "request_id_reused",
    });
    expect(await result(await request(gamePath(game, "/snapshot?turn=1"), guest))).toEqual({
      turn: 1, rulesVersion: "race-v1", state: { totals: [3, 0] },
    });
    expect((await events(game)).turns[0]).toMatchObject({ actions: [3], seed: expect.any(Number) });
  });

  test("plays AI turns immediately, persists the final score, and stops at game over", async () => {
    const { game, inviteUrl } = await create(2, [{ seat: 1 }]);
    expect(inviteUrl).toBeNull();
    expect(game.currentSeat).toBe(0);
    const first = await result<{ game: View }>(await submit(game, host, 1));
    expect(first.game).toMatchObject({ expectedTurn: 4, currentSeat: 0, state: { totals: [3, 6] } });
    await result(await submit(game, host, 4));
    const finished = await result<{ game: View }>(await submit(game, host, 5));
    expect(finished.game).toMatchObject({ status: "completed", scores: [9, 12], currentSeat: null, deadline: null });
    expect((await events(game)).turns.map(({ kind }) => kind)).toEqual([
      "human", "ai", "ai", "human", "human", "ai", "ai",
    ]);
    await result(await submit(game, host, 8), 409);
  });

  test("sends turn and reminder notices from real alarms, passes expired turns, and restores a dropped seat", async () => {
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-seat",
      keys: { p256dh: "B" + "A".repeat(86), auth: "A".repeat(22) },
    };
    const path = "/api/push/subscriptions";
    await result(await request(path, host, "POST", subscription), 201);
    const directory = (env as TestEnv).DIRECTORY.getByName("global");
    const { game, inviteUrl } = await create(2);
    const joined = await join(inviteUrl!, guest);
    expect(joined.game.deadline).toBeTypeOf("number");
    await vi.waitFor(async () => {
      expect((await directory.deliveries()).filter(({ message }) => message.gameId === game.id))
        .toMatchObject([
          { subscription, message: { turn: 1, kind: "your_turn", userId: host.id } },
          { subscription, message: { turn: 1, kind: "deadline_soon", userId: host.id } },
        ]);
    }, { timeout: 5000 });
    await result(await request(path, host, "DELETE", { endpoint: subscription.endpoint }));
    await vi.waitFor(async () => {
      expect(await view(game)).toMatchObject({ expectedTurn: 2, currentSeat: 1, seats: [{ missedTurns: 1 }, {}] });
    }, { timeout: 6500 });
    expect((await events(game)).turns[0]).toMatchObject({ kind: "timeout", events: [{ type: "passed", seat: 0 }] });
    await result(await submit(game, guest, 2, [1]));
    await result(await submit(game, guest, 3, [1]));
    await vi.waitFor(async () => {
      expect(await view(game)).toMatchObject({ expectedTurn: 6, currentSeat: 1, seats: [
        { userId: host.id, kind: "ai", status: "dropped", missedTurns: 2 }, {},
      ] });
    }, { timeout: 6500 });
    expect((await events(game, 3)).turns.map(({ kind }) => kind)).toEqual(["timeout", "ai"]);
    expect(await result(await request(gamePath(game, "/reclaim"), host, "POST"))).toMatchObject({
      game: { seats: [{ kind: "ai", reclaimPending: true }, {}] },
    });
    await result(await submit(game, guest, 6, [1]));
    await result(await submit(game, guest, 7, [1]));
    expect(await view(game)).toMatchObject({ expectedTurn: 8, currentSeat: 0, seats: [
      { kind: "human", status: "active", missedTurns: 0, reclaimPending: false }, {},
    ] });
    await result(await submit(game, host, 8, [1]));
    expect((await directory.deliveries()).filter(({ message }) => message.gameId === game.id)).toHaveLength(2);
  });

  test("persists and broadcasts seat chat through hibernation, and enforces membership, length, and rate", async () => {
    const { game, inviteUrl } = await create(3);
    await join(inviteUrl!, guest);
    const socketPath = `/ws/games/${game.id}`;
    const upgrade = { Upgrade: "websocket", Origin: origin };
    await result(await request(socketPath, rival, "GET", undefined, upgrade), 404);
    await result(await request(socketPath, guest, "GET", undefined, { ...upgrade, Origin: "https://other.test" }), 403);
    const connected = await request(socketPath, guest, "GET", undefined, upgrade);
    expect(connected.status).toBe(101);
    const socket = connected.webSocket!;
    const messages: unknown[] = [];
    socket.addEventListener("message", ({ data }) => { messages.push(JSON.parse(String(data))); });
    socket.accept();
    try {
      await vi.waitFor(() => expect(messages[0]).toMatchObject({ type: "game.ready", gameId: game.id, yourSeat: 1 }));
      const games = (env as TestEnv).GAMES;
      await evictDurableObject(games.getByName(game.id));

      const path = gamePath(game, "/messages");
      await result(await request(path, rival), 404);
      await result(await request(path, rival, "POST", { text: "Hi" }), 404);
      await result(await request(path, host, "POST", { text: "x".repeat(501) }), 400);
      const sent = await result<{ message: ChatMessage }>(await request(path, host, "POST", { text: "  Welcome!  " }), 201);
      expect(sent.message).toMatchObject({ seat: 0, userId: host.id, text: "Welcome!", sentAt: expect.any(Number) });
      await vi.waitFor(() => expect(messages[1]).toMatchObject({ type: "chat.message", message: sent.message }));
      const reply = await result<{ message: ChatMessage }>(await request(path, guest, "POST", { text: "Hi" }), 201);
      const polled = await result(await request(`${path}?sinceId=${sent.message.id}`, guest));
      expect(polled).toEqual({ messages: [reply.message], hasMoreMessages: false });
      for (let i = 0; i < 4; i++) await result(await request(path, host, "POST", { text: "A follow-up" }), 201);
      expect(await result(await request(path, host, "POST", { text: "Too soon" }), 429)).toMatchObject({
        code: "chat_rate_limited",
      });
    } finally {
      socket.close();
    }
  });

  test("does not commit Game storage on unknown IDs or invalid creates, and still migrates existing games", async () => {
    const games = (env as TestEnv).GAMES;
    const missingGetId = crypto.randomUUID();
    const missingWsId = crypto.randomUUID();
    const invalidCreateId = crypto.randomUUID();

    await result(await request(`/api/games/${missingGetId}`, host), 404);
    await result(await request(`/ws/games/${missingWsId}`, host, "GET", undefined, {
      Upgrade: "websocket", Origin: origin,
    }), 404);
    await result(await request("/api/games", host, "POST", { title: "Bad", seatCount: 99 }), 400);
    const invalidDirect = await games.getByName(invalidCreateId).fetch(new Request(origin + "/create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Westbound-Game": invalidCreateId,
        "X-Westbound-User": host.id,
        "X-Westbound-Invite-Hash": "unused-hash",
      },
      body: JSON.stringify({ title: "Bad", seatCount: 99 }),
    }));
    await result(invalidDirect, 400);

    const emptySize = await runInDurableObject(games.getByName(crypto.randomUUID()), (_instance, state) => state.storage.sql.databaseSize);
    for (const id of [missingGetId, missingWsId, invalidCreateId]) {
      const stateInfo = await runInDurableObject(games.getByName(id), (_instance, state) => ({
        size: state.storage.sql.databaseSize,
        tables: state.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray(),
      }));
      expect(stateInfo).toEqual({ size: emptySize, tables: [] });
    }

    const legacyId = crypto.randomUUID();
    const legacyMatch: Match = {
      id: legacyId, title: "Legacy game", hostId: host.id,
      seats: [
        { seat: 0, kind: "human", userId: host.id, aiLevel: null, status: "active", missedTurns: 0, reclaimPending: false },
        { seat: 1, kind: "human", userId: null, aiLevel: null, status: "active", missedTurns: 0, reclaimPending: false },
      ],
      status: "waiting", inviteHash: null, config: { seatCount: 2, options: null }, seed: "legacy-secret",
      rulesVersion: "race-v1", state: null, scores: null, turn: 0, deadline: null, reminded: false, notice: null,
      timing: { turnMs: 2200, reminderLeadMs: 500, maxMisses: 2 }, revision: 1, lastActivity: Date.now(),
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
      messages: [], hasMoreMessages: false,
    });
  });

  test("retries directory publish in alarm for waiting and completed games even if rules version changed", async () => {
    const games = (env as TestEnv).GAMES;
    const owner = await register("alarm_owner", "192.0.2.21");
    const waiting = await result<{ game: View }>(
      await request("/api/games", owner, "POST", { title: "Waiting original", seatCount: 2 }), 201,
    );
    const completed = await result<{ game: View }>(
      await request("/api/games", owner, "POST", { title: "Completed original", seatCount: 2, aiSeats: [{ seat: 1 }] }), 201,
    );
    await result(await submit(completed.game, owner, 1));
    await result(await submit(completed.game, owner, 4));
    await result(await submit(completed.game, owner, 5));

    for (const [game, updatedTitle] of [[waiting.game, "Waiting retried"], [completed.game, "Completed retried"]] as const) {
      const stub = games.getByName(game.id);
      await runInDurableObject(stub, async (instance, state) => {
        const row = state.storage.sql.exec<{ match_json: string }>("SELECT match_json FROM game WHERE singleton = 1").one();
        const match = JSON.parse(row.match_json) as Match;
        match.rulesVersion = "retired-v0";
        match.title = updatedTitle;
        match.revision += 1;
        state.storage.sql.exec("UPDATE game SET match_json = ?, published_revision = 0 WHERE singleton = 1", JSON.stringify(match));
        await instance.alarm();
        const after = state.storage.sql.exec<{ published_revision: number }>(
          "SELECT published_revision FROM game WHERE singleton = 1",
        ).one();
        expect(after.published_revision).toBe(match.revision);
      });
    }

    const listed = await result<{ games: { id: string; title: string }[] }>(await request("/api/games", owner));
    expect(listed.games).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: waiting.game.id, title: "Waiting retried" }),
      expect.objectContaining({ id: completed.game.id, title: "Completed retried" }),
    ]));
  });

  test("derives deterministic one-way turn seeds without exposing the master secret", async () => {
    const owner = await register("seed_owner", "192.0.2.22");
    const { game } = await result<{ game: View }>(
      await request("/api/games", owner, "POST", { title: "Seeded match", seatCount: 2, aiSeats: [{ seat: 1 }] }), 201,
    );
    await result(await submit(game, owner, 1, [1]));
    const log = await result<{ turns: TurnRecord[] }>(await request(gamePath(game, "/events?since=0"), owner));
    expect(log.turns.length).toBeGreaterThanOrEqual(3);
    const [s1, s2, s3] = log.turns.map((turn) => turn.seed);
    expect((s1 + 0x9e3779b9) >>> 0).not.toBe(s2);
    expect((s2 + 0x9e3779b9) >>> 0).not.toBe(s3);
    expect("seed" in game).toBe(false);

    const games = (env as TestEnv).GAMES;
    const masterSeed = await runInDurableObject(games.getByName(game.id), (_instance, state) => {
      const row = state.storage.sql.exec<{ match_json: string }>("SELECT match_json FROM game WHERE singleton = 1").one();
      return (JSON.parse(row.match_json) as Match).seed;
    });
    const replayed = await deriveTurnSeeds(masterSeed, 1, 3);
    expect([replayed.get(1), replayed.get(2), replayed.get(3)]).toEqual([s1, s2, s3]);
  });

  test("deletes push subscriptions bound to a logged-out session while preserving other sessions", async () => {
    const owner = await register("push_owner", "192.0.2.23");
    const loginRes = await request("/api/auth/login", undefined, "POST",
      { username: owner.username, password }, { "X-Test-Client-IP": "192.0.2.23" });
    const stolenSession: Actor = { ...owner, cookie: loginRes.headers.get("Set-Cookie")!.split(";")[0] };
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

    const { game } = await result<{ game: View }>(
      await request("/api/games", owner, "POST", { title: "Push logout test", seatCount: 2, aiSeats: [{ seat: 1 }] }), 201,
    );
    const directory = (env as TestEnv).DIRECTORY.getByName("global");
    await vi.waitFor(async () => {
      const sent = (await directory.deliveries()).filter(({ message }) => message.gameId === game.id && message.kind === "your_turn");
      expect(sent).toHaveLength(1);
      expect(sent[0].subscription.endpoint).toBe(keptSub.endpoint);
    }, { timeout: 5000 });
    await result(await request("/api/push/subscriptions", owner, "DELETE", { endpoint: keptSub.endpoint }));
  });

  test("attaches session metadata to WebSockets and closes sockets older than one hour on broadcast", async () => {
    const owner = await register("ws_owner", "192.0.2.24");
    const secondLogin = await request("/api/auth/login", undefined, "POST",
      { username: owner.username, password }, { "X-Test-Client-IP": "192.0.2.24" });
    const freshActor: Actor = { ...owner, cookie: secondLogin.headers.get("Set-Cookie")!.split(";")[0] };
    await result(secondLogin);

    const { game } = await result<{ game: View }>(
      await request("/api/games", owner, "POST", { title: "WS expiry test", seatCount: 2 }), 201,
    );
    const upgrade = { Upgrade: "websocket", Origin: origin };
    const staleRes = await request(`/ws/games/${game.id}`, owner, "GET", undefined, upgrade);
    const freshRes = await request(`/ws/games/${game.id}`, freshActor, "GET", undefined, upgrade);
    expect(staleRes.status).toBe(101);
    expect(freshRes.status).toBe(101);
    const staleWs = staleRes.webSocket!;
    const freshWs = freshRes.webSocket!;
    const staleMessages: unknown[] = [];
    const freshMessages: unknown[] = [];
    let staleClosed: { code: number } | null = null;
    staleWs.addEventListener("message", ({ data }) => { staleMessages.push(JSON.parse(String(data))); });
    staleWs.addEventListener("close", (event) => { staleClosed = { code: event.code }; });
    freshWs.addEventListener("message", ({ data }) => { freshMessages.push(JSON.parse(String(data))); });
    staleWs.accept();
    freshWs.accept();
    try {
      await vi.waitFor(() => {
        expect(staleMessages).toHaveLength(1);
        expect(freshMessages).toHaveLength(1);
      });
      const staleHash = await sha256(owner.cookie.split("=")[1]);
      const freshHash = await sha256(freshActor.cookie.split("=")[1]);
      const games = (env as TestEnv).GAMES;
      await runInDurableObject(games.getByName(game.id), (_instance, state) => {
        const sockets = state.getWebSockets();
        expect(sockets).toHaveLength(2);
        const byHash = new Map(sockets.map((socket) => {
          const att = socket.deserializeAttachment() as { userId: string; sessionHash: string; issuedAt: number };
          return [att.sessionHash, { socket, att }] as const;
        }));
        const staleEntry = byHash.get(staleHash);
        const freshEntry = byHash.get(freshHash);
        expect(staleEntry?.att).toMatchObject({ userId: owner.id, sessionHash: staleHash, issuedAt: expect.any(Number) });
        expect(freshEntry?.att).toMatchObject({ userId: owner.id, sessionHash: freshHash, issuedAt: expect.any(Number) });
        staleEntry!.socket.serializeAttachment({ ...staleEntry!.att, issuedAt: Date.now() - 3_600_001 });
      });

      await result(await request(gamePath(game, "/messages"), owner, "POST", { text: "Broadcast check" }), 201);
      await vi.waitFor(() => {
        expect(staleClosed).toEqual({ code: 4001 });
        expect(freshMessages).toHaveLength(2);
      });
      expect(staleMessages).toHaveLength(1);
      expect(freshMessages[1]).toMatchObject({ type: "chat.message", message: { text: "Broadcast check" } });
    } finally {
      staleWs.close();
      freshWs.close();
    }
  });

  test("caps hosted waiting/active games at 10 and rate-limits game creation to 20 per hour", async () => {
    const capUser = await register("cap_owner", "192.0.2.25");
    const activeGame = await result<{ game: View }>(
      await request("/api/games", capUser, "POST", { title: "Active 0", seatCount: 2, aiSeats: [{ seat: 1 }] }), 201,
    );
    for (let i = 1; i < 10; i++) {
      await result(await request("/api/games", capUser, "POST", { title: `Waiting ${i}`, seatCount: 2 }), 201);
    }
    expect(await result(
      await request("/api/games", capUser, "POST", { title: "Over cap", seatCount: 2 }), 409,
    )).toMatchObject({ code: "hosted_game_limit" });

    // Completing one hosted game frees a slot.
    await result(await submit(activeGame.game, capUser, 1));
    await result(await submit(activeGame.game, capUser, 4));
    await result(await submit(activeGame.game, capUser, 5));
    await result(await request("/api/games", capUser, "POST", { title: "Freed slot", seatCount: 2 }), 201);

    const rateUser = await register("rate_owner", "192.0.2.26");
    for (let i = 0; i < 11; i++) {
      const created = await result<{ game: View }>(
        await request("/api/games", rateUser, "POST", { title: `Fast ${i}`, seatCount: 2, aiSeats: [{ seat: 1 }] }), 201,
      );
      await result(await submit(created.game, rateUser, 1));
      await result(await submit(created.game, rateUser, 4));
      await result(await submit(created.game, rateUser, 5));
    }
    for (let i = 0; i < 9; i++) {
      await result(await request("/api/games", rateUser, "POST", { title: `Open ${i}`, seatCount: 2 }), 201);
    }
    expect(await result(
      await request("/api/games", rateUser, "POST", { title: "Rate limited", seatCount: 2 }), 429,
    )).toMatchObject({ code: "rate_limited" });
  });
});
