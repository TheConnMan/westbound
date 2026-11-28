import { env, evictDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, test, vi } from "vitest";
import type { Env } from "../src/adapters/contracts";
import type { Seat, TurnRecord } from "../src/domain/game";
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

async function register(username: string): Promise<Actor> {
  const response = await request("/api/auth/register", undefined, "POST", { username, displayName: username, password });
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
});
