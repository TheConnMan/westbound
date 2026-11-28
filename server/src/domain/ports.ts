export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class IllegalActions extends Error {}

export interface GameRules {
  readonly version: string;
  createGame(config: Json, seed: number): Json;
  legalActions?(state: Json, seat: number): Json[];
  applyTurn(state: Json, seat: number, actions: Json[], seed: number): { state: Json; events: Json[] };
  isOver(state: Json): boolean;
  score(state: Json): Json;
  botTurn(state: Json, seat: number, seed: number, level: string): Json[];
}

export interface PushSubscription {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
}

export interface Notice {
  userId: string;
  kind: "your_turn" | "deadline_soon";
  turn: number;
  deadline: number;
}

export interface PushMessage extends Notice {
  gameId: string;
  title: string;
}

export interface Notifier {
  send(subscription: PushSubscription, message: PushMessage): Promise<"sent" | "expired" | "disabled">;
}
