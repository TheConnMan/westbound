import { DurableObject } from "cloudflare:workers";
import {
  CHAT_TEXT_LIMIT, CHAT_WINDOW_LIMIT, CHAT_WINDOW_MS,
  type ChatContext, type ChatMessage, type ChatResponder, type PublicChatMessage, type PublicTurnSummary,
} from "../domain/chat";
import {
  advanceBots, advanceClock, assertLobbyLink, claimSeat, createLobby, currentSeat,
  GameError, hostStart, openSeats, queueReclaim, roundOf, setLobbyLink, startIfFull, submitTurn,
  type Changes, type Match, type Seat, type SeedProvider, type Timing, type TurnRecord,
} from "../domain/game";
import { IllegalActions, type GameRules, type Json } from "../domain/ports";
import { sanitizeChatText } from "./ai-chat";
import { directory, type Env, type GameProjection } from "./contracts";
import { deriveTurnSeeds, randomToken, sha256 } from "./crypto";
import { ApiError, badRequest, cursor, handle, json, notFound, readJson } from "./http";
import { applyMigrations, migrate } from "./migrations";
import { GAME_MIGRATIONS } from "./schema";

type RequestReceipt = { userId: string; requestId: string; fingerprint: string };
type Edit = (match: Match, changes: Changes, now: number, seedFor: SeedProvider) => void;
type StoredGame = { match_json: string; published_revision: number };
type StoredMessage = { [Key in keyof ChatMessage]: ChatMessage[Key] };
type StoredPublicMessage = { [Key in keyof PublicChatMessage]: PublicChatMessage[Key] };
type StoredTurn = { turn: number; round: number; seat: number; kind: TurnRecord["kind"]; actions: string; seed: number; events: string; completedAt: number };
type SocketAttachment = { userId: string; sessionHash: string; issuedAt: number };

const PAGE_SIZE = 100;
const DISPLAY_NAME_LIMIT = 60;
const PUBLISH_RETRY_MS = 1000;
const WS_MAX_AGE_MS = 60 * 60 * 1000;

class MissingSeedError extends Error {}

function intSetting(value: string | undefined, defaultValue: number, min: number, max: number): number {
  const number = value === undefined ? defaultValue : Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new Error("Invalid timing settings");
  return number;
}

function timingFrom(env: Env): Timing {
  const turnMs = intSetting(env.TURN_DURATION_MS, 43_200_000, 2, 604_800_000);
  return {
    turnMs,
    reminderLeadMs: intSetting(env.REMINDER_LEAD_MS, Math.min(3_600_000, turnMs - 1), 1, turnMs - 1),
    maxMisses: intSetting(env.MAX_MISSED_TURNS, 2, 1, 100),
  };
}

function aiLevel(value: Json | undefined): string {
  if (value === undefined) return "standard";
  if (typeof value !== "string" || !/^[a-z0-9_-]{1,32}$/.test(value)) badRequest("Invalid AI level");
  return value;
}

function aiSeatsFrom(value: Json | undefined, seatCount: number): Map<number, string> {
  const aiSeats = new Map<number, string>();
  if (value === undefined) return aiSeats;
  if (!Array.isArray(value)) badRequest("Expected aiSeats to be an array");
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) badRequest("Invalid AI seat");
    const { seat, level } = item;
    if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 1 || seat >= seatCount || aiSeats.has(seat)) {
      badRequest("AI seats must be unique and cannot include seat 0");
    }
    aiSeats.set(seat, aiLevel(level));
  }
  return aiSeats;
}

// The Worker passes the seated user's display name on create and claim, percent-encoded.
function displayNameFrom(request: Request): string | null {
  const raw = request.headers.get("X-Westbound-Display-Name");
  if (raw === null) return null;
  let name: string;
  try {
    // Names registered before the Directory stripped these characters must not reach other players either.
    name = decodeURIComponent(raw).replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").trim();
  } catch {
    return null;
  }
  return name ? [...name].slice(0, DISPLAY_NAME_LIMIT).join("") : null;
}

