import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatMoney, toDollars } from "../src/index.ts";

describe("money display", () => {
  it("shows each engine unit as a round $10,000", () => {
    assert.equal(toDollars(5), 50_000);
    assert.equal(formatMoney(5), "$50,000");
    assert.equal(formatMoney(0), "$0");
    assert.equal(formatMoney(-1), "-$10,000");
    assert.equal(formatMoney(147), "$1,470,000");
    assert.equal(formatMoney(1234), "$12,340,000");
  });
});
