import { DurableObject } from "cloudflare:workers";
import { DEFAULT_AI_CHAT_MAX_PER_DAY, DEFAULT_AI_CHAT_MAX_PER_GAME } from "../domain/chat";
import type { Notifier, PushMessage, PushSubscription } from "../domain/ports";
import type { Env, GameProjection, PublicUser } from "./contracts";
import { derivePassword, randomToken, sha256, verifyPassword } from "./crypto";
import { ApiError, badRequest, handle, json, notFound, readJson } from "./http";
import { migrate } from "./migrations";
import { DIRECTORY_MIGRATIONS } from "./schema";

const SESSION_COOKIE = "westbound_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const AI_CHAT_DAILY_RETENTION_DAYS = 30;
const IP_ATTEMPT_LIMIT = 60;
const IP_ATTEMPT_WINDOW_MS = 15 * MINUTE;
const ADMIN_LIST_CAP = 100;

function aiChatLimit(value: string | undefined, defaultValue: number): number {
  const parsed = value === undefined || value === "" ? defaultValue : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 1_000_000) {
    throw new Error("Invalid AI chat cap setting");
  }
  return parsed;
}

function utcDayOf(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

type UserRow = { id: string; username: string; display_name: string; password_salt: string; password_hash: string };
type Attempt = { attempts: number; window_started_at: number; blocked_until: number };

function publicUser(user: UserRow): PublicUser {
  return { id: user.id, username: user.username, displayName: user.display_name };
}

function usernameOf(value: unknown): string {
  const username = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(username)) badRequest("Username must be 3 to 24 letters, numbers, dashes, or underscores");
  return username;
}

function sessionCookie(token: string, seconds: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
}

export function requestClientIp(request: Request, headerName: string | undefined): string {
  return request.headers.get(headerName ?? "CF-Connecting-IP")?.slice(0, 128) || "unknown";
}

