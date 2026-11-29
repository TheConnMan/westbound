import { SELF } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import { origin } from "./helpers";

describe("workers.dev hostname", () => {
  test("redirects page loads and reads to the same path on the public origin", async () => {
    const response = await SELF.fetch("https://westbound.example.workers.dev/games/abc?x=1", { redirect: "manual" });
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(`${origin}/games/abc?x=1`);
  });

  test("leaves writes to the same-origin check and other hosts untouched", async () => {
    const write = await SELF.fetch("https://westbound.example.workers.dev/api/auth/login", {
      method: "POST",
      headers: { origin: "https://westbound.example.workers.dev", "content-type": "application/json" },
      body: "{}",
    });
    expect(write.status).toBe(403);
    const local = await SELF.fetch(`${origin}/api/nonexistent`, { redirect: "manual" });
    expect(local.status).toBe(404);
  });
});
