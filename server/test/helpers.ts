import { SELF } from "cloudflare:test";
import { expect } from "vitest";
import type { Action, GameState, ScoreResult } from "../../packages/engine/src/index.ts";
import type { Env } from "../src/adapters/contracts";
import type { Seat, TurnRecord } from "../src/domain/game";
import type { Directory, Game } from "./worker-entry";

export const origin = "https://westbound.test";
export const password = "arena sample password";

export type TestEnv = Omit<Env, "DIRECTORY" | "GAMES"> & {
  DIRECTORY: DurableObjectNamespace<Directory>;
  GAMES: DurableObjectNamespace<Game>;
};
export type Actor = { id: string; username: string; cookie: string };

export type View = {
  id: string;
  title: string;
  status: string;
  hostId: string;
  rulesVersion: string;
  seats: (Seat & { displayName: string | null; replayCursor: number })[];
  state: GameState | null;
  scores: ScoreResult | null;
  currentSeat: number | null;
  expectedTurn: number | null;
  deadline: number | null;
  round: number | null;
  yourSeat: number;
  revision: number;
  lastActivity: number;
  lobbyOpen: boolean;
  legalActions?: Action[];
};

export function request(
  path: string,
  actor?: Actor,
  method = "GET",
  body?: unknown,
  extra?: HeadersInit,
) {
  const headers = new Headers(extra);
  if (actor) headers.set("Cookie", actor.cookie);
  if (method !== "GET" && !headers.has("Origin")) headers.set("Origin", origin);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return SELF.fetch(origin + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function result<T>(response: Response, status = 200): Promise<T> {
  const value = await response.json<T>();
  expect(response.status, JSON.stringify(value)).toBe(status);
  return value;
}

export async function register(username: string, ip?: string): Promise<Actor> {
  const response = await request(
    "/api/auth/register",
    undefined,
    "POST",
    { username, displayName: username, password },
    ip ? { "X-Test-Client-IP": ip } : undefined,
  );
  const cookie = response.headers.get("Set-Cookie")!;
  expect(cookie).toContain("; HttpOnly; Secure; SameSite=Lax;");
  const { user } = await result<{ user: { id: string; username: string } }>(response, 201);
  return { ...user, cookie: cookie.split(";")[0] };
}

export function gamePath(game: Pick<View, "id">, suffix = ""): string {
  return `/api/games/${game.id}${suffix}`;
}

export function lobbyPath(inviteUrl: string): string {
  return "/api/lobbies/" + new URL(inviteUrl).pathname.split("/").at(-1);
}

export async function create(
  actor: Actor,
  seatCount: number,
  aiSeats?: { seat: number; level?: string }[],
  title = "Sample match",
) {
  return result<{ game: View; inviteUrl: string | null }>(
    await request("/api/games", actor, "POST", { title, seatCount, aiSeats }),
    201,
  );
}

export async function join(inviteUrl: string, actor: Actor) {
  return result<{ game: View }>(await request(lobbyPath(inviteUrl) + "/claim", actor, "POST"));
}

export async function view(game: Pick<View, "id">, actor: Actor) {
  return (await result<{ game: View }>(await request(gamePath(game), actor))).game;
}

export function submit(
  game: Pick<View, "id">,
  actor: Actor,
  expectedTurn: number,
  actions: unknown[] = [],
  extra?: { requestId?: string; rulesVersion?: string },
) {
  return request(gamePath(game, "/turns"), actor, "POST", {
    expectedTurn,
    actions,
    ...extra,
  });
}

export async function events(game: Pick<View, "id">, actor: Actor, since = 0) {
  return result<{ turns: TurnRecord[]; latestTurn: number; hasMoreTurns: boolean }>(
    await request(gamePath(game, `/events?since=${since}`), actor),
  );
}

export async function snapshot(game: Pick<View, "id">, actor: Actor, turn?: number) {
  const suffix = turn === undefined ? "/snapshot" : `/snapshot?turn=${turn}`;
  return result<{ turn: number; rulesVersion: string; state: GameState }>(
    await request(gamePath(game, suffix), actor),
  );
}

/** Play a 1-human + N-AI game to completion by passing on every human turn. */
export async function finishByPassing(initial: View, actor: Actor): Promise<View> {
  let current = initial;
  while (current.status === "active" && current.expectedTurn !== null) {
    const res = await result<{ game: View }>(await submit(current, actor, current.expectedTurn, []));
    current = res.game;
  }
  return current;
}
