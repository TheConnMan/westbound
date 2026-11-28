import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "./args.ts";
import { runPlaytest } from "./driver.ts";
import { publicOriginFromWrangler, repoRoot, sleep } from "./http.ts";

// The worker compares Origin to PUBLIC_ORIGIN from its config. Binding a free port does not
// change that value, so the driver sends the origin declared in server/wrangler.jsonc.

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on("error", () => reject(new Error("Could not bind a local port")));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Could not bind a local port"));
        return;
      }
      server.close(() => resolve(address.port));
    });
  });
}

function childEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.CI = "1";
  env.WRANGLER_SEND_METRICS = "false";
  return env;
}

function remember(lines: string[], chunk: { toString(): string }): void {
  for (const line of chunk.toString().split("\n")) {
    if (line.trim().length === 0) continue;
    lines.push(line);
    if (lines.length > 40) lines.shift();
  }
}

async function stopWorker(child: ChildProcess, exited: { code: number | null }): Promise<void> {
  const pid = child.pid;
  if (pid === undefined || exited.code !== null) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      return;
    }
  }
  const deadline = Date.now() + 5_000;
  while (exited.code === null && Date.now() < deadline) await sleep(100);
  if (exited.code === null) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
    }
  }
}

async function waitForHealth(base: string, exited: { code: number | null }, lines: string[]): Promise<void> {
  const deadline = Date.now() + 120_000;
  let last = "the worker did not answer";
  while (Date.now() < deadline) {
    if (exited.code !== null) {
      throw new Error(`The local worker exited before it was ready.\n${lines.join("\n")}`);
    }
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) {
        await response.text();
        return;
      }
      await response.text();
      last = `health returned HTTP ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : last;
    }
    await sleep(300);
  }
  throw new Error(`The local worker was not ready (${last}).\n${lines.join("\n")}`);
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2), {
    seats: 4,
    humans: 2,
    toEnd: true,
    turns: null,
    requireBase: false,
  });
  if (options.base) throw new Error("playtest:local starts its own server and does not take --base");
  const root = repoRoot();
  const wrangler = path.join(root, "server/node_modules/.bin/wrangler");
  if (!existsSync(wrangler)) throw new Error("Install server dependencies before npm run playtest:local");
  const origin = publicOriginFromWrangler(root);
  if (!origin) throw new Error("server/wrangler.jsonc has no PUBLIC_ORIGIN");

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const persist = path.join(os.tmpdir(), `westbound-wrangler-${port}`);
  mkdirSync(persist, { recursive: true });
  const lines: string[] = [];
  const exited = { code: null as number | null };
  const child = spawn(wrangler, [
    "dev",
    "--port", String(port),
    "--ip", "127.0.0.1",
    "--persist-to", persist,
    "--inspector-port", "0",
    "--log-level", "error",
    "--show-interactive-dev-session", "false",
  ], {
    cwd: path.join(root, "server"),
    env: childEnv(),
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk) => remember(lines, chunk));
  child.stderr?.on("data", (chunk) => remember(lines, chunk));
  child.on("exit", (code) => {
    exited.code = code ?? 0;
  });
  child.on("error", (error) => {
    lines.push(error.message);
    exited.code = exited.code ?? 1;
  });

  let code = 1;
  try {
    await waitForHealth(base, exited, lines);
    code = await runPlaytest({ ...options, base, origin });
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Local playtest failed");
    code = 1;
  } finally {
    await stopWorker(child, exited);
    rmSync(persist, { recursive: true, force: true });
  }
  process.exitCode = code;
}

await main();
