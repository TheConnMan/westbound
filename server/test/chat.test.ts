import { env, evictDurableObject, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { botIntent, formatMoney, NODE_BY_ID } from "../../packages/engine/src/index.ts";
import {
  AiChatResponder,
  railroadIdentityFor,
  sanitizeChatText,
  selectResponderSeat,
} from "../src/adapters/ai-chat";
import {
  ANTHROPIC_API_VERSION,
  ANTHROPIC_CHAT_MODEL,
  ANTHROPIC_MESSAGES_URL,
  AnthropicChatClient,
} from "../src/adapters/anthropic-chat";
import type { Env } from "../src/adapters/contracts";
import { sha256 } from "../src/adapters/crypto";
import { FakeChatClient } from "../src/adapters/fake-chat-client";
import { noopChatResponder } from "../src/adapters/noop-chat";
import type { ChatContext, ChatMessage } from "../src/domain/chat";
import { chatResponderFrom } from "../src/index";
import {
  create,
  gamePath,
  join,
  origin,
  password,
  register,
  request,
  result,
  submit,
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
        kind: "human",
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

describe("AI seat chat replies, grounding, and spend caps", () => {
  test("replies when addressed by seat or company name, broadcasts and pages like human chat, and grounds prompt in public state and botIntent only", async () => {
    const dir = (env as TestEnv).DIRECTORY.getByName("global");
    await dir.setAiChatLimits(null);
    await dir.resetAiChatUsage();

    const { game } = await create(host, 3, [
      { seat: 1, level: "standard" },
      { seat: 2, level: "easy" },
    ], "Baron Banter");
    // Advance one human turn so AI seats take turns and produce public turn events.
    await result(await submit(game, host, 1, []));

    const gameStub = (env as TestEnv).GAMES.getByName(game.id);
    await gameStub.setNextChatReply(
      '  "Seat 2: **We hold our line** and watch the freight ledger closely."  ',
    );

    const upgrade = { Upgrade: "websocket", Origin: origin };
    const connected = await request(`/ws/games/${game.id}`, host, "GET", undefined, upgrade);
    expect(connected.status).toBe(101);
    const socket = connected.webSocket!;
    const wsEvents: Array<{ type: string; message?: ChatMessage }> = [];
    socket.addEventListener("message", ({ data }) => {
      wsEvents.push(JSON.parse(String(data)));
    });
    socket.accept();

    try {
      await vi.waitFor(() => expect(wsEvents[0]?.type).toBe("game.ready"));

      const msgPath = gamePath(game, "/messages");
      const sent = await result<{ message: ChatMessage }>(
        await request(msgPath, host, "POST", { text: "Seat 2, what are you eyeing next?" }),
        201,
      );
      expect(sent.message).toMatchObject({ seat: 0, kind: "human", userId: host.id });

      // Wait for AI reply broadcast over WebSocket
      await vi.waitFor(() => {
        const aiBroadcast = wsEvents.find((e) => e.type === "chat.message" && e.message?.kind === "ai");
        expect(aiBroadcast?.message).toMatchObject({
          seat: 1,
          kind: "ai",
          userId: null,
          text: "We hold our line and watch the freight ledger closely.",
          sentAt: expect.any(Number),
        });
      });

      // Verify stored & paged via both /messages and /poll
      const paged = await result<{ messages: ChatMessage[]; hasMoreMessages: boolean }>(
        await request(`${msgPath}?sinceId=${sent.message.id}`, host),
      );
      expect(paged.hasMoreMessages).toBe(false);
      expect(paged.messages).toHaveLength(1);
      expect(paged.messages[0]).toMatchObject({
        seat: 1,
        kind: "ai",
        userId: null,
        text: "We hold our line and watch the freight ledger closely.",
      });

      const polled = await result<{ messages: ChatMessage[]; hasMoreMessages: boolean }>(
        await request(gamePath(game, `/poll?since=0&sinceId=${sent.message.id}`), host),
      );
      expect(polled.messages).toEqual(paged.messages);

      // Verify prompt sent to FakeChatClient contains public state + botIntent + formatMoney, and NO private data
      const prompts = await gameStub.chatPrompts();
      expect(prompts).toHaveLength(1);
      const prompt = prompts[0]!;
      const fullPrompt = `${prompt.system}\n${prompt.user}`;

      expect(fullPrompt).not.toContain(host.id);
      expect(fullPrompt).not.toContain(host.username);
      expect(fullPrompt).not.toContain(guest.id);
      expect(fullPrompt).not.toContain(guest.username);
      expect(fullPrompt).not.toContain(host.cookie);
      expect(fullPrompt).not.toContain("westbound_session");
      expect(fullPrompt).not.toContain("ANTHROPIC_API_KEY");

      const currentView = await result<{ game: { state: NonNullable<typeof game.state> } }>(
        await request(gamePath(game), host),
      );
      const seat1State = currentView.game.state.seats[1]!;
      const seat1Intent = botIntent(currentView.game.state, 1, "standard");
      expect(prompt.user).toContain(formatMoney(seat1State.cash));
      expect(prompt.user).toContain("Your Real Intent");
      if (seat1Intent.targetCorridors.length > 0) {
        const target = seat1Intent.targetCorridors[0]!;
        expect(prompt.user).toContain(NODE_BY_ID[target.endpoints[0]].name);
        expect(prompt.user).toContain(formatMoney(target.cost));
      }

      // Addressing Seat 3 by company name routes specifically to Seat 3 (seat index 2)
      const seat2Company = railroadIdentityFor(currentView.game.state, 2).companyName;
      await gameStub.setNextChatReply("Our surveyors are busy on the grade, nothing more to say.");
      const sent2 = await result<{ message: ChatMessage }>(
        await request(msgPath, host, "POST", { text: `${seat2Company}, holding steady?` }),
        201,
      );
      await vi.waitFor(async () => {
        const after = await result<{ messages: ChatMessage[] }>(
          await request(`${msgPath}?sinceId=${sent2.message.id}`, host),
        );
        expect(after.messages).toHaveLength(1);
        expect(after.messages[0]).toMatchObject({ seat: 2, kind: "ai", userId: null });
      });

      // Confirm AI reply did NOT trigger another AI reply (only 2 prompts total for 2 human messages)
      expect(await gameStub.chatPrompts()).toHaveLength(2);
    } finally {
      socket.close();
    }
  });

  test("enforces per-game and per-UTC-day spend caps silently and resets daily quota on the next UTC day", async () => {
    const dir = (env as TestEnv).DIRECTORY.getByName("global");
    await dir.resetAiChatUsage();
    await dir.setAiChatLimits({ maxPerGame: 2, maxPerDay: 3 });

    try {
      const { game: gameA } = await create(host, 2, [{ seat: 1, level: "standard" }], "Cap Game A");
      const { game: gameB } = await create(host, 2, [{ seat: 1, level: "standard" }], "Cap Game B");
      const stubA = (env as TestEnv).GAMES.getByName(gameA.id);
      const stubB = (env as TestEnv).GAMES.getByName(gameB.id);

      // Game A gets 2 replies, then hits per-game cap (2) and stays quiet on message 3.
      for (let i = 1; i <= 2; i++) {
        const posted = await result<{ message: ChatMessage }>(
          await request(gamePath(gameA, "/messages"), host, "POST", { text: `Seat 2, check ${i}?` }),
          201,
        );
        await vi.waitFor(async () => {
          const after = await result<{ messages: ChatMessage[] }>(
            await request(`${gamePath(gameA, "/messages")}?sinceId=${posted.message.id}`, host),
          );
          expect(after.messages).toHaveLength(1);
          expect(after.messages[0].kind).toBe("ai");
        });
      }

      const cappedMsg = await result<{ message: ChatMessage }>(
        await request(gamePath(gameA, "/messages"), host, "POST", { text: "Seat 2, one more?" }),
        201,
      );
      await new Promise((r) => setTimeout(r, 120));
      const afterCapA = await result<{ messages: ChatMessage[] }>(
        await request(`${gamePath(gameA, "/messages")}?sinceId=${cappedMsg.message.id}`, host),
      );
      expect(afterCapA.messages).toEqual([]);
      expect(await stubA.chatPrompts()).toHaveLength(2);

      // Game B gets 1 reply (global daily total now 3), then hits per-day cap (3) on its 2nd message.
      const b1 = await result<{ message: ChatMessage }>(
        await request(gamePath(gameB, "/messages"), host, "POST", { text: "Seat 2, hello?" }),
        201,
      );
      await vi.waitFor(async () => {
        const after = await result<{ messages: ChatMessage[] }>(
          await request(`${gamePath(gameB, "/messages")}?sinceId=${b1.message.id}`, host),
        );
        expect(after.messages).toHaveLength(1);
      });

      const b2 = await result<{ message: ChatMessage }>(
        await request(gamePath(gameB, "/messages"), host, "POST", { text: "Seat 2, still there?" }),
        201,
      );
      await new Promise((r) => setTimeout(r, 120));
      const afterDailyCap = await result<{ messages: ChatMessage[] }>(
        await request(`${gamePath(gameB, "/messages")}?sinceId=${b2.message.id}`, host),
      );
      expect(afterDailyCap.messages).toEqual([]);
      expect(await stubB.chatPrompts()).toHaveLength(1);

      // Advancing past UTC midnight resets the daily counter while preserving per-game usage.
      const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
      expect(await dir.consumeAiChatQuota(gameA.id, tomorrow)).toBe(false); // gameA still at per-game cap (2)
      expect(await dir.consumeAiChatQuota(gameB.id, tomorrow)).toBe(true); // gameB had 1/2 and daily reset!
    } finally {
      await dir.setAiChatLimits(null);
      await dir.resetAiChatUsage();
    }
  });

  test("never replies to AI messages, respects human-directed messages, sanitizes output, and wires Anthropic/noop correctly", async () => {
    const { game } = await create(host, 3, [{ seat: 2, level: "standard" }], "Unit checks");
    await join(
      (await result<{ inviteUrl: string }>(await request(gamePath(game, "/lobby"), host, "POST"))).inviteUrl,
      guest,
    );
    const active = (await result<{ game: { state: NonNullable<typeof game.state>; seats: typeof game.seats } }>(
      await request(gamePath(game), host),
    )).game;

    const baseCtx: ChatContext = {
      gameId: game.id,
      status: "active",
      rulesVersion: active.state.rulesVersion,
      state: active.state as unknown as ChatContext["state"],
      scores: null,
      seats: active.seats.map(({ seat, kind, aiLevel, status }) => ({ seat, kind, aiLevel, status })),
      trigger: { id: 10, seat: 2, kind: "ai", text: "Seat 3, talking to myself?", sentAt: Date.now() },
      recentMessages: [],
      recentTurns: [],
    };

    // Never replies to its own or another AI's message
    const fakeClient = new FakeChatClient();
    const responder = new AiChatResponder(fakeClient, { async consume() { return true; } });
    expect(selectResponderSeat(baseCtx, active.state)).toBeNull();
    expect(await responder.reply(baseCtx)).toBeNull();
    expect(fakeClient.prompts).toHaveLength(0);

    // Addressing another human seat (Seat 2 is guest/human) keeps AI seat 3 quiet
    const toHuman: ChatContext = {
      ...baseCtx,
      trigger: { id: 11, seat: 0, kind: "human", text: "Seat 2, did you see that bridge?", sentAt: Date.now() },
    };
    expect(selectResponderSeat(toHuman, active.state)).toBeNull();

    // Post-processing strips markdown/prefixes and bounds output to 500 Unicode code points
    const longRaw = `Seat 2: **Headline** ` + "railroad ".repeat(80);
    const cleaned = sanitizeChatText(longRaw, 1, "Platte Valley Railroad");
    expect(cleaned).not.toContain("**");
    expect(cleaned.startsWith("Seat 2:")).toBe(false);
    expect([...cleaned].length).toBeLessThanOrEqual(500);

    // Composition root falls back to noopChatResponder when ANTHROPIC_API_KEY is absent
    const baseEnv = env as unknown as Env;
    expect(chatResponderFrom({ ...baseEnv, ANTHROPIC_API_KEY: undefined })).toBe(noopChatResponder);
    expect(chatResponderFrom({ ...baseEnv, ANTHROPIC_API_KEY: "   " })).toBe(noopChatResponder);
    expect(chatResponderFrom({ ...baseEnv, ANTHROPIC_API_KEY: "test-key" })).toBeInstanceOf(AiChatResponder);

    // AnthropicChatClient sends the expected Messages API request and handles failures safely
    const calls: { url: string; init: RequestInit }[] = [];
    const client = new AnthropicChatClient({
      apiKey: "test-key-never-logged",
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(JSON.stringify({ content: [{ type: "text", text: "Steel holds the pass." }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    });
    const text = await client.complete({ system: "sys", user: "usr", maxTokens: 120 });
    expect(text).toBe("Steel holds the pass.");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(ANTHROPIC_MESSAGES_URL);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("test-key-never-logged");
    expect(headers["anthropic-version"]).toBe(ANTHROPIC_API_VERSION);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      model: ANTHROPIC_CHAT_MODEL,
      max_tokens: 120,
      system: "sys",
      messages: [{ role: "user", content: "usr" }],
    });

    const failingClient = new AnthropicChatClient({
      apiKey: "test-key-never-logged",
      fetchImpl: (async () => new Response("rate limited", { status: 429 })) as typeof fetch,
    });
    expect(await failingClient.complete({ system: "sys", user: "usr", maxTokens: 120 })).toBeNull();

    // Without an injected fetch the client must call the global one unbound; workerd throws on a foreign `this`.
    const realFetch = globalThis.fetch;
    let globalCalls = 0;
    globalThis.fetch = async function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      globalCalls++;
      return new Response(JSON.stringify({ content: [{ type: "text", text: "Rails before dawn." }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    } as typeof fetch;
    try {
      const defaultClient = new AnthropicChatClient({ apiKey: "test-key-never-logged" });
      expect(await defaultClient.complete({ system: "sys", user: "usr", maxTokens: 120 })).toBe("Rails before dawn.");
      expect(globalCalls).toBe(1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
