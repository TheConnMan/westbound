import type { ChatCompletionClient, ChatPrompt } from "../domain/chat";

export class FakeChatClient implements ChatCompletionClient {
  readonly prompts: ChatPrompt[] = [];
  nextReply: string | null = "We keep our crews on the western grade and let the ledger speak for itself.";

  async complete(prompt: ChatPrompt): Promise<string | null> {
    this.prompts.push(prompt);
    return this.nextReply;
  }
}
