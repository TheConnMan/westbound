import { randomInt } from "node:crypto";
import os from "node:os";
import path from "node:path";
import type { PlaytestOptions } from "./driver.ts";
import { isPolicyName, type PolicyName } from "./policies.ts";

export const USAGE = "npm run playtest -- --base <url> [--seats 4] [--humans 2] [--ai-level standard] [--policy standard|easy|random|greedy-town] [--seed N] [--turns N|--to-end] [--origin <origin>] [--out <dir>]";

interface ParseDefaults {
  seats: number;
  humans: number;
  toEnd: boolean;
  turns: number | null;
  requireBase: boolean;
}

function flagValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${flag}`);
  return value;
}

function positiveInt(value: string, flag: string): number {
  if (!/^\d+$/.test(value)) throw new Error(`--${flag} must be an integer`);
  return Number(value);
}

export function defaultOutDir(): string {
  return path.join(os.tmpdir(), "westbound-playtest-runs", String(Date.now()));
}

export function parseArgs(argv: string[], defaults: ParseDefaults): PlaytestOptions {
  let base: string | null = null;
  let origin: string | null = null;
  let seats = defaults.seats;
  let humans = defaults.humans;
  let aiLevel = "standard";
  let policy: PolicyName = "standard";
  let seed = randomInt(1, 2_147_483_647);
  let turns = defaults.turns;
  let toEnd = defaults.toEnd;
  let sawTurns = false;
  let sawEnd = false;
  let outDir: string | null = null;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--to-end") {
      sawEnd = true;
      toEnd = true;
      continue;
    }
    if (!arg?.startsWith("--")) throw new Error(`Unexpected argument ${arg ?? ""}\n${USAGE}`);
    const flag = arg.slice(2);
    const value = flagValue(argv, index, flag);
    index++;
    if (flag === "base") base = value;
    else if (flag === "origin") origin = value;
    else if (flag === "seats") seats = positiveInt(value, flag);
    else if (flag === "humans") humans = positiveInt(value, flag);
    else if (flag === "ai-level") aiLevel = value;
    else if (flag === "policy") {
      if (!isPolicyName(value)) throw new Error("--policy must be standard, easy, random, or greedy-town");
      policy = value;
    } else if (flag === "seed") seed = positiveInt(value, flag);
    else if (flag === "turns") {
      turns = positiveInt(value, flag);
      sawTurns = true;
      if (!sawEnd) toEnd = false;
    } else if (flag === "out") outDir = value;
    else throw new Error(`Unknown flag --${flag}\n${USAGE}`);
  }

  if (sawTurns && sawEnd) throw new Error("Pass either --turns or --to-end");
  if (defaults.requireBase && !base) throw new Error(`Pass --base <url>\n${USAGE}`);
  if (base) {
    let url: URL;
    try {
      url = new URL(base);
    } catch {
      throw new Error("--base must be an http(s) URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("--base must be an http(s) URL");
  }
  if (origin) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error("--origin must be an origin such as https://example.com");
    }
    if (url.origin !== origin) throw new Error("--origin must not include a path");
  }
  if (!Number.isInteger(seats) || seats < 2 || seats > 6) throw new Error("--seats must be from 2 to 6");
  if (!Number.isInteger(humans) || humans < 1 || humans > seats) {
    throw new Error("--humans must be from 1 to the seat count");
  }
  if (!/^[a-z0-9_-]{1,32}$/.test(aiLevel)) throw new Error("--ai-level must be 1 to 32 letters, numbers, dashes, or underscores");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("--seed must be an unsigned 32-bit integer");
  if (turns !== null && (!Number.isInteger(turns) || turns < 1)) throw new Error("--turns must be a positive integer");

  return {
    base: base ?? "",
    origin,
    seats,
    humans,
    aiLevel,
    policy,
    seed,
    turns: toEnd ? null : turns,
    toEnd,
    outDir: outDir ?? defaultOutDir(),
  };
}
