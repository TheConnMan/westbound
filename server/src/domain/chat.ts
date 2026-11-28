export interface ChatMessage {
  id: number;
  seat: number;
  userId: string;
  text: string;
  sentAt: number;
}

export interface ChatResponder {
  onMessage(gameId: string, message: ChatMessage): Promise<void>;
}

export const CHAT_WINDOW_MS = 10_000;
export const CHAT_WINDOW_LIMIT = 5;
export const CHAT_TEXT_LIMIT = 500;
