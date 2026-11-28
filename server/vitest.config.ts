import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [cloudflareTest({
    main: "./test/worker-entry.ts",
    wrangler: { configPath: "./wrangler.jsonc" },
    miniflare: {
      bindings: {
        PUBLIC_ORIGIN: "https://westbound.test",
        CLIENT_IP_HEADER: "X-Test-Client-IP",
        TURN_DURATION_MS: "2200",
        REMINDER_LEAD_MS: "500",
        MAX_MISSED_TURNS: "2",
      },
    },
  })],
  test: { testTimeout: 15_000 },
});
