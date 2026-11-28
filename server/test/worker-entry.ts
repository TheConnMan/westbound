import type { Env } from "../src/adapters/contracts";
import { DirectoryObject } from "../src/adapters/directory";
import { FakeNotifier } from "../src/adapters/fake-notifier";

export { default, Game } from "../src/index";

export class Directory extends DirectoryObject {
  private readonly fakeNotifier: FakeNotifier;

  constructor(ctx: DurableObjectState, env: Env) {
    const notifier = new FakeNotifier();
    super(ctx, env, notifier);
    this.fakeNotifier = notifier;
  }

  deliveries() {
    return this.fakeNotifier.deliveries;
  }
}
