import type { ChatResponder } from "../domain/chat";

export const noopChatResponder: ChatResponder = {
  async reply() {
    return null;
  },
};
