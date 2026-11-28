import type { GameStatus } from "./game";
import type { Json } from "./ports";

export type ChatMessageKind = "human" | "ai";

export interface ChatMessage {
  id: number;
  seat: number;
  kind: ChatMessageKind;
  userId: string | null;
  text: string;
  sentAt: number;
}

export interface PublicChatMessage {
  id: number;
  seat: number;
  kind: ChatMessageKind;
  text: string;
  sentAt: number;
}

export interface PublicChatSeat {
  seat: number;
  kind: "human" | "ai";
  aiLevel: string | null;
  status: "active" | "dropped";
}

export interface PublicTurnSummary {
  turn: number;
  round: number;
  seat: number;
  kind: "human" | "ai" | "timeout";
  actions: Json[];
  events: Json[];
}

export interface ChatContext {
  gameId: string;
  status: GameStatus;
  rulesVersion: string;
  state: Json;
  scores: Json;
  seats: readonly PublicChatSeat[];
  trigger: PublicChatMessage;
  recentMessages: readonly PublicChatMessage[];
  recentTurns: readonly PublicTurnSummary[];
}

export interface ChatReply {
  seat: number;
  text: string;
}

export interface ChatResponder {
  reply(context: ChatContext): Promise<ChatReply | null>;
}

export interface ChatPrompt {
  system: string;
  user: string;
  maxTokens: number;
}

export interface ChatCompletionClient {
  complete(prompt: ChatPrompt): Promise<string | null>;
}

export interface ChatBudget {
  consume(gameId: string, now: number): Promise<boolean>;
}

export const CHAT_WINDOW_MS = 10_000;
export const CHAT_WINDOW_LIMIT = 5;
export const CHAT_TEXT_LIMIT = 500;
export const DEFAULT_AI_CHAT_MAX_PER_GAME = 40;
export const DEFAULT_AI_CHAT_MAX_PER_DAY = 300;
