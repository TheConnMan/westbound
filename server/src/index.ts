import { AiChatResponder, directoryChatBudget } from "./adapters/ai-chat";
import { AnthropicChatClient } from "./adapters/anthropic-chat";
import { directory, type Env } from "./adapters/contracts";
import { randomToken, sha256 } from "./adapters/crypto";
import { DirectoryObject, sessionToken } from "./adapters/directory";
import { GameObject } from "./adapters/game-object";
import { ApiError, assertSameOrigin, handle, json, notFound, readBoundedBody } from "./adapters/http";
import { noopChatResponder } from "./adapters/noop-chat";
import { VapidNotifier } from "./adapters/vapid";
import { westboundRules } from "./adapters/westbound-rules";
import type { ChatResponder } from "./domain/chat";
import type { Notifier } from "./domain/ports";

function notifierFrom(env: Env): Notifier {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey || !privateKey || !subject) {
    return { async send() { return "disabled"; } };
  }
  return new VapidNotifier({ publicKey, privateKey, subject });
}

export function chatResponderFrom(env: Env): ChatResponder {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return noopChatResponder;
  return new AiChatResponder(new AnthropicChatClient({ apiKey }), directoryChatBudget(env));
}

export class Directory extends DirectoryObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env, notifierFrom(env));
  }
}

export class Game extends GameObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env, westboundRules, chatResponderFrom(env));
  }
}

const DIRECTORY_ROUTES = new Set([
  "POST /api/auth/register", "POST /api/auth/login", "POST /api/auth/logout",
  "GET /api/me", "GET /api/games", "GET /api/push/key", "POST /api/push/subscriptions", "DELETE /api/push/subscriptions",
]);

const GAME_ROUTES: Record<string, string> = {
  "GET view": "/view", "GET snapshot": "/snapshot", "GET events": "/events", "GET poll": "/poll",
  "POST start": "/start", "POST turns": "/turns", "POST reclaim": "/reclaim",
  "GET messages": "/messages", "POST messages": "/messages",
  "POST lobby": "/lobby", "DELETE lobby": "/lobby", "POST replay-ack": "/replay-ack",
};

async function requireSession(request: Request, env: Env) {
  const session = await directory(env).authenticateSession(sessionToken(request));
  if (!session) throw new ApiError(401, "sign_in_required", "Sign in required");
  return session;
}

async function requireUser(request: Request, env: Env): Promise<string> {
  return (await requireSession(request, env)).user.id;
}

type Member = { id: string; displayName: string };

async function forward(request: Request, env: Env, id: string, target: string, user: string | Member | null,
  inviteHash: string | null = null, sessionHash: string | null = null) {
  const userId = typeof user === "string" ? user : user?.id ?? null;
  const url = new URL(request.url);
  url.pathname = target;
  const headers = new Headers();
  for (const header of ["Content-Type", "Upgrade"]) {
    const value = request.headers.get(header);
    if (value !== null) headers.set(header, value);
  }
  headers.set("X-Westbound-Game", id);
  if (userId) headers.set("X-Westbound-User", userId);
  // The seat's display name travels with the requests that seat someone (create and claim). Header values are
  // ASCII only, so it is percent-encoded.
  if (user && typeof user !== "string") headers.set("X-Westbound-Display-Name", encodeURIComponent(user.displayName));
  if (inviteHash) headers.set("X-Westbound-Invite-Hash", inviteHash);
  if (sessionHash) headers.set("X-Westbound-Session-Hash", sessionHash);
  return env.GAMES.getByName(id).fetch(new Request(url, { method: request.method, headers, body: await readBoundedBody(request) }));
}

async function issueInvite(request: Request, env: Env, id: string, user: string | Member, target: "/create" | "/lobby") {
  const token = randomToken(32);
  const hash = await sha256(token);
  const response = await forward(request, env, id, target, user, hash);
  if (!response.ok) return response;
  const body = await response.json<{ game: { lobbyOpen: boolean } }>();
  const inviteUrl = body.game.lobbyOpen ? new URL(`/join/${token}`, env.PUBLIC_ORIGIN).href : null;
  return json({ ...body, inviteUrl }, response.status);
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  const { method } = request;
  const key = `${method} ${pathname}`;
  if (key === "GET /api/health") return json({ ok: true });
  if ((method !== "GET" && method !== "HEAD") || pathname.startsWith("/ws/")) {
    assertSameOrigin(request, env.PUBLIC_ORIGIN);
  }

  if (DIRECTORY_ROUTES.has(key)) {
    if (!request.body) return directory(env).fetch(request);
    const headers = new Headers(request.headers);
    headers.delete("Content-Length");
    const body = await readBoundedBody(request);
    return directory(env).fetch(new Request(request.url, { method, headers, body }));
  }
  if (key === "POST /api/games") {
    const { user } = await requireSession(request, env);
    const allowed = await directory(env).allowGameCreate(user.id);
    if (!allowed.ok) throw new ApiError(allowed.status, allowed.code, allowed.error);
    return issueInvite(request, env, crypto.randomUUID(), user, "/create");
  }

  const invite = /^\/api\/lobbies\/([A-Za-z0-9_-]{43})(\/claim)?$/.exec(pathname);
  if (invite && ((!invite[2] && method === "GET") || (invite[2] && method === "POST"))) {
    const claimant = method === "POST" ? (await requireSession(request, env)).user : null;
    const hash = await sha256(invite[1]);
    const id = await directory(env).findLobby(hash);
    if (!id) {
      if (method === "POST") throw new ApiError(409, "lobby_closed", "This lobby link is no longer available");
      return notFound();
    }
    return forward(request, env, id, method === "POST" ? "/claim" : "/lobby", claimant, hash);
  }

  const gameMatch = /^\/api\/games\/([a-f0-9-]{36})(?:\/([a-z]+(?:-[a-z]+)?))?$/.exec(pathname);
  const target = gameMatch && GAME_ROUTES[`${method} ${gameMatch[2] ?? "view"}`];
  if (gameMatch && target) {
    const userId = await requireUser(request, env);
    if (method === "POST" && target === "/lobby") return issueInvite(request, env, gameMatch[1], userId, target);
    return forward(request, env, gameMatch[1], target, userId);
  }

  const socket = /^\/ws\/games\/([a-f0-9-]{36})$/.exec(pathname);
  if (socket && method === "GET") {
    const session = await requireSession(request, env);
    return forward(request, env, socket[1], "/ws", session.user.id, null, session.sessionHash);
  }
  return notFound();
}

export default {
  fetch(request, env) {
    return handle(() => route(request, env));
  },
} satisfies ExportedHandler<Env>;