function cursorNumber(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function mergeReplayCursors(stored: string | null, incoming: readonly number[]): string {
  let previous: unknown = [];
  if (stored) {
    try {
      previous = JSON.parse(stored) as unknown;
    } catch {
      previous = [];
    }
  }
  const prior = Array.isArray(previous) ? previous : [];
  const width = Math.max(prior.length, incoming.length);
  const merged: number[] = [];
  for (let index = 0; index < width; index++) {
    merged.push(Math.max(cursorNumber(prior[index]), cursorNumber(incoming[index])));
  }
  return JSON.stringify(merged);
}

function parseStringList(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseCursorList(value: string): number[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(cursorNumber) : [];
  } catch {
    return [];
  }
}

export function sessionToken(request: Request): string | null {
  const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const cookie = request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  const token = bearer ?? cookie;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function pushEndpoint(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) badRequest("Invalid push endpoint");
  let url: URL;
  try { url = new URL(value); } catch { badRequest("Invalid push endpoint"); }
  const host = url.hostname;
  const allowed = host === "fcm.googleapis.com" || host.endsWith(".push.services.mozilla.com") ||
    host === "web.push.apple.com" || host.endsWith(".web.push.apple.com") || host.endsWith(".notify.windows.com");
  if (!allowed || url.protocol !== "https:" || url.port || url.username || url.password || url.hash) {
    badRequest("Unsupported push endpoint");
  }
  return url.href;
}

function subscriptionFrom(body: Record<string, unknown>): PushSubscription {
  const endpoint = pushEndpoint(body.endpoint);
  const keys = body.keys as PushSubscription["keys"] | undefined;
  if (!keys || typeof keys.p256dh !== "string" || !/^B[A-Za-z0-9_-]{86}$/.test(keys.p256dh) ||
    typeof keys.auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)) {
    badRequest("Invalid push subscription keys");
  }
  const expirationTime = body.expirationTime ?? null;
  if (expirationTime !== null && (typeof expirationTime !== "number" || !Number.isSafeInteger(expirationTime) ||
    expirationTime <= Date.now())) {
    badRequest("Invalid push subscription expiry");
  }
  return { endpoint, expirationTime, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

const UNSAFE_NAME_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export class DirectoryObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env, private readonly notifier: Notifier) {
    super(ctx, env);
    migrate(ctx.storage, DIRECTORY_MIGRATIONS);
  }

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  async fetch(request: Request): Promise<Response> {
    return handle(async () => {
      const path = new URL(request.url).pathname;
      const key = `${request.method} ${path}`;
      switch (key) {
        case "POST /api/auth/register": return this.register(request);
        case "POST /api/auth/login": return this.login(request);
        case "POST /api/auth/logout": return this.logout(request);
        case "GET /api/me": return json({ user: await this.requireUser(request) });
        case "GET /api/games": return this.listGames(request);
        case "GET /api/push/key": return json({ publicKey: this.env.VAPID_PUBLIC_KEY ?? null });
        case "POST /api/push/subscriptions": return this.subscribe(request);
        case "DELETE /api/push/subscriptions": return this.unsubscribe(request);
        default: return notFound();
      }
    });
  }

  async authenticateSession(token: string | null): Promise<{ user: PublicUser; sessionHash: string } | null> {
    if (!token) return null;
    const sessionHash = await sha256(token);
    const user = this.sql.exec<UserRow>(`
      SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE token_hash = ? AND expires_at > ?
    `, sessionHash, Date.now()).toArray()[0];
    return user ? { user: publicUser(user), sessionHash } : null;
  }

  async authenticate(token: string | null): Promise<PublicUser | null> {
    return (await this.authenticateSession(token))?.user ?? null;
  }

  allowGameCreate(userId: string): { ok: true } | { ok: false; status: 409 | 429; code: string; error: string } {
    try {
      this.consumeRateLimit(`create-game:${userId}`, 20, HOUR);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        return { ok: false, status: 429, code: error.code, error: error.message };
      }
      throw error;
    }
    const { count } = this.sql.exec<{ count: number }>(`
      SELECT COUNT(*) AS count FROM game_index
      WHERE user_id = ? AND your_seat = 0 AND status IN ('waiting', 'active')
    `, userId).one();
    if (count >= 10) {
      return { ok: false, status: 409, code: "hosted_game_limit", error: "Finish an existing hosted game before creating another" };
    }
    return { ok: true };
  }

  findLobby(hash: string): string | null {
    return this.sql.exec<{ game_id: string }>("SELECT game_id FROM game_projection WHERE invite_hash = ?", hash)
      .toArray()[0]?.game_id ?? null;
  }

  protected aiChatLimits(): { maxPerGame: number; maxPerDay: number } {
    return {
      maxPerGame: aiChatLimit(this.env.AI_CHAT_MAX_PER_GAME, DEFAULT_AI_CHAT_MAX_PER_GAME),
      maxPerDay: aiChatLimit(this.env.AI_CHAT_MAX_PER_DAY, DEFAULT_AI_CHAT_MAX_PER_DAY),
    };
  }

  consumeAiChatQuota(gameId: string, now = Date.now()): boolean {
    const { maxPerGame, maxPerDay } = this.aiChatLimits();
    if (maxPerGame <= 0 || maxPerDay <= 0) return false;
    const utcDay = utcDayOf(now);
    const retentionCutoff = utcDayOf(now - AI_CHAT_DAILY_RETENTION_DAYS * DAY);
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM ai_chat_daily_usage WHERE utc_day < ?", retentionCutoff);
      const gameCount = this.sql.exec<{ replies: number }>(
        "SELECT replies FROM ai_chat_game_usage WHERE game_id = ?", gameId,
      ).toArray()[0]?.replies ?? 0;
      if (gameCount >= maxPerGame) return false;
      const dayCount = this.sql.exec<{ replies: number }>(
        "SELECT replies FROM ai_chat_daily_usage WHERE utc_day = ?", utcDay,
      ).toArray()[0]?.replies ?? 0;
      if (dayCount >= maxPerDay) return false;
      this.sql.exec(`
        INSERT INTO ai_chat_game_usage (game_id, replies) VALUES (?, 1)
        ON CONFLICT(game_id) DO UPDATE SET replies = replies + 1
      `, gameId);
      this.sql.exec(`
        INSERT INTO ai_chat_daily_usage (utc_day, replies) VALUES (?, 1)
        ON CONFLICT(utc_day) DO UPDATE SET replies = replies + 1
      `, utcDay);
      return true;
    });
  }

  syncGame(game: GameProjection): void {
    const notice = this.ctx.storage.transactionSync(() => {
      const previous = this.sql.exec<{ revision: number; last_notice: number; replay_cursors: string }>(
        "SELECT revision, last_notice, replay_cursors FROM game_projection WHERE game_id = ?", game.id,
      ).toArray()[0];
      if (previous && previous.revision >= game.revision) return null;
      const noticeNumber = game.notice ? game.notice.turn * 2 + Number(game.notice.kind === "deadline_soon") : 0;
      const lastNotice = previous?.last_notice ?? 0;
      const cursors = mergeReplayCursors(previous?.replay_cursors ?? null, game.replayCursors);
      this.sql.exec(`
        INSERT INTO game_projection (
          game_id, revision, invite_hash, last_notice, title, status, seat_count, seat_kinds,
          created_at, last_activity, turn, replay_cursors
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(game_id) DO UPDATE SET
          revision = excluded.revision, invite_hash = excluded.invite_hash, last_notice = excluded.last_notice,
          title = excluded.title, status = excluded.status, seat_count = excluded.seat_count,
          seat_kinds = excluded.seat_kinds,
          created_at = CASE WHEN game_projection.created_at > 0 THEN game_projection.created_at ELSE excluded.created_at END,
          last_activity = excluded.last_activity, turn = excluded.turn, replay_cursors = excluded.replay_cursors
      `, game.id, game.revision, game.inviteHash, Math.max(lastNotice, noticeNumber),
        game.title, game.status, game.seatCount, JSON.stringify(game.seatKinds),
        game.createdAt, game.lastActivity, game.turn, cursors);
      this.sql.exec("DELETE FROM game_index WHERE game_id = ?", game.id);
      for (const member of game.members) {
        this.sql.exec(`
          INSERT INTO game_index (user_id, game_id, title, status, current_seat, your_seat, last_activity)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `, member.userId, game.id, game.title, game.status, game.currentSeat, member.seat, game.lastActivity);
      }
      return noticeNumber > lastNotice ? game.notice : null;
    });
    if (notice) this.ctx.waitUntil(this.deliver({ ...notice, gameId: game.id, title: game.title }));
  }

  private async requireSession(request: Request): Promise<{ user: PublicUser; sessionHash: string }> {
    const session = await this.authenticateSession(sessionToken(request));
    if (!session) throw new ApiError(401, "sign_in_required", "Sign in required");
    return session;
  }

  private async requireUser(request: Request): Promise<PublicUser> {
    return (await this.requireSession(request)).user;
  }

  private async register(request: Request): Promise<Response> {
    const body = await readJson(request);
    const username = usernameOf(body.username);
    // Control and bidirectional or invisible format characters would garble every other player's screen.
    const displayName = typeof body.displayName === "string"
      ? body.displayName.replace(UNSAFE_NAME_CHARS, "").trim().replace(/\s+/g, " ")
      : "";
    const password = body.password;
    if (displayName.length < 1 || displayName.length > 40) badRequest("Display name must be 1 to 40 characters");
    if (typeof password !== "string" || password.length < 12 || password.length > 128) {
      badRequest("Password must be 12 to 128 characters");
    }
    this.consumeRateLimit(`register:${this.clientIp(request)}`, 10, HOUR);
    const user = { id: randomToken(16), username, displayName };
    const salt = randomToken(16);
    const passwordHash = await derivePassword(password, salt);
    const token = randomToken(32);
    const hash = await sha256(token);
    this.ctx.storage.transactionSync(() => {
      if (this.sql.exec("SELECT 1 FROM users WHERE username = ?", username).toArray().length) {
        throw new ApiError(409, "username_taken", "That username is already taken");
      }
      this.sql.exec("INSERT INTO users VALUES (?, ?, ?, ?, ?)", user.id, username, displayName, salt, passwordHash);
      this.storeSession(user.id, hash);
    });
    return this.sessionResponse(user, token, 201);
  }

  private async login(request: Request): Promise<Response> {
    const body = await readJson(request);
    const username = usernameOf(body.username);
    const ip = this.clientIp(request);
    const attemptKey = `login:${username}:${ip}`;
    this.consumeRateLimit(`login-ip:${ip}`, IP_ATTEMPT_LIMIT, IP_ATTEMPT_WINDOW_MS);
    this.assertNotLocked(attemptKey);
    const user = this.sql.exec<UserRow>("SELECT * FROM users WHERE username = ?", username).toArray()[0];
    const password = typeof body.password === "string" && body.password.length >= 12 && body.password.length <= 128
      ? body.password : null;
    let valid = false;
    if (user && password !== null) valid = await verifyPassword(password, user.password_salt, user.password_hash);
    else await derivePassword(password ?? "invalid-password", "AAAAAAAAAAAAAAAAAAAAAA");
    this.assertNotLocked(attemptKey);
    if (!user || !valid) {
      this.recordLoginFailure(attemptKey);
      throw new ApiError(401, "invalid_credentials", "Invalid username or password");
    }
    const token = randomToken(32);
    const hash = await sha256(token);
    this.ctx.storage.transactionSync(() => {
      this.assertNotLocked(attemptKey);
      this.sql.exec("DELETE FROM login_attempts WHERE attempt_key = ?", attemptKey);
      this.storeSession(user.id, hash);
    });
    return this.sessionResponse(publicUser(user), token, 200);
  }

  private async logout(request: Request): Promise<Response> {
    const token = sessionToken(request);
    if (token) {
      const hash = await sha256(token);
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM subscriptions WHERE session_hash = ?", hash);
        this.sql.exec("DELETE FROM sessions WHERE token_hash = ?", hash);
      });
    }
    const response = json({ ok: true });
    response.headers.append("Set-Cookie", sessionCookie("", 0));
    return response;
  }

  private storeSession(userId: string, hash: string): void {
    const now = Date.now();
    this.sql.exec("DELETE FROM sessions WHERE expires_at <= ?", now);
    this.sql.exec("INSERT INTO sessions VALUES (?, ?, ?)", hash, userId, now + SESSION_SECONDS * 1000);
  }

  private sessionResponse(user: PublicUser, token: string, status: number): Response {
    const response = json({ user }, status);
    response.headers.append("Set-Cookie", sessionCookie(token, SESSION_SECONDS));
    return response;
  }

  private clientIp(request: Request): string {
    return requestClientIp(request, this.env.CLIENT_IP_HEADER);
  }

  allowAdminRequest(ip: string): { ok: true } | { ok: false; status: 429; code: string; error: string } {
    try {
      this.consumeRateLimit(`admin-ip:${ip.slice(0, 128) || "unknown"}`, IP_ATTEMPT_LIMIT, IP_ATTEMPT_WINDOW_MS);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        return { ok: false, status: 429, code: error.code, error: error.message };
      }
      throw error;
    }
    return { ok: true };
  }

  listAdminGames(since: number): {
    games: {
      id: string; title: string; status: string; seatCount: number; seatKinds: string[];
      createdAt: number; lastActivity: number; turn: number; replayCursors: number[];
    }[];
    hasMore: boolean;
  } {
    const rows = this.sql.exec<{
      id: string; title: string; status: string; seatCount: number; seatKinds: string;
      createdAt: number; lastActivity: number; turn: number; replayCursors: string;
    }>(`
      SELECT game_id AS id, title, status, seat_count AS seatCount, seat_kinds AS seatKinds,
        created_at AS createdAt, last_activity AS lastActivity, turn, replay_cursors AS replayCursors
      FROM game_projection
      WHERE last_activity > ?
      ORDER BY last_activity DESC, game_id DESC
      LIMIT ?
    `, since, ADMIN_LIST_CAP + 1).toArray();
    const hasMore = rows.length > ADMIN_LIST_CAP;
    return {
      hasMore,
      games: rows.slice(0, ADMIN_LIST_CAP).map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        seatCount: row.seatCount,
        seatKinds: parseStringList(row.seatKinds),
        createdAt: row.createdAt,
        lastActivity: row.lastActivity,
        turn: row.turn,
        replayCursors: parseCursorList(row.replayCursors),
      })),
    };
  }

  noteReplayCursor(gameId: string, seat: number, turn: number): void {
    if (!Number.isSafeInteger(seat) || seat < 0 || seat > 5) return;
    if (!Number.isSafeInteger(turn) || turn < 0) return;
    this.ctx.storage.transactionSync(() => {
      const row = this.sql.exec<{ replay_cursors: string }>(
        "SELECT replay_cursors FROM game_projection WHERE game_id = ?", gameId,
      ).toArray()[0];
      if (!row) return;
      const incoming = Array.from({ length: seat + 1 }, () => 0);
      incoming[seat] = turn;
      this.sql.exec(
        "UPDATE game_projection SET replay_cursors = ? WHERE game_id = ?",
        mergeReplayCursors(row.replay_cursors, incoming), gameId,
      );
    });
  }

  private attempt(attemptKey: string): Attempt | undefined {
    return this.sql.exec<Attempt>("SELECT * FROM login_attempts WHERE attempt_key = ?", attemptKey).toArray()[0];
  }

  private assertNotLocked(attemptKey: string): void {
    if ((this.attempt(attemptKey)?.blocked_until ?? 0) > Date.now()) this.rateLimited();
  }

  private rateLimited(): never {
    throw new ApiError(429, "rate_limited", "Too many attempts; try again later");
  }

  private saveAttempt(key: string, attempts: number, started: number, blocked: number): void {
    this.sql.exec(`
      INSERT INTO login_attempts VALUES (?, ?, ?, ?) ON CONFLICT(attempt_key) DO UPDATE SET
      attempts = excluded.attempts, window_started_at = excluded.window_started_at, blocked_until = excluded.blocked_until
    `, key, attempts, started, blocked);
  }

  private recordLoginFailure(key: string): void {
    const now = Date.now();
    const existing = this.attempt(key);
    const inWindow = existing && now - existing.window_started_at < 15 * MINUTE;
    const failures = inWindow ? existing.attempts + 1 : 1;
    this.saveAttempt(key, failures, inWindow ? existing.window_started_at : now, failures >= 8 ? now + 15 * MINUTE : 0);
  }

  private consumeRateLimit(key: string, limit: number, windowMs: number): void {
    const now = Date.now();
    this.sql.exec("DELETE FROM login_attempts WHERE window_started_at <= ? AND blocked_until <= ?", now - HOUR, now);
    const existing = this.attempt(key);
    if (existing && existing.blocked_until > now) this.rateLimited();
    const inWindow = existing && now - existing.window_started_at < windowMs;
    const attempts = inWindow ? existing.attempts + 1 : 1;
    const started = inWindow ? existing.window_started_at : now;
    const blocked = attempts > limit ? started + windowMs : 0;
    this.saveAttempt(key, attempts, started, blocked);
    if (blocked > now) this.rateLimited();
  }

  private async listGames(request: Request): Promise<Response> {
    const user = await this.requireUser(request);
    const games = this.sql.exec(`
      SELECT game_id AS id, title, status, current_seat AS currentSeat,
        your_seat AS yourSeat, last_activity AS lastActivity
      FROM game_index WHERE user_id = ? ORDER BY last_activity DESC, game_id
    `, user.id).toArray();
    return json({ games });
  }

  private async subscribe(request: Request): Promise<Response> {
    const { user, sessionHash } = await this.requireSession(request);
    const subscription = subscriptionFrom(await readJson(request));
    this.ctx.storage.transactionSync(() => {
      const existing = this.sql.exec<{ user_id: string }>("SELECT user_id FROM subscriptions WHERE endpoint = ?",
        subscription.endpoint).toArray()[0];
      const { count } = this.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM subscriptions WHERE user_id = ?",
        user.id).one();
      if (existing?.user_id !== user.id && count >= 10) {
        throw new ApiError(409, "subscription_limit", "Remove a push subscription before adding another");
      }
      this.sql.exec(`
        INSERT INTO subscriptions (endpoint, user_id, subscription, session_hash) VALUES (?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET
          user_id = excluded.user_id, subscription = excluded.subscription, session_hash = excluded.session_hash
      `, subscription.endpoint, user.id, JSON.stringify(subscription), sessionHash);
    });
    return json({ ok: true }, 201);
  }

  private async unsubscribe(request: Request): Promise<Response> {
    const user = await this.requireUser(request);
    const endpoint = pushEndpoint((await readJson(request)).endpoint);
    this.sql.exec("DELETE FROM subscriptions WHERE endpoint = ? AND user_id = ?", endpoint, user.id);
    return json({ ok: true });
  }

  private async deliver(message: PushMessage): Promise<void> {
    const rows = this.sql.exec<{ endpoint: string; subscription: string }>(`
      SELECT endpoint, subscription FROM subscriptions WHERE user_id = ?
    `, message.userId).toArray();
    await Promise.all(rows.map(async (row) => {
      try {
        const subscription = JSON.parse(row.subscription) as PushSubscription;
        if (await this.notifier.send(subscription, message) === "expired") {
          this.sql.exec("DELETE FROM subscriptions WHERE endpoint = ? AND user_id = ? AND subscription = ?",
            row.endpoint, message.userId, row.subscription);
        }
      } catch {
        console.warn("Westbound push delivery failed");
      }
    }));
  }
}
