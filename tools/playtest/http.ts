import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const REQUEST_TIMEOUT_MS = 120_000;

export function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function publicOriginFromWrangler(root: string): string | null {
  const file = path.join(root, "server/wrangler.jsonc");
  if (!existsSync(file)) return null;
  const match = /"PUBLIC_ORIGIN"\s*:\s*"([^"]+)"/.exec(readFileSync(file, "utf8"));
  return match?.[1] ?? null;
}

export function newRequestId(label: string): string {
  return `${label}-${randomBytes(6).toString("hex")}`.slice(0, 80);
}

export interface GameSeat {
  seat: number;
  kind: "human" | "ai";
  aiLevel: string | null;
  replayCursor: number | null;
}

export interface GameView {
  id: string;
  status: string;
  rulesVersion: string;
  seats: GameSeat[];
  state: unknown;
  scores: unknown;
  currentSeat: number | null;
  expectedTurn: number | null;
  round: number | null;
  yourSeat: number;
  revision: number;
  lobbyOpen: boolean;
}

export interface ServerTurn {
  turn: number;
  round: number;
  seat: number;
  kind: "human" | "ai" | "timeout";
  actions: unknown[];
  seed: number;
  events: unknown[];
  completedAt: number | null;
}

export interface ChatMessage {
  id: number;
  seat: number;
  text: string;
}

export interface EventsPage {
  turns: ServerTurn[];
  latestTurn: number;
  hasMoreTurns: boolean;
}

interface CallResult {
  status: number;
  body: unknown;
  ms: number;
  setCookie: string[];
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} was not a JSON object`);
  }
  return value as Record<string, unknown>;
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} was not a number`);
  return value;
}

function nullableNumber(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  return asNumber(value, label);
}

function asSeat(value: unknown): GameSeat {
  const record = asRecord(value, "Seat");
  const kind = record.kind;
  if (kind !== "human" && kind !== "ai") throw new Error("Seat kind was not human or ai");
  const aiLevel = record.aiLevel;
  const replayCursor = record.replayCursor;
  return {
    seat: asNumber(record.seat, "Seat index"),
    kind,
    aiLevel: aiLevel === null || typeof aiLevel === "string" ? aiLevel : null,
    replayCursor: typeof replayCursor === "number" && Number.isFinite(replayCursor) ? replayCursor : null,
  };
}

export function asGameView(body: unknown): GameView {
  const game = asRecord(asRecord(body, "Response").game, "Game");
  if (!Array.isArray(game.seats)) throw new Error("Game view has no seats");
  if (typeof game.status !== "string") throw new Error("Game view has no status");
  if (typeof game.rulesVersion !== "string") throw new Error("Game view has no rules version");
  if (typeof game.id !== "string") throw new Error("Game view has no id");
  if (!Object.prototype.hasOwnProperty.call(game, "scores")) throw new Error("Game view has no scores field");
  return {
    id: game.id,
    status: game.status,
    rulesVersion: game.rulesVersion,
    seats: game.seats.map(asSeat),
    state: game.state ?? null,
    scores: game.scores ?? null,
    currentSeat: nullableNumber(game.currentSeat, "currentSeat"),
    expectedTurn: nullableNumber(game.expectedTurn, "expectedTurn"),
    round: nullableNumber(game.round, "round"),
    yourSeat: asNumber(game.yourSeat, "yourSeat"),
    revision: asNumber(game.revision, "revision"),
    lobbyOpen: game.lobbyOpen === true,
  };
}

export function asServerTurn(value: unknown): ServerTurn {
  const record = asRecord(value, "Turn");
  const kind = record.kind;
  if (kind !== "human" && kind !== "ai" && kind !== "timeout") throw new Error("Turn kind was not recognized");
  if (!Array.isArray(record.actions) || !Array.isArray(record.events)) {
    throw new Error("Turn record is missing actions or events");
  }
  const completedAt = record.completedAt;
  return {
    turn: asNumber(record.turn, "turn"),
    round: asNumber(record.round, "round"),
    seat: asNumber(record.seat, "seat"),
    kind,
    actions: record.actions,
    seed: asNumber(record.seed, "seed"),
    events: record.events,
    completedAt: typeof completedAt === "number" && Number.isFinite(completedAt) ? completedAt : null,
  };
}

