import { env, SELF } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import type { Env } from "../src/adapters/contracts";
import worker from "./worker-entry";
import {
  create,
  events,
  gamePath,
  origin,
  register,
  request,
  result,
  snapshot,
  submit,
  type View,
} from "./helpers";

const SECRET = "test-admin-token";

function runtime(secret: string | undefined): Env {
  return new Proxy(env as object, {
    get(target, property) {
      if (property === "ADMIN_TOKEN") return secret;
      return Reflect.get(target, property, target);
    },
  }) as Env;
}

function callAdmin(
  path: string,
  options: { secret?: string | undefined; token?: string; method?: string; ip?: string; cookie?: string } = {},
) {
  const method = options.method ?? "GET";
  const headers = new Headers({ "X-Test-Client-IP": options.ip ?? "192.0.2.80" });
  if (options.token !== undefined) headers.set("Authorization", `Bearer ${options.token}`);
  if (options.cookie !== undefined) headers.set("Cookie", options.cookie);
  if (method !== "GET" && method !== "HEAD") headers.set("Origin", origin);
  return worker.fetch(new Request(`${origin}${path}`, { method, headers }), runtime(options.secret));
}

describe("admin reads", () => {
  test("hides every admin route when the secret is absent or the token is wrong", async () => {
    const host = await register("admin_absent_host", "192.0.2.70");
    const { game } = await create(host, 2, [{ seat: 1 }]);
    const paths = [
      "/api/admin/games",
      `/api/admin/games/${game.id}/events`,
      `/api/admin/games/${game.id}/snapshot`,
    ];
    for (const path of paths) {
      const absent = await request(path, undefined, "GET", undefined, { Authorization: `Bearer ${SECRET}` });
      expect(absent.status).toBe(404);
      expect(await absent.json()).toEqual({ code: "not_found", error: "Not found" });
      const unset = await callAdmin(path, { secret: undefined, token: SECRET, ip: "192.0.2.71" });
      expect(unset.status).toBe(404);
    }
    const wrongs = ["nope", "x".repeat(80), host.cookie.split("=")[1] ?? ""];
    for (const token of wrongs) {
      const response = await callAdmin("/api/admin/games?since=0", {
        secret: SECRET,
        token,
        ip: "192.0.2.72",
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: "not_found", error: "Not found" });
    }
    const cookieOnly = await callAdmin(`/api/admin/games/${game.id}/events`, { secret: SECRET, ip: "192.0.2.72", cookie: host.cookie });
    expect(cookieOnly.status).toBe(404);
  });

  test("lists and reads a game the caller is not seated in, and does not expose chat or writes", async () => {
    const host = await register("admin_host", "192.0.2.73");
    const stranger = await register("admin_stranger", "192.0.2.74");
    const created = await create(host, 2, [{ seat: 1 }], "Admin sample");
    expect(created.game.status).toBe("active");
    expect(created.game.expectedTurn).not.toBeNull();
    const played = await result<{ game: View }>(await submit(created.game, host, created.game.expectedTurn ?? 1, []));
    const latest = (await events(played.game, host)).latestTurn;
    expect(latest).toBeGreaterThan(0);
    await result(await request(gamePath(played.game, "/replay-ack"), host, "POST", { turn: latest }));
    const phrase = "canal-plan-should-stay-private";
    await result(await request(gamePath(played.game, "/messages"), host, "POST", { text: phrase }), 201);
    await result(await request(gamePath(played.game), stranger), 404);

    const listed = await result<{
      games: {
        id: string; title: string; status: string; seatCount: number; seatKinds: string[];
        createdAt: number; lastActivity: number; turn: number; replayCursors: number[];
      }[];
      hasMore: boolean;
    }>(await callAdmin("/api/admin/games?since=0", { secret: SECRET, token: SECRET }));
    const row = listed.games.find((game) => game.id === played.game.id);
    expect(row).toMatchObject({
      title: "Admin sample",
      status: "active",
      seatCount: 2,
      seatKinds: ["human", "ai"],
      turn: latest,
      replayCursors: [latest, 0],
    });
    expect(row?.createdAt).toBeGreaterThan(0);
    expect(row?.lastActivity).toBeGreaterThanOrEqual(row?.createdAt ?? 0);
    const older = listed.games.filter((game) => game.lastActivity < (row?.lastActivity ?? 0));
    expect(listed.games.indexOf(row!)).toBeLessThan(older.length === 0 ? listed.games.length : listed.games.indexOf(older[0]!));

    const memberEvents = await events(played.game, host);
    const adminEvents = await result<{ turns: { completedAt: number }[] }>(
      await callAdmin(`/api/admin/games/${played.game.id}/events?since=0`, { secret: SECRET, token: SECRET }),
    );
    expect(adminEvents).toEqual(memberEvents);
    expect(JSON.stringify(adminEvents)).not.toContain(phrase);
    expect(adminEvents.turns[0]?.completedAt).toBeGreaterThan(0);
    const since = await result(
      await callAdmin(`/api/admin/games/${played.game.id}/events?since=${latest}`, { secret: SECRET, token: SECRET }),
    );
    expect(since).toEqual(await events(played.game, host, latest));

    const memberSnapshot = await snapshot(played.game, host, 0);
    const adminSnapshot = await result(
      await callAdmin(`/api/admin/games/${played.game.id}/snapshot?turn=0`, { secret: SECRET, token: SECRET }),
    );
    expect(adminSnapshot).toEqual(memberSnapshot);
    expect(await result(await callAdmin(`/api/admin/games/${played.game.id}/snapshot`, { secret: SECRET, token: SECRET })))
      .toEqual(await snapshot(played.game, host));

    for (const path of [
      `/api/admin/games/${played.game.id}/messages`,
      `/api/admin/games/${played.game.id}/poll`,
      `/api/admin/games/${played.game.id}`,
    ]) {
      const hidden = await callAdmin(path, { secret: SECRET, token: SECRET });
      expect(hidden.status).toBe(404);
      expect(await hidden.json()).toEqual({ code: "not_found", error: "Not found" });
    }
    const memberChat = await result<{ messages: { text: string }[] }>(
      await request(gamePath(played.game, "/messages?sinceId=0"), host),
    );
    expect(memberChat.messages.some((message) => message.text === phrase)).toBe(true);

    for (const [method, path] of [
      ["POST", "/api/admin/games"],
      ["DELETE", `/api/admin/games/${played.game.id}`],
      ["POST", `/api/admin/games/${played.game.id}/events`],
      ["DELETE", `/api/admin/games/${played.game.id}/snapshot`],
    ] as const) {
      const denied = await callAdmin(path, { secret: SECRET, token: SECRET, method });
      expect(denied.status).toBe(404);
      expect(await denied.json()).toEqual({ code: "not_found", error: "Not found" });
    }
    expect((await events(played.game, host)).latestTurn).toBe(latest);
  });

  test("rate limits admin requests like logins", async () => {
    const ip = "192.0.2.75";
    for (let attempt = 0; attempt < 60; attempt++) {
      const response = await callAdmin("/api/admin/games?since=0", { secret: SECRET, token: SECRET, ip });
      expect(response.status).toBe(200);
      await response.json();
    }
    const limited = await callAdmin("/api/admin/games?since=0", { secret: SECRET, token: SECRET, ip });
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ code: "rate_limited", error: "Too many attempts; try again later" });
  });
});
