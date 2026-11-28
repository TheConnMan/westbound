import type { Notifier, PushMessage, PushSubscription } from "../domain/ports";

export class FakeNotifier implements Notifier {
  readonly deliveries: { subscription: PushSubscription; message: PushMessage }[] = [];

  async send(subscription: PushSubscription, message: PushMessage): Promise<"sent"> {
    this.deliveries.push({ subscription, message });
    return "sent";
  }
}