function asMessage(value: unknown): ChatMessage {
  const record = asRecord(value, "Message");
  if (typeof record.text !== "string") throw new Error("Chat message has no text");
  return {
    id: asNumber(record.id, "message id"),
    seat: asNumber(record.seat, "message seat"),
    text: record.text,
  };
}

function errorText(status: number, body: unknown): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as { code?: unknown; error?: unknown };
    const code = typeof record.code === "string" ? record.code : "";
    const message = typeof record.error === "string" ? record.error : "";
    if (code || message) return `HTTP ${status} ${code}: ${message}`.trim();
  }
  return `HTTP ${status}`;
}

function tokenFromCookies(cookies: string[]): string | null {
  for (const cookie of cookies) {
    const match = /(?:^|;\s*)westbound_session=([^;]+)/.exec(cookie);
    const token = match?.[1];
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) return token;
  }
  return null;
}

export class Client {
  private readonly base: string;
  private readonly origin: string;
  private readonly token: string | null;

  constructor(base: string, origin: string, token: string | null = null) {
    this.base = base.endsWith("/") ? base.slice(0, -1) : base;
    this.origin = origin;
    this.token = token;
  }

  withToken(token: string): Client {
    return new Client(this.base, this.origin, token);
  }

  async probeOrigin(): Promise<void> {
    const result = await this.call("POST", "/api/auth/register", "{}");
    if (result.status === 403) {
      throw new Error(
        "The server rejected the Origin header. Pass --origin set to the worker PUBLIC_ORIGIN.",
      );
    }
    if (result.status !== 400) {
      throw new Error(`Origin probe got HTTP ${result.status}`);
    }
  }

  async register(username: string, displayName: string, password: string): Promise<string> {
    const result = await this.call(
      "POST",
      "/api/auth/register",
      JSON.stringify({ username, displayName, password }),
    );
    if (result.status === 429) {
      throw new Error(
        "Registration was rate limited. The server allows 10 registrations per IP per hour, and one run stays under that cap. Wait for the hour to roll over instead of retrying.",
      );
    }
    if (result.status !== 201) throw new Error(`Registration failed: ${errorText(result.status, result.body)}`);
    const token = tokenFromCookies(result.setCookie);
    if (!token) throw new Error("Registration did not return a session token");
    return token;
  }

  async createGame(
    title: string,
    seatCount: number,
    aiSeats: { seat: number; level: string }[],
  ): Promise<{ game: GameView; inviteUrl: string | null }> {
    const result = await this.call("POST", "/api/games", JSON.stringify({ title, seatCount, aiSeats }));
    if (result.status !== 201) throw new Error(`Create game failed: ${errorText(result.status, result.body)}`);
    const record = asRecord(result.body, "Create response");
    const inviteUrl = typeof record.inviteUrl === "string" ? record.inviteUrl : null;
    return { game: asGameView(result.body), inviteUrl };
  }

  async lobby(token: string): Promise<{ gameId: string; openSeats: number; seatCount: number }> {
    const result = await this.call("GET", `/api/lobbies/${token}`);
    if (result.status !== 200) throw new Error(`Lobby read failed: ${errorText(result.status, result.body)}`);
    const record = asRecord(result.body, "Lobby");
    const gameId = record.gameId;
    if (typeof gameId !== "string") throw new Error("Lobby response has no game id");
    return {
      gameId,
      openSeats: asNumber(record.openSeats, "openSeats"),
      seatCount: asNumber(record.seatCount, "seatCount"),
    };
  }

  async claim(token: string): Promise<GameView> {
    const result = await this.call("POST", `/api/lobbies/${token}/claim`, "{}");
    if (result.status !== 200) throw new Error(`Lobby claim failed: ${errorText(result.status, result.body)}`);
    return asGameView(result.body);
  }

  async view(gameId: string): Promise<GameView> {
    const result = await this.call("GET", `/api/games/${gameId}`);
    if (result.status !== 200) throw new Error(`Game view failed: ${errorText(result.status, result.body)}`);
    return asGameView(result.body);
  }

