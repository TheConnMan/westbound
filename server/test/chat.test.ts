import { env, evictDurableObject, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { sha256 } from "../src/adapters/crypto";
import type { ChatMessage } from "../src/domain/chat";
import {
  create,
  gamePath,
  join,
  origin,
  password,
  register,
  request,
  result,
  type Actor,
  type TestEnv,
} from "./helpers";

let host: Actor;
let guest: Actor;
let rival: Actor;

beforeAll(async () => {
  [host, guest, rival] = await Promise.all([
    register("chat_host"),
    register("chat_guest"),
    register("chat_rival"),
  ]);
});

describe("Human game chat and WebSocket broadcasts", () => {
  test("persists and broadcasts seat chat through hibernation, and enforces membership, length, and rate", async () => {
    const { game, inviteUrl } = await create(host, 3);
    await join(inviteUrl!, guest);
    const socketPath = `/ws/games/${game.id}`;
    const upgrade = { Upgrade: "websocket", Origin: origin };
    await result(await request(socketPath, rival, "GET", undefined, upgrade), 404);
    await result(
      await request(socketPath, guest, "GET", undefined, { ...upgrade, Origin: "https://other.test" }),
      403,
    );
    const connected = await request(socketPath, guest, "GET", undefined, upgrade);
    expect(connected.status).toBe(101);
    const socket = connected.webSocket!;
    const messages: unknown[] = [];
    socket.addEventListener("message", ({ data }) => {
      messages.push(JSON.parse(String(data)));
    });
    socket.accept();
    try {
      await vi.waitFor(() =>
        expect(messages[0]).toMatchObject({ type: "game.ready", gameId: game.id, yourSeat: 1 }),
      );
      const games = (env as TestEnv).GAMES;
      await evictDurableObject(games.getByName(game.id));

      const path = gamePath(game, "/messages");
      await result(await request(path, rival), 404);
      await result(await request(path, rival, "POST", { text: "Hi" }), 404);
      await result(await request(path, host, "POST", { text: "x".repeat(501) }), 400);
      const sent = await result<{ message: ChatMessage }>(
        await request(path, host, "POST", { text: "  Welcome!  " }),
        201,
      );
      expect(sent.message).toMatchObject({
        seat: 0,
        userId: host.id,
        text: "Welcome!",
        sentAt: expect.any(Number),
      });
      await vi.waitFor(() =>
        expect(messages[1]).toMatchObject({ type: "chat.message", message: sent.message }),
      );
      const reply = await result<{ message: ChatMessage }>(
        await request(path, guest, "POST", { text: "Hi" }),
        201,
      );
      const polled = await result(await request(`${path}?sinceId=${sent.message.id}`, guest));
      expect(polled).toEqual({ messages: [reply.message], hasMoreMessages: false });
      for (let i = 0; i < 4; i++) {
        await result(await request(path, host, "POST", { text: "A follow-up" }), 201);
      }
      expect(
        await result(await request(path, host, "POST", { text: "Too soon" }), 429),
      ).toMatchObject({
        code: "chat_rate_limited",
      });
    } finally {
      socket.close();
    }
  });

  test("attaches session metadata to WebSockets and closes sockets older than one hour on broadcast", async () => {
    const owner = await register("chat_ws_owner", "192.0.2.24");
    const secondLogin = await request(
      "/api/auth/login",
      undefined,
      "POST",
      { username: owner.username, password },
      { "X-Test-Client-IP": "192.0.2.24" },
    );
    const freshActor: Actor = { ...owner, cookie: secondLogin.headers.get("Set-Cookie")!.split(";")[0] };
    await result(secondLogin);

    const { game } = await create(owner, 2, undefined, "WS expiry test");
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
    staleWs.addEventListener("message", ({ data }) => {
      staleMessages.push(JSON.parse(String(data)));
    });
    staleWs.addEventListener("close", (event) => {
      staleClosed = { code: event.code };
    });
    freshWs.addEventListener("message", ({ data }) => {
      freshMessages.push(JSON.parse(String(data)));
    });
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
        const byHash = new Map(
          sockets.map((socket) => {
            const att = socket.deserializeAttachment() as {
              userId: string;
              sessionHash: string;
              issuedAt: number;
            };
            return [att.sessionHash, { socket, att }] as const;
          }),
        );
        const staleEntry = byHash.get(staleHash);
        const freshEntry = byHash.get(freshHash);
        expect(staleEntry?.att).toMatchObject({
          userId: owner.id,
          sessionHash: staleHash,
          issuedAt: expect.any(Number),
        });
        expect(freshEntry?.att).toMatchObject({
          userId: owner.id,
          sessionHash: freshHash,
          issuedAt: expect.any(Number),
        });
        staleEntry!.socket.serializeAttachment({
          ...staleEntry!.att,
          issuedAt: Date.now() - 3_600_001,
        });
      });

      await result(
        await request(gamePath(game, "/messages"), owner, "POST", { text: "Broadcast check" }),
        201,
      );
      await vi.waitFor(() => {
        expect(staleClosed).toEqual({ code: 4001 });
        expect(freshMessages).toHaveLength(2);
      });
      expect(staleMessages).toHaveLength(1);
      expect(freshMessages[1]).toMatchObject({
        type: "chat.message",
        message: { text: "Broadcast check" },
      });
    } finally {
      staleWs.close();
      freshWs.close();
    }
  });
});
