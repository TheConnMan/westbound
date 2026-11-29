import type { DirectoryObject } from "./directory";
import type { GameObject } from "./game-object";
import type { GameStatus } from "../domain/game";
import type { Notice } from "../domain/ports";

export interface Env {
  DIRECTORY: DurableObjectNamespace<DirectoryObject>;
  GAMES: DurableObjectNamespace<GameObject>;
  PUBLIC_ORIGIN: string;
  // Static client assets, bound only when this Worker serves the client itself (the preview environment).
  ASSETS?: Fetcher;
  CLIENT_IP_HEADER?: string;
  TURN_DURATION_MS?: string;
  REMINDER_LEAD_MS?: string;
  MAX_MISSED_TURNS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  ANTHROPIC_API_KEY?: string;
  AI_CHAT_MAX_PER_GAME?: string;
  AI_CHAT_MAX_PER_DAY?: string;
  ADMIN_TOKEN?: string;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
}

export interface GameProjection {
  id: string;
  title: string;
  status: GameStatus;
  currentSeat: number | null;
  lastActivity: number;
  revision: number;
  inviteHash: string | null;
  members: { userId: string; seat: number }[];
  notice: Notice | null;
  seatCount: number;
  seatKinds: ("human" | "ai")[];
  createdAt: number;
  turn: number;
  replayCursors: number[];
}

export function directory(env: Env): DurableObjectStub<DirectoryObject> {
  return env.DIRECTORY.getByName("global");
}