  async snapshot(gameId: string, turn?: number): Promise<{ turn: number; state: unknown }> {
    const suffix = turn === undefined ? "/snapshot" : `/snapshot?turn=${turn}`;
    const result = await this.call("GET", `/api/games/${gameId}${suffix}`);
    if (result.status !== 200) throw new Error(`Snapshot failed: ${errorText(result.status, result.body)}`);
    const record = asRecord(result.body, "Snapshot");
    return { turn: asNumber(record.turn, "snapshot turn"), state: record.state };
  }

  async allTurns(gameId: string, since = 0): Promise<{ turns: ServerTurn[]; latestTurn: number }> {
    const turns: ServerTurn[] = [];
    let latestTurn = 0;
    for (let page = 0; page < 20; page++) {
      const result = await this.call("GET", `/api/games/${gameId}/events?since=${since}`);
      if (result.status !== 200) throw new Error(`Events failed: ${errorText(result.status, result.body)}`);
      const record = asRecord(result.body, "Events");
      if (!Array.isArray(record.turns)) throw new Error("Events response has no turns");
      const batch = record.turns.map(asServerTurn);
      latestTurn = asNumber(record.latestTurn, "latestTurn");
      for (const turn of batch) turns.push(turn);
      const hasMore = record.hasMoreTurns === true;
      const last = batch[batch.length - 1];
      if (!hasMore || !last || last.turn <= since) break;
      since = last.turn;
    }
    turns.sort((a, b) => a.turn - b.turn);
    return { turns, latestTurn };
  }

  async postMessage(gameId: string, text: string): Promise<ChatMessage> {
    const result = await this.call("POST", `/api/games/${gameId}/messages`, JSON.stringify({ text }));
    if (result.status !== 201) throw new Error(`Chat failed: ${errorText(result.status, result.body)}`);
    return asMessage(asRecord(result.body, "Chat response").message);
  }

  async messages(gameId: string): Promise<ChatMessage[]> {
    const result = await this.call("GET", `/api/games/${gameId}/messages?sinceId=0`);
    if (result.status !== 200) throw new Error(`Chat read failed: ${errorText(result.status, result.body)}`);
    const record = asRecord(result.body, "Messages");
    if (!Array.isArray(record.messages)) throw new Error("Messages response has no messages");
    return record.messages.map(asMessage);
  }

  async postTurn(gameId: string, body: string): Promise<{ status: number; game: GameView | null; code: string; ms: number }> {
    const result = await this.call("POST", `/api/games/${gameId}/turns`, body);
    const code = result.body && typeof result.body === "object" && !Array.isArray(result.body)
      ? String((result.body as { code?: unknown }).code ?? "")
      : "";
    if (result.status === 200) {
      return { status: result.status, game: asGameView(result.body), code, ms: result.ms };
    }
    return { status: result.status, game: null, code, ms: result.ms };
  }

  private async call(method: string, pathName: string, body?: string): Promise<CallResult> {
    const headers: Record<string, string> = { Origin: this.origin };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const started = performance.now();
    const init: FetchInit = {
      method,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    };
    if (body !== undefined) init.body = body;
    const response = await fetch(`${this.base}${pathName}`, init);
    const text = await response.text();
    const ms = performance.now() - started;
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        throw new Error(`${method} ${pathName}: HTTP ${response.status} returned a non-JSON body`);
      }
    }
    return { status: response.status, body: parsed, ms, setCookie: response.headers.getSetCookie() };
  }
}

export async function adminGet(base: string, token: string, pathName: string): Promise<unknown> {
  const root = base.endsWith("/") ? base.slice(0, -1) : base;
  const response = await fetch(`${root}${pathName}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      throw new Error(`GET ${pathName}: HTTP ${response.status} returned a non-JSON body`);
    }
  }
  if (response.status === 429) throw new Error(`GET ${pathName} was rate limited`);
  if (response.status === 404) throw new Error(`GET ${pathName} was not found`);
  if (response.status !== 200) throw new Error(`GET ${pathName} failed: ${errorText(response.status, body)}`);
  return body;
}

export async function registerAccount(client: Client, displayName: string): Promise<Client> {
  const username = `p${randomBytes(8).toString("hex")}`;
  const password = randomBytes(18).toString("base64url");
  return client.withToken(await client.register(username, displayName, password));
}
