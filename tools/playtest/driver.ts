import { readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  RULES_VERSION,
  TOTAL_ROUNDS,
  activeSeat,
  previewTurn,
} from "../../packages/engine/src/index.ts";
import {
  asGameState,
  canonical,
  firstDiff,
  parseBaseline,
  replayAndAnalyze,
  roundsPlayed,
  type Analysis,
  type BaselineFigures,
  type TurnTiming,
} from "./analyze.ts";
import {
  Client,
  newRequestId,
  publicOriginFromWrangler,
  registerAccount,
  repoRoot,
  sleep,
  type GameView,
  type ServerTurn,
} from "./http.ts";
import { chooseActions, illegalAction, type PolicyName } from "./policies.ts";
import { emptyChecks, writeReport, type PlaytestReport } from "./report.ts";

export interface PlaytestOptions {
  base: string;
  origin: string | null;
  seats: number;
  humans: number;
  aiLevel: string;
  policy: PolicyName;
  seed: number;
  turns: number | null;
  toEnd: boolean;
  outDir: string;
}

interface Player {
  client: Client;
  seat: number;
}

function viewIdentity(view: GameView): string {
  return canonical({
    status: view.status,
    revision: view.revision,
    expectedTurn: view.expectedTurn,
    currentSeat: view.currentSeat,
    round: view.round,
    state: view.state,
    scores: view.scores,
  });
}

function lobbyToken(inviteUrl: string): string {
  const token = new URL(inviteUrl).pathname.split("/").pop() ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("The lobby link did not include a token");
  return token;
}

async function resolveOrigin(base: string, explicit: string | null): Promise<string> {
  const candidates: string[] = [];
  if (explicit) candidates.push(explicit);
  else {
    candidates.push(new URL(base).origin);
    const host = new URL(base).hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      const fromFile = publicOriginFromWrangler(repoRoot());
      if (fromFile && !candidates.includes(fromFile)) candidates.push(fromFile);
    }
  }
  let last = "Could not find a PUBLIC_ORIGIN the server accepts";
  for (const origin of candidates) {
    try {
      await new Client(base, origin).probeOrigin();
      return origin;
    } catch (error) {
      last = error instanceof Error ? error.message : last;
    }
  }
  throw new Error(last);
}

function assertContiguous(turns: ServerTurn[]): void {
  for (let index = 0; index < turns.length; index++) {
    if (turns[index]?.turn !== index + 1) throw new Error(`Events are missing turn ${index + 1}`);
  }
}

