import { AiChatResponder, directoryChatBudget } from "../src/adapters/ai-chat";
import type { Env } from "../src/adapters/contracts";
import { DirectoryObject } from "../src/adapters/directory";
import { FakeChatClient } from "../src/adapters/fake-chat-client";
import { FakeNotifier } from "../src/adapters/fake-notifier";
import { GameObject } from "../src/adapters/game-object";
import { westboundRules } from "../src/adapters/westbound-rules";

export { default } from "../src/index";

export class Directory extends DirectoryObject {
  private readonly fakeNotifier: FakeNotifier;
  private limitOverride: { maxPerGame: number; maxPerDay: number } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    const notifier = new FakeNotifier();
    super(ctx, env, notifier);
    this.fakeNotifier = notifier;
  }

  protected override aiChatLimits() {
    return this.limitOverride ?? super.aiChatLimits();
  }

  deliveries() {
    return this.fakeNotifier.deliveries;
  }

  setAiChatLimits(limits: { maxPerGame: number; maxPerDay: number } | null) {
    this.limitOverride = limits;
  }

  resetAiChatUsage() {
    this.ctx.storage.sql.exec("DELETE FROM ai_chat_game_usage");
    this.ctx.storage.sql.exec("DELETE FROM ai_chat_daily_usage");
  }
}

export class Game extends GameObject {
  private readonly fakeChatClient: FakeChatClient;

  constructor(ctx: DurableObjectState, env: Env) {
    const client = new FakeChatClient();
    super(ctx, env, westboundRules, new AiChatResponder(client, directoryChatBudget(env)));
    this.fakeChatClient = client;
  }

  chatPrompts() {
    return this.fakeChatClient.prompts;
  }

  setNextChatReply(reply: string | null) {
    this.fakeChatClient.nextReply = reply;
  }
}