function member(match: Match, userId: string): Seat {
  const seat = match.seats.find((candidate) => candidate.userId === userId);
  if (!seat) notFound();
  return seat;
}

function createdAtOf(match: Match): number {
  const value = match.createdAt;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  return match.lastActivity;
}

function convertGameError(error: GameError): ApiError {
  const status = error.code === "host_required" ? 403 : 409;
  return new ApiError(status, error.code, error.message);
}

export class GameObject extends DurableObject<Env> {
  private migrated = false;

  constructor(ctx: DurableObjectState, env: Env, private readonly rules: GameRules,
    private readonly chatResponder: ChatResponder) {
    super(ctx, env);
  }

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  private hasSchema(): boolean {
    if (this.migrated) return true;
    if (this.sql.databaseSize === 0) return false;
    const hasTable = this.sql.exec(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
    ).toArray().length > 0;
    if (!hasTable) return false;
    migrate(this.ctx.storage, GAME_MIGRATIONS);
    this.migrated = true;
    return true;
  }

  private ensureExisting(): void {
    if (!this.hasSchema()) notFound();
  }

  async fetch(request: Request): Promise<Response> {
    return handle(async () => {
      try {
        return await this.route(request);
      } catch (error) {
        if (error instanceof GameError) throw convertGameError(error);
        throw error;
      }
    });
  }

  private async route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const userId = request.headers.get("X-Westbound-User") ?? "";
    const hash = request.headers.get("X-Westbound-Invite-Hash");
    const { method } = request;
    const key = `${method} ${url.pathname}`;
    if (key === "POST /create") return this.create(request, userId, hash);
    const displayName = displayNameFrom(request);
    this.ensureExisting();
    if (key === "GET /lobby" || key === "POST /claim") {
      if (!hash) notFound();
      if (method === "POST") {
        const match = await this.edit((game) => {
          claimSeat(game, userId, hash);
          this.rememberName(userId, displayName);
        });
        return json({ game: this.view(match, userId) });
      }
      const match = this.load();
      try {
        assertLobbyLink(match, hash);
      } catch (error) {
        if (error instanceof GameError) notFound();
        throw error;
      }
      return json({ gameId: match.id, title: match.title, openSeats: openSeats(match).length, seatCount: match.seats.length });
    }

    switch (key) {
      case "POST /start": return this.start(request, userId);
      case "POST /lobby":
      case "DELETE /lobby": {
        const match = await this.edit((game) => {
          member(game, userId);
          setLobbyLink(game, userId, hash);
        });
        return json({ game: this.view(match, userId) });
      }
      case "POST /turns": return this.turn(request, userId);
      case "POST /reclaim": {
        const match = await this.edit((game) => queueReclaim(game, member(game, userId)));
        return json({ game: this.view(match, userId) });
      }
      case "POST /messages": return this.postMessage(request, userId);
      case "POST /replay-ack": return this.replayAck(request, userId);
    }

