import { readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  asGameState,
  canonical,
  firstDiff,
  parseBaseline,
  replayAndAnalyze,
  roundsPlayed,
  type BaselineFigures,
} from "./analyze.ts";
import { defaultOutDir } from "./args.ts";
import { adminGet, asServerTurn, repoRoot, type ServerTurn } from "./http.ts";
import { emptyChecks, writeReport, type PlaytestReport } from "./report.ts";

const USAGE = "npm run playtest:report -- --base <url> (--list | --game <id>) [--out <dir>]";
const GAME_ID = /^[a-f0-9-]{36}$/;

interface ListedGame {
  id: string;
  title: string;
  status: string;
  seatCount: number;
  seatKinds: string[];
  createdAt: number;
  lastActivity: number;
  turn: number;
  replayCursors: number[];
}

function flagValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${flag}`);
  return value;
}

function parseReportArgs(argv: string[]): { base: string; list: boolean; gameId: string | null; outDir: string } {
  let base: string | null = null;
  let list = false;
  let gameId: string | null = null;
  let outDir: string | null = null;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--list") {
      list = true;
      continue;
    }
    if (!arg?.startsWith("--")) throw new Error(`Unexpected argument\n${USAGE}`);
    const flag = arg.slice(2);
    const value = flagValue(argv, index, flag);
    index++;
    if (flag === "base") base = value;
    else if (flag === "game") gameId = value;
    else if (flag === "out") outDir = value;
    else throw new Error(`Unknown flag --${flag}\n${USAGE}`);
  }
  if (!base) throw new Error(`Pass --base <url>\n${USAGE}`);
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error("--base must be an http(s) URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("--base must be an http(s) URL");
  if (list === (gameId !== null)) throw new Error(`Pass either --list or --game <id>\n${USAGE}`);
  if (list && outDir) throw new Error("--out applies to --game");
  if (gameId !== null && !GAME_ID.test(gameId)) throw new Error("--game must be a game id");
  return { base, list, gameId, outDir: outDir ?? defaultOutDir() };
}

function adminToken(): string {
  const token = process.env.WESTBOUND_ADMIN_TOKEN?.trim() ?? "";
  if (!token) {
    throw new Error("Set WESTBOUND_ADMIN_TOKEN in the environment. It is not a flag and it is not written to disk.");
  }
  return token;
}

function asListed(value: unknown): ListedGame {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Game list row was not an object");
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.title !== "string" || typeof row.status !== "string") {
    throw new Error("Game list row is missing id, title, or status");
  }
  if (!Array.isArray(row.seatKinds) || !row.seatKinds.every((kind) => typeof kind === "string")) {
    throw new Error("Game list row is missing seat kinds");
  }
  if (!Array.isArray(row.replayCursors) || !row.replayCursors.every((cursor) => typeof cursor === "number")) {
    throw new Error("Game list row is missing replay acknowledgements");
  }
  const number = (field: string): number => {
    const inner = row[field];
    if (typeof inner !== "number" || !Number.isFinite(inner)) throw new Error(`Game list row is missing ${field}`);
    return inner;
  };
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    seatCount: number("seatCount"),
    seatKinds: row.seatKinds.filter((kind): kind is string => typeof kind === "string"),
    createdAt: number("createdAt"),
    lastActivity: number("lastActivity"),
    turn: number("turn"),
    replayCursors: row.replayCursors.filter((cursor): cursor is number => typeof cursor === "number"),
  };
}

async function listGames(base: string, token: string, since = 0): Promise<{ games: ListedGame[]; hasMore: boolean }> {
  const body = await adminGet(base, token, `/api/admin/games?since=${since}`);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Game list was not an object");
  const record = body as { games?: unknown; hasMore?: unknown };
  if (!Array.isArray(record.games)) throw new Error("Game list has no games");
  return { games: record.games.map(asListed), hasMore: record.hasMore === true };
}

async function findGame(base: string, token: string, gameId: string): Promise<ListedGame | null> {
  const listed = await listGames(base, token, 0);
  return listed.games.find((game) => game.id === gameId) ?? null;
}

async function allTurns(base: string, token: string, gameId: string): Promise<{ turns: ServerTurn[]; latestTurn: number }> {
  const turns: ServerTurn[] = [];
  let since = 0;
  let latestTurn = 0;
  for (let page = 0; page < 20; page++) {
    const body = await adminGet(base, token, `/api/admin/games/${gameId}/events?since=${since}`);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Events response was not an object");
    const record = body as { turns?: unknown; latestTurn?: unknown; hasMoreTurns?: unknown };
    if (!Array.isArray(record.turns)) throw new Error("Events response has no turns");
    const batch = record.turns.map(asServerTurn);
    if (typeof record.latestTurn !== "number") throw new Error("Events response has no latest turn");
    latestTurn = record.latestTurn;
    for (const turn of batch) turns.push(turn);
    const last = batch[batch.length - 1];
    if (record.hasMoreTurns !== true || !last || last.turn <= since) break;
    since = last.turn;
  }
  turns.sort((left, right) => left.turn - right.turn);
  return { turns, latestTurn };
}

function snapshotState(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Snapshot was not an object");
  return (body as { state?: unknown }).state;
}

function printList(games: ListedGame[], hasMore: boolean): void {
  if (games.length === 0) console.log("No games.");
  for (const game of games) {
    const kinds = game.seatKinds.join(",");
    console.log(
      `${game.id} ${game.status} seats=${game.seatCount} turn=${game.turn} created=${game.createdAt} active=${game.lastActivity} kinds=${kinds} ${game.title}`,
    );
  }
  if (hasMore) console.log("More games are older than this page.");
}

async function reportGame(base: string, token: string, gameId: string, outDir: string): Promise<number> {
  const started = performance.now();
  const report: PlaytestReport = {
    seats: 0,
    humans: 0,
    aiLevel: "n/a",
    policy: "observed",
    seed: 0,
    toEnd: false,
    turnCap: null,
    gameId,
    status: null,
    rounds: null,
    turnsPlayed: 0,
    finished: false,
    checks: emptyChecks(),
    failures: [],
    serverScores: null,
    analysis: null,
    seatKinds: [],
    elapsedMs: 0,
    chatSkipped: true,
    observed: true,
    replayCursors: null,
  };
  let baseline: BaselineFigures | null = null;
  try {
    baseline = parseBaseline(readFileSync(path.join(repoRoot(), "docs/balance-baseline.md"), "utf8"));
    const listed = await findGame(base, token, gameId);
    const opening = asGameState(snapshotState(await adminGet(base, token, `/api/admin/games/${gameId}/snapshot?turn=0`)));
    const feed = await allTurns(base, token, gameId);
    for (let index = 0; index < feed.turns.length; index++) {
      if (feed.turns[index]?.turn !== index + 1) throw new Error(`Events are missing turn ${index + 1}`);
    }
    if (feed.turns.length !== feed.latestTurn) {
      throw new Error(`Events end at ${feed.turns.length} but latestTurn is ${feed.latestTurn}`);
    }
    const openedAt = listed && listed.createdAt > 0 ? listed.createdAt : null;
    const analysis = replayAndAnalyze(opening, feed.turns, new Map(), openedAt);
    const latest = asGameState(snapshotState(await adminGet(base, token, `/api/admin/games/${gameId}/snapshot?turn=${feed.latestTurn}`)));
    const replayed = JSON.parse(JSON.stringify(analysis.finalState)) as unknown;
    const serverState = JSON.parse(JSON.stringify(latest)) as unknown;
    if (canonical(replayed) !== canonical(serverState)) {
      throw new Error(`Replay does not match the latest snapshot: ${firstDiff(replayed, serverState) ?? "unknown difference"}`);
    }
    const seatCount = analysis.finalState.seatCount;
    const kinds = listed && listed.seatKinds.length === seatCount
      ? listed.seatKinds
      : Array.from({ length: seatCount }, (_, seat) => listed?.seatKinds[seat] ?? "unknown");
    report.seats = seatCount;
    report.humans = kinds.filter((kind) => kind === "human").length;
    report.seatKinds = kinds;
    report.status = listed?.status ?? (analysis.finalState.finished ? "completed" : "active");
    report.finished = report.status === "completed" || analysis.finalState.finished;
    report.toEnd = report.finished;
    report.turnsPlayed = feed.latestTurn;
    report.rounds = roundsPlayed(analysis.finalState);
    report.analysis = analysis;
    report.replayCursors = listed && listed.replayCursors.length === seatCount ? listed.replayCursors : null;
    for (const line of analysis.lines) console.log(line);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Report failed";
    if (!report.failures.includes(message)) report.failures.push(message);
  } finally {
    report.elapsedMs = performance.now() - started;
    try {
      writeReport(outDir, report, baseline);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not write the report";
      if (!report.failures.includes(message)) report.failures.push(message);
    }
  }
  if (report.failures.length > 0) {
    console.error(report.failures.join("\n"));
    return 1;
  }
  console.log(`Report written to ${outDir}`);
  return 0;
}

async function main(): Promise<void> {
  try {
    const options = parseReportArgs(process.argv.slice(2));
    const token = adminToken();
    if (options.list) {
      const listed = await listGames(options.base, token, 0);
      printList(listed.games, listed.hasMore);
      return;
    }
    if (!options.gameId) throw new Error(USAGE);
    process.exitCode = await reportGame(options.base, token, options.gameId, options.outDir);
  } catch (error) {
    console.error(error instanceof Error ? error.message : USAGE);
    process.exitCode = 1;
  }
}

await main();
