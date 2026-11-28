import type { ChatCompletionClient, ChatPrompt } from "../domain/chat";

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_CHAT_MODEL = "claude-haiku-5-5";
export const ANTHROPIC_API_VERSION = "2023-06-01";
export const ANTHROPIC_TIMEOUT_MS = 8_000;

export interface AnthropicChatOptions {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

interface AnthropicResponse {
  content?: Array<{ type?: string; text?: string }>;
}

export class AnthropicChatClient implements ChatCompletionClient {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AnthropicChatOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? ANTHROPIC_CHAT_MODEL;
    this.timeoutMs = options.timeoutMs ?? ANTHROPIC_TIMEOUT_MS;
    this.endpoint = options.endpoint ?? ANTHROPIC_MESSAGES_URL;
    // workerd rejects a global fetch called with another `this`, so never store the bare function.
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async complete(prompt: ChatPrompt): Promise<string | null> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        // workerd rejects redirect: "error"; a manual 3xx is not ok and is treated as a failure below.
        redirect: "manual",
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          "content-type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": ANTHROPIC_API_VERSION,
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: prompt.maxTokens,
          system: prompt.system,
          messages: [{ role: "user", content: prompt.user }],
        }),
      });
    } catch (error) {
      // Only the error class: messages can echo request details.
      console.warn(`Westbound chat model request failed: ${error instanceof Error ? error.name : "unknown"}`);
      return null;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      console.warn(`Westbound chat model returned ${response.status}`);
      return null;
    }

    let body: AnthropicResponse;
    try {
      body = await response.json<AnthropicResponse>();
    } catch {
      console.warn("Westbound chat model returned invalid JSON");
      return null;
    }

    const blocks = Array.isArray(body.content) ? body.content : [];
    const text = blocks
      .filter((block): block is { type: "text"; text: string } => block?.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join(" ")
      .trim();
    if (!text) {
      // Shape only, never text: enough to tell a refusal or an empty turn from a parsing problem.
      const stop = (body as { stop_reason?: unknown }).stop_reason;
      console.warn(`Westbound chat model gave no text (stop ${String(stop)}, blocks ${blocks.map((b) => b?.type).join(",") || "none"})`);
    }
    return text || null;
  }
}