    const match = this.load();
    if (request.headers.get("X-Westbound-Admin") === "1") {
      if (key === "GET /events") return json(this.events(match, cursor(url.searchParams.get("since"), "since")));
      if (key === "GET /snapshot") {
        const turn = url.searchParams.get("turn");
        return json(this.snapshot(match, turn === null ? this.latestTurn(match) : cursor(turn, "turn")));
      }
      return notFound();
    }
    const seat = member(match, userId);
    switch (key) {
      case "GET /view": return json({ game: this.view(match, userId) });
      case "GET /events": return json(this.events(match, cursor(url.searchParams.get("since"), "since")));
      case "GET /snapshot": {
        const turn = url.searchParams.get("turn");
        return json(this.snapshot(match, turn === null ? this.latestTurn(match) : cursor(turn, "turn")));
      }
      case "GET /poll": return json({
        game: this.view(match, userId),
        ...this.events(match, cursor(url.searchParams.get("since"), "since")),
        ...this.messages(cursor(url.searchParams.get("sinceId"), "sinceId")),
      });
      case "GET /messages": return json(this.messages(cursor(url.searchParams.get("sinceId"), "sinceId")));
      case "GET /ws": return this.upgradeWebSocket(request, match, seat);
      default: return notFound();
    }
  }

  private async create(request: Request, userId: string, hash: string | null): Promise<Response> {
    const body = await readJson(request);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 80) badRequest("Title must be 1 to 80 characters");
    const seatCount = body.seatCount;
    if (typeof seatCount !== "number" || !Number.isInteger(seatCount) || seatCount < 2 || seatCount > 6) {
      badRequest("Seat count must be 2 to 6");
    }
    const aiSeats = aiSeatsFrom(body.aiSeats, seatCount);
    const id = request.headers.get("X-Westbound-Game");
    if (!userId || !id || !hash) notFound();
    const now = Date.now();
    const masterSeed = randomToken(32);
    const match = createLobby({
      id, title, hostId: userId, seed: masterSeed, rulesVersion: this.rules.version,
      config: { seatCount, options: body.config ?? null },
      timing: timingFrom(this.env), inviteHash: hash,
    }, seatCount, aiSeats, now);
    const seeds = openSeats(match).length === 0 ? await deriveTurnSeeds(masterSeed, 0, 25) : null;
    const seedFor: SeedProvider = (turn) => {
      const value = seeds?.get(turn);
      if (value === undefined) throw new Error(`Missing derived seed for turn ${turn}`);
      return value;
    };
    this.ctx.storage.transactionSync(() => {
      applyMigrations(this.sql, GAME_MIGRATIONS);
      if (this.sql.exec("SELECT 1 FROM game WHERE singleton = 1").toArray().length > 0) {
        throw new ApiError(409, "game_exists", "This game already exists");
      }
      const changes: Changes = { turns: [], snapshots: [] };
      startIfFull(match, this.rules, changes, seedFor);
      advanceBots(match, this.rules, changes, now, seedFor);
      this.persist(match, changes, now);
      this.rememberName(userId, displayNameFrom(request));
    });
    this.migrated = true;
    await this.publish();
    return json({ game: this.view(match, userId) }, 201);
  }

  private async start(request: Request, userId: string): Promise<Response> {
    const body = await readJson(request);
    if (body.fillWithAi !== undefined && typeof body.fillWithAi !== "boolean") badRequest("Invalid fillWithAi value");
    const level = aiLevel(body.aiLevel);
    const match = await this.edit((game) => {
      member(game, userId);
      hostStart(game, userId, body.fillWithAi === true, level);
    });
    return json({ game: this.view(match, userId) });
  }

  private async turn(request: Request, userId: string): Promise<Response> {
    const { expectedTurn, actions, requestId, rulesVersion } = await readJson(request);
    if (typeof expectedTurn !== "number" || !Number.isSafeInteger(expectedTurn) || expectedTurn < 1 || !Array.isArray(actions)) {
      badRequest("Expected a positive expectedTurn and an actions array");
    }
    if (rulesVersion !== undefined && typeof rulesVersion !== "string") badRequest("Invalid rulesVersion");
    if (requestId !== undefined && (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(requestId))) {
      badRequest("Invalid requestId");
    }
    const receipt = requestId === undefined ? undefined : {
      userId, requestId, fingerprint: await sha256(JSON.stringify([expectedTurn, actions, rulesVersion])),
    };
    const match = await this.edit((game, changes, now, seedFor) => {
      const seat = member(game, userId);
      if (rulesVersion !== undefined && rulesVersion !== game.rulesVersion) {
        throw new ApiError(409, "rules_version_mismatch", "Refresh to load the game's rules version");
      }
      try {
        submitTurn(game, this.rules, changes, seat, expectedTurn, actions, now, seedFor);
      } catch (error) {
        if (error instanceof IllegalActions) throw new ApiError(422, "illegal_actions", error.message);
        throw error;
      }
    }, receipt);
    return json({ game: this.view(match, userId) });
  }

  private async postMessage(request: Request, userId: string): Promise<Response> {
    const body = await readJson(request);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || [...text].length > CHAT_TEXT_LIMIT) badRequest("Message must be 1 to 500 characters");
    const { game, message, chatContext } = this.ctx.storage.transactionSync(() => {
      const game = this.load();
      const seat = member(game, userId).seat;
      const now = Date.now();
      const { count } = this.sql.exec<{ count: number }>(
        "SELECT COUNT(*) AS count FROM messages WHERE user_id = ? AND sent_at > ?", userId, now - CHAT_WINDOW_MS,
      ).one();
      if (count >= CHAT_WINDOW_LIMIT) throw new ApiError(429, "chat_rate_limited", "Too many messages; try again later");
      const { id } = this.sql.exec<{ id: number }>(
        "INSERT INTO messages (seat, user_id, kind, text, sent_at) VALUES (?, ?, 'human', ?, ?) RETURNING id", seat, userId, text, now,
      ).one();
      this.persist(game, { turns: [], snapshots: [] }, now);
      const message: ChatMessage = { id, seat, kind: "human", userId, text, sentAt: now };
      const chatContext = this.buildChatContext(game, { id, seat, kind: "human", text, sentAt: now });
      return { game, message, chatContext };
    });
    this.broadcast({ type: "chat.message", gameId: game.id, revision: game.revision, message });
    if (chatContext) {
      this.ctx.waitUntil(this.handleAiReply(chatContext));
    }
    await this.publish();
    return json({ message }, 201);
  }

  private buildChatContext(game: Match, trigger: PublicChatMessage): ChatContext | null {
    if (game.status === "waiting" || game.state === null) return null;
    if (!game.seats.some((s) => s.kind === "ai" && s.seat !== trigger.seat)) return null;
    const recentMessages = this.sql.exec<StoredPublicMessage>(`
      SELECT id, seat, kind, text, sent_at AS sentAt FROM messages ORDER BY id DESC LIMIT 12
    `).toArray().reverse();
    const recentTurns: PublicTurnSummary[] = this.sql.exec<{
      turn: number; round: number; seat: number; kind: TurnRecord["kind"]; actions: string; events: string;
    }>(`
      SELECT turn, round, seat, kind, actions, events FROM turns ORDER BY turn DESC LIMIT 12
    `).toArray().reverse().map(({ actions, events, ...turn }) => ({
      ...turn,
      actions: JSON.parse(actions) as Json[],
      events: JSON.parse(events) as Json[],
    }));
    const scores = game.scores ?? (game.rulesVersion === this.rules.version ? this.rules.score(game.state) : null);
    return {
      gameId: game.id,
      status: game.status,
      rulesVersion: game.rulesVersion,
      state: game.state,
      scores,
      seats: game.seats.map(({ seat, kind, aiLevel, status }) => ({ seat, kind, aiLevel, status })),
      trigger,
      recentMessages,
      recentTurns,
    };
  }

  private async handleAiReply(context: ChatContext): Promise<void> {
    try {
      const reply = await this.chatResponder.reply(context);
      if (!reply) return;
      const text = sanitizeChatText(reply.text);
      if (!text) return;
      const stored = this.ctx.storage.transactionSync(() => {
        const game = this.load();
        const responderSeat = game.seats.find((s) => s.seat === reply.seat);
        if (!responderSeat || responderSeat.kind !== "ai" || responderSeat.seat === context.trigger.seat) {
          return null;
        }
        const now = Date.now();
        const { id } = this.sql.exec<{ id: number }>(
          "INSERT INTO messages (seat, user_id, kind, text, sent_at) VALUES (?, '', 'ai', ?, ?) RETURNING id",
          responderSeat.seat, text, now,
        ).one();
        this.persist(game, { turns: [], snapshots: [] }, now);
        const message: ChatMessage = { id, seat: responderSeat.seat, kind: "ai", userId: null, text, sentAt: now };
        return { game, message };
      });
      if (!stored) return;
      this.broadcast({ type: "chat.message", gameId: stored.game.id, revision: stored.game.revision, message: stored.message });
      await this.publish();
    } catch {
      console.warn("Westbound chat responder failed");
    }
  }

  /** Acknowledge the member's own replay cursor: the last turn they have watched. Monotonic; it never moves back. */
  private async replayAck(request: Request, userId: string): Promise<Response> {
    const { turn } = await readJson(request);
    if (typeof turn !== "number" || !Number.isSafeInteger(turn) || turn < 0) badRequest("Expected a turn of 0 or more");
    const acknowledged = this.ctx.storage.transactionSync(() => {
      const match = this.load();
      const seat = member(match, userId);
      if (turn > this.latestTurn(match)) badRequest("That turn has not been played yet");
      this.sql.exec(`
        INSERT INTO replay_cursors VALUES (?, ?) ON CONFLICT(seat) DO UPDATE SET turn = MAX(turn, excluded.turn)
      `, seat.seat, turn);
      return { match, seat: seat.seat };
    });
    try {
      await directory(this.env).noteReplayCursor(acknowledged.match.id, acknowledged.seat, turn);
    } catch {
      console.warn("Westbound replay cursor index update failed");
    }
    return json({ game: this.view(acknowledged.match, userId) });
  }

  private rememberName(userId: string, displayName: string | null): void {
    if (!userId || displayName === null) return;
    this.sql.exec(`
      INSERT INTO member_names VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET display_name = excluded.display_name
    `, userId, displayName);
  }

  private readStored(): StoredGame | undefined {
    if (!this.hasSchema()) return undefined;
    return this.sql.exec<StoredGame>("SELECT match_json, published_revision FROM game WHERE singleton = 1").toArray()[0];
  }

  private load(): Match {
    const stored = this.readStored();
    if (!stored) notFound();
    return JSON.parse(stored.match_json) as Match;
  }

  private persist(match: Match, changes: Changes, now: number): void {
    match.revision++;
    match.lastActivity = now;
    for (const turn of changes.turns) {
      this.sql.exec("INSERT INTO turns VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        turn.turn, turn.round, turn.seat, turn.kind, JSON.stringify(turn.actions), turn.seed,
        JSON.stringify(turn.events), turn.completedAt);
    }
    for (const snapshot of changes.snapshots) {
      this.sql.exec("INSERT INTO snapshots VALUES (?, ?)", snapshot.turn, JSON.stringify(snapshot.state));
    }
    this.sql.exec(`
      INSERT INTO game VALUES (1, ?, 0) ON CONFLICT(singleton) DO UPDATE SET match_json = excluded.match_json
    `, JSON.stringify(match));
  }

  private async runWithSeeds<T>(action: (seedFor: SeedProvider) => T): Promise<T> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const stored = this.readStored();
      if (!stored) notFound();
      const preview = JSON.parse(stored.match_json) as Match;
      const fromTurn = preview.status === "waiting" ? 0 : preview.turn;
      const seeds = await deriveTurnSeeds(String(preview.seed), fromTurn, 26);
      const seedFor: SeedProvider = (turn) => {
        const value = seeds.get(turn);
        if (value === undefined) throw new MissingSeedError();
        return value;
      };
      try {
        return this.ctx.storage.transactionSync(() => action(seedFor));
      } catch (error) {
        if (error instanceof MissingSeedError) continue;
        throw error;
      }
    }
    throw new Error("Could not derive turn seeds for concurrent updates");
  }

  private async edit(apply: Edit, receipt?: RequestReceipt): Promise<Match> {
    const { match, changed } = await this.runWithSeeds((seedFor) => {
      const match = this.load();
      if (receipt) {
        const existing = this.sql.exec<{ fingerprint: string; match_json: string }>(
          "SELECT fingerprint, match_json FROM turn_receipts WHERE user_id = ? AND request_id = ?",
          receipt.userId, receipt.requestId,
        ).toArray()[0];
        if (existing) {
          if (existing.fingerprint !== receipt.fingerprint) {
            throw new ApiError(409, "request_id_reused", "This request ID already belongs to another turn submission");
          }
          return { match: JSON.parse(existing.match_json) as Match, changed: false };
        }
      }
      this.assertRulesAvailable(match);
      const changes: Changes = { turns: [], snapshots: [] };
      const now = Date.now();
      apply(match, changes, now, seedFor);
      startIfFull(match, this.rules, changes, seedFor);
      advanceBots(match, this.rules, changes, now, seedFor);
      this.persist(match, changes, now);
      if (receipt) {
        this.sql.exec("INSERT INTO turn_receipts VALUES (?, ?, ?, ?)",
          receipt.userId, receipt.requestId, receipt.fingerprint, JSON.stringify(match));
      }
      return { match, changed: true };
    });
    if (changed) {
      this.broadcast(this.update("game.updated", match));
      await this.publish();
    }
    return match;
  }

  private assertRulesAvailable(match: Match): void {
    if (match.rulesVersion !== this.rules.version) {
      throw new ApiError(503, "rules_unavailable", "This game's rules version is unavailable");
    }
  }

  async alarm(): Promise<void> {
    if (!this.hasSchema()) return;
    const stored = this.readStored();
    if (!stored) return;
    const preview = JSON.parse(stored.match_json) as Match;
    let changed: Match | null = null;
    if (preview.status === "active") {
      changed = await this.runWithSeeds((seedFor) => {
        const current = this.readStored();
        if (!current) return null;
        const match = JSON.parse(current.match_json) as Match;
        if (match.status !== "active") return null;
        this.assertRulesAvailable(match);
        const changes: Changes = { turns: [], snapshots: [] };
        const now = Date.now();
        const clockAdvanced = advanceClock(match, this.rules, changes, now, seedFor);
        const botsAdvanced = advanceBots(match, this.rules, changes, now, seedFor);
        if (!clockAdvanced && !botsAdvanced) return null;
        this.persist(match, changes, now);
        return match;
      });
    }
    if (changed) this.broadcast(this.update("game.updated", changed));
    await this.publish();
  }

  private async publish(): Promise<void> {
    const pending = await this.schedule();
    if (!pending) return;
    try {
      await directory(this.env).syncGame(pending);
    } catch {
      console.warn("Westbound game index update failed; scheduled for retry");
      return;
    }
    this.sql.exec("UPDATE game SET published_revision = MAX(published_revision, ?) WHERE singleton = 1", pending.revision);
    await this.schedule();
  }

  private async schedule(): Promise<GameProjection | null> {
    const stored = this.readStored();
    if (!stored) return null;
    const match = JSON.parse(stored.match_json) as Match;
    const dirty = match.revision > stored.published_revision;
    const now = Date.now();
    let next = dirty ? now + PUBLISH_RETRY_MS : Infinity;
    if (match.status === "active") {
      const turnAlarm = match.deadline === null ? now : match.deadline - (match.reminded ? 0 : match.timing.reminderLeadMs);
      next = Math.min(next, turnAlarm);
    }
    if (next === Infinity) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
    return dirty ? {
      id: match.id, title: match.title, status: match.status, currentSeat: currentSeat(match)?.seat ?? null,
      lastActivity: match.lastActivity, revision: match.revision, inviteHash: match.inviteHash,
      members: match.seats.flatMap(({ userId, seat }) => userId === null ? [] : [{ userId, seat }]),
      notice: match.notice,
      seatCount: match.seats.length,
      seatKinds: match.seats.map((seat) => seat.kind),
      createdAt: createdAtOf(match),
      turn: this.latestTurn(match),
      replayCursors: this.cursorList(match),
    } : null;
  }

  private replayCursorMap(): Map<number, number> {
    return new Map(this.sql.exec<{ seat: number; turn: number }>("SELECT seat, turn FROM replay_cursors")
      .toArray().map((row) => [row.seat, row.turn]));
  }

  private cursorList(match: Match): number[] {
    const cursors = this.replayCursorMap();
    return match.seats.map((seat) => cursors.get(seat.seat) ?? 0);
  }

  private view(match: Match, userId: string) {
    const yourSeat = member(match, userId);
    const seat = currentSeat(match);
    const names = new Map(this.sql.exec<{ user_id: string; display_name: string }>(
      "SELECT user_id, display_name FROM member_names",
    ).toArray().map((row) => [row.user_id, row.display_name]));
    const cursors = this.replayCursorMap();
    const seats = match.seats.map((s) => ({
      ...s, displayName: s.userId === null ? null : names.get(s.userId) ?? null, replayCursor: cursors.get(s.seat) ?? 0,
    }));
    return {
      id: match.id, title: match.title, status: match.status, hostId: match.hostId, seats,
      rulesVersion: match.rulesVersion,
      state: match.state, scores: match.scores, yourSeat: yourSeat.seat, currentSeat: seat?.seat ?? null,
      expectedTurn: seat ? match.turn : null, round: seat ? roundOf(match) : null,
      deadline: match.deadline, revision: match.revision, lastActivity: match.lastActivity,
      lobbyOpen: match.inviteHash !== null,
      legalActions: match.rulesVersion === this.rules.version && seat === yourSeat && seat.kind === "human"
        ? this.rules.legalActions?.(match.state, seat.seat) : undefined,
    };
  }

  private latestTurn(match: Match): number {
    return Math.max(0, match.turn - 1);
  }

  private events(match: Match, since: number) {
    const turns = this.sql.exec<StoredTurn>(`
      SELECT turn, round, seat, kind, actions, seed, events, completed_at AS completedAt
      FROM turns WHERE turn > ? ORDER BY turn LIMIT ?
    `, since, PAGE_SIZE + 1).toArray();
    const hasMoreTurns = turns.length > PAGE_SIZE;
    return {
      turns: turns.slice(0, PAGE_SIZE).map(({ actions, events, ...turn }) => ({
        ...turn, actions: JSON.parse(actions) as Json[], events: JSON.parse(events) as Json[],
      })),
      hasMoreTurns, latestTurn: this.latestTurn(match),
    };
  }

  private snapshot(match: Match, turn: number) {
    const snapshot = this.sql.exec<{ state: string }>("SELECT state FROM snapshots WHERE turn = ?", turn).toArray()[0];
    if (!snapshot) notFound();
    return { turn, rulesVersion: match.rulesVersion, state: JSON.parse(snapshot.state) as Json };
  }

  private messages(sinceId: number) {
    const rows = this.sql.exec<StoredMessage>(`
      SELECT id, seat, kind, CASE WHEN kind = 'ai' THEN NULL ELSE user_id END AS userId, text, sent_at AS sentAt
      FROM messages WHERE id > ? ORDER BY id LIMIT ?
    `, sinceId, PAGE_SIZE + 1).toArray();
    return { messages: rows.slice(0, PAGE_SIZE), hasMoreMessages: rows.length > PAGE_SIZE };
  }

  private upgradeWebSocket(request: Request, match: Match, seat: Seat): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      throw new ApiError(426, "upgrade_required", "A WebSocket upgrade is required");
    }
    const sessionHash = request.headers.get("X-Westbound-Session-Hash");
    if (!sessionHash) throw new ApiError(401, "sign_in_required", "Sign in required");
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ userId: seat.userId!, sessionHash, issuedAt: Date.now() } satisfies SocketAttachment);
    pair[1].send(JSON.stringify({ ...this.update("game.ready", match), yourSeat: seat.seat }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private update(type: "game.ready" | "game.updated", match: Match) {
    return { type, gameId: match.id, revision: match.revision, latestTurn: this.latestTurn(match) };
  }

  private broadcast(message: object): void {
    const data = JSON.stringify(message);
    const cutoff = Date.now() - WS_MAX_AGE_MS;
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment || typeof attachment.issuedAt !== "number" || attachment.issuedAt < cutoff) {
        try {
          socket.close(4001, "Session refresh required");
        } catch {
          // Ignore close failures on disconnecting sockets.
        }
        continue;
      }
      try {
        socket.send(data);
      } catch {
        // A socket can disconnect while its update is being sent.
      }
    }
  }

  webSocketMessage(socket: WebSocket): void {
    socket.close(1003, "Use the HTTP API to write");
  }

  webSocketError(socket: WebSocket): void {
    socket.close(1011, "WebSocket error");
  }
}