export async function runPlaytest(options: PlaytestOptions): Promise<number> {
  const started = performance.now();
  const report: PlaytestReport = {
    seats: options.seats,
    humans: options.humans,
    aiLevel: options.aiLevel,
    policy: options.policy,
    seed: options.seed,
    toEnd: options.toEnd,
    turnCap: options.turns,
    gameId: null,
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
    chatSkipped: options.humans < 2,
    observed: false,
    replayCursors: null,
  };
  let baseline: BaselineFigures | null = null;
  let printed = 0;
  try {
    baseline = parseBaseline(readFileSync(path.join(repoRoot(), "docs/balance-baseline.md"), "utf8"));
    const origin = await resolveOrigin(options.base, options.origin);
    const bare = new Client(options.base, origin);
    const players: Player[] = [];
    for (let seat = 0; seat < options.humans; seat++) {
      players.push({ client: await registerAccount(bare, `Seat ${seat + 1}`), seat: -1 });
    }
    const host = players[0];
    if (!host) throw new Error("The playtest needs at least one human seat");

    const aiSeats: { seat: number; level: string }[] = [];
    for (let seat = options.humans; seat < options.seats; seat++) aiSeats.push({ seat, level: options.aiLevel });
    const created = await host.client.createGame("Playtest", options.seats, aiSeats);
    host.seat = created.game.yourSeat;
    if (host.seat !== 0) throw new Error(`The host was seated at ${host.seat}`);
    const gameId = created.game.id;
    report.gameId = gameId;

    if (options.humans === 1) {
      if (created.game.status !== "active") throw new Error("A full table did not start");
      report.checks.lobby = true;
    } else {
      if (!created.inviteUrl) throw new Error("The new game did not return a lobby link");
      const token = lobbyToken(created.inviteUrl);
      const lobby = await bare.lobby(token);
      if (lobby.gameId !== gameId || lobby.openSeats !== options.humans - 1 || lobby.seatCount !== options.seats) {
        throw new Error("The lobby link did not match the game that was just created");
      }
      for (let index = 1; index < players.length; index++) {
        const player = players[index];
        if (!player) throw new Error("A joining seat is missing");
        const claimed = await player.client.claim(token);
        player.seat = claimed.yourSeat;
        if (player.seat !== index) throw new Error(`A joiner was seated at ${player.seat} instead of ${index}`);
      }
      report.checks.lobby = true;
    }

    const opened = await host.client.view(gameId);
    if (opened.rulesVersion !== RULES_VERSION) {
      throw new Error(`Server rules ${opened.rulesVersion} do not match this engine (${RULES_VERSION})`);
    }
    if (opened.status !== "active") throw new Error(`Game did not start (status ${opened.status})`);
    report.seatKinds = opened.seats.map((seat) => seat.kind);

    const timings = new Map<number, TurnTiming>();
    const lastChatAt = new Map<number, number>();
    const personalTurns = new Map<number, number>();
    let seen = 0;
    let chainSerial = 1;
    let stalls = 0;
    let analysis: Analysis | null = null;

    const noteBatch = (fresh: ServerTurn[], elapsed: number, fromHumanPost: boolean): void => {
      const automated = fresh.filter((turn) => turn.kind !== "human");
      const chainId = automated.length > 0 ? chainSerial++ : null;
      for (const turn of fresh) {
        if (turn.kind === "human" && fromHumanPost) {
          timings.set(turn.turn, { serverRoundTripMs: elapsed, aiChainMs: null, chainId: null });
        } else {
          timings.set(turn.turn, { serverRoundTripMs: null, aiChainMs: elapsed, chainId });
        }
      }
    };

    const verifyReplay = async (client: Client): Promise<Analysis> => {
      const opening = asGameState((await client.snapshot(gameId, 0)).state);
      const feed = await client.allTurns(gameId, 0);
      assertContiguous(feed.turns);
      if (feed.turns.length !== feed.latestTurn) {
        throw new Error(`Events end at ${feed.turns.length} but latestTurn is ${feed.latestTurn}`);
      }
      const replay = replayAndAnalyze(opening, feed.turns, timings);
      const latest = asGameState((await client.snapshot(gameId)).state);
      const replayed = JSON.parse(JSON.stringify(replay.finalState)) as unknown;
      const serverState = JSON.parse(JSON.stringify(latest)) as unknown;
      if (canonical(replayed) !== canonical(serverState)) {
        throw new Error(`Replay does not match the latest snapshot: ${firstDiff(replayed, serverState) ?? "unknown difference"}`);
      }
      report.checks.replay = true;
      for (const line of replay.lines.slice(printed)) console.log(line);
      printed = replay.lines.length;
      return replay;
    };

    const sendChat = async (player: Player, expectedTurn: number): Promise<void> => {
      const other = players.find((candidate) => candidate.seat !== player.seat);
      if (!other) throw new Error("Chat needs a second human seat");
      const text = `Noted turn ${expectedTurn}`;
      const posted = await player.client.postMessage(gameId, text);
      const seenMessages = await other.client.messages(gameId);
      const found = seenMessages.some((message) => message.id === posted.id && message.text === text && message.seat === player.seat);
      if (!found) throw new Error("The other human did not receive the chat message");
      lastChatAt.set(player.seat, Date.now());
      report.checks.chat = true;
    };

    const checkIllegal = async (player: Player, view: GameView): Promise<void> => {
      if (view.expectedTurn === null || view.state === null) throw new Error("Cannot probe an illegal action without a turn");
      const beforeState = canonical(view.state);
      const beforeRevision = view.revision;
      const beforeTurn = view.expectedTurn;
      const body = JSON.stringify({
        expectedTurn: view.expectedTurn,
        actions: illegalAction(asGameState(view.state), player.seat),
        requestId: newRequestId("illegal"),
        rulesVersion: view.rulesVersion,
      });
      const response = await player.client.postTurn(gameId, body);
      if (response.status !== 422) {
        throw new Error(`Illegal action returned HTTP ${response.status} ${response.code}, expected 422`);
      }
      const after = await player.client.view(gameId);
      if (after.revision !== beforeRevision || canonical(after.state) !== beforeState || after.expectedTurn !== beforeTurn) {
        throw new Error("Illegal action changed the game");
      }
      report.checks.illegalAction = true;
    };

    const checkRetryAndStale = async (
      player: Player,
      body: string,
      committed: string,
      playedTurn: number,
      rulesVersion: string,
    ): Promise<void> => {
      const retry = await player.client.postTurn(gameId, body);
      if (retry.status !== 200 || !retry.game || viewIdentity(retry.game) !== committed) {
        throw new Error(`Repeated requestId returned HTTP ${retry.status} ${retry.code} instead of the committed result`);
      }
      report.checks.repeatedRequest = true;
      const stale = await player.client.postTurn(gameId, JSON.stringify({
        expectedTurn: playedTurn,
        actions: [],
        requestId: newRequestId("stale"),
        rulesVersion,
      }));
      if (stale.status !== 409 || stale.code !== "stale_turn") {
        throw new Error(`Stale expectedTurn returned HTTP ${stale.status} ${stale.code}, expected 409 stale_turn`);
      }
      const after = await player.client.view(gameId);
      if (viewIdentity(after) !== committed) throw new Error("Stale expectedTurn changed the game");
      report.checks.staleTurn = true;
    };

    const maxSteps = options.seats * TOTAL_ROUNDS + 60;
    for (let step = 0; step < maxSteps; step++) {
      const view = await host.client.view(gameId);
      report.status = view.status;
      if (view.status === "completed") break;
      if (view.status !== "active" || view.currentSeat === null || view.expectedTurn === null) {
        throw new Error(`Game is ${view.status} while turns remain`);
      }
      if (options.turns !== null && seen >= options.turns) break;
      const current = view.seats.find((seat) => seat.seat === view.currentSeat);
      if (!current) throw new Error("The current seat is missing from the view");
      if (current.kind === "ai") {
        const before = seen;
        const startedPoll = performance.now();
        await sleep(200);
        const feed = await host.client.allTurns(gameId, 0);
        const fresh = feed.turns.filter((turn) => turn.turn > seen);
        if (fresh.length > 0) noteBatch(fresh, performance.now() - startedPoll, false);
        seen = feed.turns[feed.turns.length - 1]?.turn ?? seen;
        if (seen === before) {
          stalls++;
          if (stalls > 50) throw new Error("An AI seat did not play");
        } else {
          stalls = 0;
          analysis = await verifyReplay(host.client);
        }
        continue;
      }

      const player = players.find((candidate) => candidate.seat === current.seat);
      if (!player) throw new Error(`Seat ${current.seat} is not one of the driver accounts`);
      const count = (personalTurns.get(player.seat) ?? 0) + 1;
      personalTurns.set(player.seat, count);
      let live = view;
      const last = lastChatAt.get(player.seat) ?? 0;
      const wantChat = options.humans >= 2 && (count === 1 || (count % 8 === 0 && Date.now() - last > 11_000));
      if (wantChat && live.expectedTurn !== null) {
        await sendChat(player, live.expectedTurn);
        live = await player.client.view(gameId);
      }
      if (!report.checks.illegalAction) {
        await checkIllegal(player, live);
        live = await player.client.view(gameId);
      }
      if (live.state === null || live.expectedTurn === null || live.currentSeat !== player.seat) {
        throw new Error("The view changed before the human could play");
      }
      const state = asGameState(live.state);
      if (activeSeat(state) !== player.seat) {
        throw new Error(`Engine active seat does not match server seat ${player.seat}`);
      }
      const actions = chooseActions(state, player.seat, options.seed, options.policy, live.expectedTurn);
      try {
        previewTurn(state, player.seat, actions);
      } catch (error) {
        const message = error instanceof Error ? error.message : "illegal draft";
        throw new Error(`Policy ${options.policy} produced an illegal turn: ${message}`);
      }
      const playedTurn = live.expectedTurn;
      const body = JSON.stringify({
        expectedTurn: playedTurn,
        actions,
        requestId: newRequestId(`t${playedTurn}`),
        rulesVersion: live.rulesVersion,
      });
      const response = await player.client.postTurn(gameId, body);
      if (response.status !== 200 || !response.game) {
        throw new Error(`Turn ${playedTurn} was rejected: HTTP ${response.status} ${response.code}`);
      }
      const committed = viewIdentity(response.game);
      const feed = await player.client.allTurns(gameId, 0);
      const fresh = feed.turns.filter((turn) => turn.turn > seen);
      if (!fresh.some((turn) => turn.turn === playedTurn && turn.seat === player.seat && turn.kind === "human")) {
        throw new Error(`The server did not record human turn ${playedTurn}`);
      }
      noteBatch(fresh, response.ms, true);
      seen = feed.turns[feed.turns.length - 1]?.turn ?? seen;
      analysis = await verifyReplay(player.client);
      if (!report.checks.repeatedRequest) {
        await checkRetryAndStale(player, body, committed, playedTurn, live.rulesVersion);
      }
    }

    const finalView = await host.client.view(gameId);
    report.status = finalView.status;
    report.finished = finalView.status === "completed";
    report.serverScores = finalView.scores;
    report.seatKinds = finalView.seats.map((seat) => seat.kind);
    report.replayCursors = finalView.seats.every((seat) => seat.replayCursor !== null)
      ? finalView.seats.map((seat) => seat.replayCursor ?? 0)
      : null;
    const finalFeed = await host.client.allTurns(gameId, 0);
    report.turnsPlayed = finalFeed.latestTurn;
    if (analysis === null && finalFeed.turns.length > 0) analysis = await verifyReplay(host.client);
    report.analysis = analysis;
    if (analysis) report.rounds = roundsPlayed(analysis.finalState);
    report.checks.accepted = report.turnsPlayed > 0;

    if (finalFeed.turns.length > 0) {
      const pivot = finalFeed.turns[Math.floor(finalFeed.turns.length / 2)] ?? finalFeed.turns[0];
      if (!pivot) throw new Error("Reconnect found no turns");
      const tail = await host.client.allTurns(gameId, pivot.turn);
      const expected = finalFeed.turns.filter((turn) => turn.turn > pivot.turn);
      if (canonical(tail.turns) !== canonical(expected)) {
        throw new Error("An events-since reconnect did not match the earlier feed");
      }
      report.checks.reconnect = true;
    }

    if (report.finished && analysis && canonical(finalView.scores) !== canonical(analysis.standings)) {
      throw new Error("The server score does not match the engine score of the final snapshot");
    }
    report.checks.score = true;
    if (options.humans < 2) report.checks.chat = true;
    if (options.toEnd && !report.finished) throw new Error(`The game stopped at status ${report.status ?? "unknown"}`);
    if (options.toEnd && report.turnsPlayed !== options.seats * TOTAL_ROUNDS) {
      throw new Error(`Expected ${options.seats * TOTAL_ROUNDS} turns and saw ${report.turnsPlayed}`);
    }
    if (!options.toEnd && options.turns !== null && report.turnsPlayed < options.turns) {
      throw new Error(`Expected at least ${options.turns} turns and saw ${report.turnsPlayed}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Playtest failed";
    if (!report.failures.includes(message)) report.failures.push(message);
  } finally {
    report.elapsedMs = performance.now() - started;
    if (report.failures.length === 0) {
      const pending = (Object.keys(report.checks) as (keyof typeof report.checks)[]).filter((name) => !report.checks[name]);
      if (pending.length > 0) report.failures.push(`Checks did not run: ${pending.join(", ")}`);
    }
    try {
      writeReport(options.outDir, report, baseline);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not write the report";
      if (!report.failures.includes(message)) report.failures.push(message);
    }
  }
  if (report.failures.length > 0) {
    console.error(report.failures.join("\n"));
    return 1;
  }
  console.log(`Report written to ${options.outDir}`);
  return 0;
}
