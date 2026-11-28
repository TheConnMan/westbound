import { buildPushPayload, type VapidKeys } from "@block65/webcrypto-web-push";
import type { Notifier, PushMessage, PushSubscription } from "../domain/ports";

export class VapidNotifier implements Notifier {
  constructor(private readonly keys: VapidKeys) {}

  async send(subscription: PushSubscription, message: PushMessage): Promise<"sent" | "expired" | "disabled"> {
    const ttl = Math.min(86_400, Math.ceil((message.deadline - Date.now()) / 1000));
    if (ttl <= 0) return "disabled";
    if (subscription.expirationTime !== null && subscription.expirationTime <= Date.now()) return "expired";
    const payload = await buildPushPayload({
      data: JSON.stringify({
        type: message.kind,
        gameId: message.gameId,
        turn: message.turn,
        deadline: message.deadline,
        title: message.kind === "your_turn" ? "Your turn" : "Deadline soon",
        body: message.title,
        url: `/games/${message.gameId}`,
      }),
      options: { ttl, urgency: "normal" },
    }, subscription, this.keys);
    // workerd rejects redirect: "error"; a manual 3xx is not ok and fails below.
    const response = await fetch(subscription.endpoint, { ...payload, redirect: "manual", signal: AbortSignal.timeout(5000) });
    try {
      if (response.status === 404 || response.status === 410) return "expired";
      if (!response.ok) throw new Error(`Push service returned ${response.status}`);
      return "sent";
    } finally {
      await response.body?.cancel().catch(() => {});
    }
  }
}
