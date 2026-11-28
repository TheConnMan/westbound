import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  CITY_BY_ID,
  formatMoney,
  type GameState,
  type ScoreStanding,
} from "../../packages/engine/src/index.ts";
import {
  type Analysis,
  type BaselineFigures,
  type SeatDebt,
  type SeatIncome,
} from "./analyze.ts";

export interface CheckFlags {
  accepted: boolean;
  replay: boolean;
  staleTurn: boolean;
  repeatedRequest: boolean;
  illegalAction: boolean;
  chat: boolean;
  reconnect: boolean;
  score: boolean;
  lobby: boolean;
}

export interface PlaytestReport {
  seats: number;
  humans: number;
  aiLevel: string;
  policy: string;
  seed: number;
  toEnd: boolean;
  turnCap: number | null;
  gameId: string | null;
  status: string | null;
  rounds: number | null;
  turnsPlayed: number;
  finished: boolean;
  checks: CheckFlags;
  failures: string[];
  serverScores: unknown;
  analysis: Analysis | null;
  seatKinds: string[];
  elapsedMs: number;
  chatSkipped: boolean;
  observed: boolean;
  replayCursors: number[] | null;
}

export function emptyChecks(): CheckFlags {
  return {
    accepted: false,
    replay: false,
    staleTurn: false,
    repeatedRequest: false,
    illegalAction: false,
    chat: false,
    reconnect: false,
    score: false,
    lobby: false,
  };
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function maxOf(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((best, value) => Math.max(best, value), 0);
}

function fmt(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  return value.toFixed(digits);
}

function pct(part: number, total: number): string {
  if (total === 0) return "n/a";
  return `${((part / total) * 100).toFixed(1)}%`;
}

function money(units: number): string {
  return formatMoney(units);
}

function kindLabel(kind: string): string {
  if (kind === "ai") return "AI";
  if (kind === "timeout") return "timeout";
  if (kind === "human") return "human";
  return kind;
}

function kindCounts(turns: { kind: string }[]): { human: number; ai: number; timeout: number } {
  const counts = { human: 0, ai: 0, timeout: 0 };
  for (const turn of turns) {
    if (turn.kind === "human" || turn.kind === "ai" || turn.kind === "timeout") counts[turn.kind] += 1;
  }
  return counts;
}

function gapsFor(turns: Analysis["turns"], kind: string): number[] {
  const values: number[] = [];
  for (const turn of turns) {
    if (turn.kind === kind && turn.gapMs !== null) values.push(turn.gapMs);
  }
  return values;
}

function baselinePct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "unavailable";
  return `${value.toFixed(1)}%`;
}

export function baselineParagraphs(analysis: Analysis, baseline: BaselineFigures, finished: boolean): string[] {
  const seats = analysis.finalState.seatCount;
  const lines: string[] = [];
  lines.push(
    finished
      ? "Compared with docs/balance-baseline.md (3000 games, seed 1869)."
      : "Compared with docs/balance-baseline.md (3000 games, seed 1869). This game stopped early, so the end-of-game figures are only a rough check.",
  );
  const owned = Object.values(analysis.ownedTracksBySeat).reduce((sum, count) => sum + count, 0);
  const perSeat = seats === 0 ? 0 : owned / seats;
  const expectedTracks = baseline.tracksPerSeat[seats];
  if (expectedTracks !== undefined) {
    lines.push(
      `Owned track per seat is ${perSeat.toFixed(2)}, including each seat's opening spur. The ${seats}-seat baseline is ${expectedTracks}.`,
    );
  }
  lines.push(
    `Contested builds are ${pct(analysis.contestedBuilds, analysis.totalBuilds)} of track laid during play (${analysis.contestedBuilds} of ${analysis.totalBuilds}). The baseline is ${baselinePct(baseline.contestedPct)}.`,
  );
  lines.push(
    `Regional shipments are ${pct(analysis.shipments.regional, analysis.shipments.total)} of deliveries. The baseline is ${baselinePct(baseline.regionalPct)}.`,
  );
  const issued = Object.values(analysis.debt).filter((seat) => seat.issued).length;
  const arrears = Object.values(analysis.debt).filter((seat) => seat.everArrears).length;
  lines.push(
    `Seats that issued a bond: ${pct(issued, seats)}. The baseline is ${baselinePct(baseline.bondPct)}.`,
  );
  lines.push(
    `Seats that hit arrears: ${pct(arrears, seats)}. The baseline is ${baselinePct(baseline.arrearsPct)}.`,
  );
  const standings = analysis.standings.standings;
  const winner = standings[0];
  const last = standings[standings.length - 1];
  const gap = winner && last ? winner.total - last.total : null;
  const expectedGap = baseline.spreadGap[seats];
  if (gap !== null) {
    lines.push(
      `Winner minus last place is ${gap} score points. The ${seats}-seat baseline average gap is ${expectedGap === undefined ? "unavailable" : expectedGap}.`,
    );
  }
  if (finished && seats === 4 && baseline.townLevelsPerSeatRound15 !== null) {
    lines.push(
      `Town levels per seat finished at ${analysis.townLevelsPerSeat.toFixed(2)}. The 4-seat baseline at round 15 is ${baseline.townLevelsPerSeatRound15}.`,
    );
  }
  return lines;
}

function cityName(id: string): string {
  for (const [cityId, city] of Object.entries(CITY_BY_ID)) {
    if (cityId === id) return city.name;
  }
  return id;
}

function incomeLine(seat: string, income: SeatIncome): string {
  return `Seat ${seat} income: rent ${money(income.rent)}, shipments ${money(income.shipment)}, tolls ${money(income.toll)}.`;
}

function debtLine(seat: string, debt: SeatDebt): string {
  const issued = debt.issued ? " Issued a bond." : " Issued no bond.";
  const bonds = debt.bonds === 1 ? "1 bond" : `${debt.bonds} bonds`;
  return `Seat ${seat} debt: ${bonds} now, peak ${debt.peakBonds}, arrears ${money(debt.arrears)}.${issued}`;
}

function standingLine(standing: ScoreStanding, state: GameState, kinds: string[]): string {
  const seatState = state.seats[standing.seat];
  const home = seatState ? CITY_BY_ID[seatState.homeCityId].name : "unknown";
  const kind = kindLabel(kinds[standing.seat] ?? "unknown");
  return `${standing.rank}. Seat ${standing.seat} (${kind}, ${home}), net worth ${money(standing.total)}, cash ${money(standing.cash)}, bonds ${standing.bonds}, arrears ${money(standing.arrears)}.`;
}

function wallClockLines(analysis: Analysis): string[] {
  const counts = kindCounts(analysis.turns);
  const lines = [
    "Wall-clock gaps subtract the previous turn's completedAt from this turn's completedAt. The first gap starts from the game's created time when that time is known. For a human seat, the gap is how long that player took.",
    `Human gaps averaged ${fmt(mean(gapsFor(analysis.turns, "human")))} ms (max ${fmt(maxOf(gapsFor(analysis.turns, "human")))} ms) across ${gapsFor(analysis.turns, "human").length} turns.`,
    `AI gaps averaged ${fmt(mean(gapsFor(analysis.turns, "ai")))} ms (max ${fmt(maxOf(gapsFor(analysis.turns, "ai")))} ms) across ${gapsFor(analysis.turns, "ai").length} turns.`,
    `Timeout gaps averaged ${fmt(mean(gapsFor(analysis.turns, "timeout")))} ms (max ${fmt(maxOf(gapsFor(analysis.turns, "timeout")))} ms) across ${gapsFor(analysis.turns, "timeout").length} turns.`,
    `Turns by kind: ${counts.human} human, ${counts.ai} AI, ${counts.timeout} timeout.`,
  ];
  return lines;
}

export function renderMarkdown(report: PlaytestReport, baseline: BaselineFigures | null): string {
  const lines: string[] = [];
  lines.push("# Playtest");
  lines.push("");
  if (report.observed) {
    const kinds = report.seatKinds.length === 0 ? "unknown" : report.seatKinds.join(", ");
    lines.push(`Observed game ${report.gameId ?? "unknown"}. ${report.seats} seats (${kinds}).`);
    lines.push(
      `Status: ${report.status ?? "unknown"}. Rounds completed: ${report.rounds ?? "unknown"}. Turns recorded: ${report.turnsPlayed}. Read in ${fmt(report.elapsedMs)} ms.`,
    );
    if (report.failures.length > 0) lines.push(`Could not finish the report: ${report.failures.join(" ")}`);
  } else {
    const humans = report.humans === 1 ? "1 human" : `${report.humans} humans`;
    const length = report.toEnd ? "Played to the end." : `Played ${report.turnsPlayed} turns (cap ${report.turnCap ?? report.turnsPlayed}).`;
    lines.push(
      `${report.seats} seats, ${humans}, AI level ${report.aiLevel}, human policy ${report.policy}, seed ${report.seed}. ${length}`,
    );
    lines.push(
      `Status: ${report.status ?? "unknown"}. Rounds completed: ${report.rounds ?? "unknown"}. Turns recorded: ${report.turnsPlayed}. Elapsed ${fmt(report.elapsedMs)} ms.`,
    );
    lines.push(
      "Human actions use this seed. The server draws its own seed for rules and for AI seats.",
    );
    if (report.failures.length === 0) lines.push("Checks passed.");
    else lines.push(`Checks failed: ${report.failures.join(" ")}`);
  }
  lines.push("");

  const analysis = report.analysis;
  if (!analysis) {
    lines.push("No completed replay was available to summarize.");
    return `${lines.join("\n")}\n`;
  }

  const humanRt = analysis.turns
    .filter((turn) => turn.kind === "human" && turn.serverRoundTripMs !== null)
    .map((turn) => turn.serverRoundTripMs ?? 0);
  const chains = new Map<number, number>();
  const replay = analysis.turns.map((turn) => turn.replayMs);
  for (const turn of analysis.turns) {
    if (turn.chainId !== null && turn.aiChainMs !== null && !chains.has(turn.chainId)) {
      chains.set(turn.chainId, turn.aiChainMs);
    }
  }
  lines.push("## Timing");
  lines.push("");
  if (humanRt.length > 0 || chains.size > 0) {
    lines.push(
      `Human turn server round trip averaged ${fmt(mean(humanRt))} ms (max ${fmt(maxOf(humanRt))} ms) across ${humanRt.length} posts. That time includes any AI turns the server played before it responded.`,
    );
    const chainCount = chains.size;
    lines.push(
      `AI chains averaged ${fmt(mean([...chains.values()]))} ms (max ${fmt(maxOf([...chains.values()]))} ms) across ${chainCount} ${chainCount === 1 ? "chain" : "chains"}. Each chain's time is the round trip of the request that played those AI seats, counted once.`,
    );
  }
  lines.push(`Local engine replay averaged ${fmt(mean(replay), 2)} ms per turn.`);
  if (analysis.turns.some((turn) => turn.completedAt !== null)) {
    for (const line of wallClockLines(analysis)) lines.push(line);
  } else {
    const counts = kindCounts(analysis.turns);
    lines.push(`Turns by kind: ${counts.human} human, ${counts.ai} AI, ${counts.timeout} timeout.`);
  }
  lines.push("Per-turn times are in report.json.");
  lines.push("");

  if (report.replayCursors) {
    lines.push("## Replay acknowledgements");
    lines.push("");
    report.replayCursors.forEach((cursor, seat) => {
      lines.push(cursor > 0
        ? `Seat ${seat} acknowledged through turn ${cursor}.`
        : `Seat ${seat} has not acknowledged a turn.`);
    });
    lines.push("");
  }

  lines.push("## Routes");
  lines.push("");
  for (const [seat, edges] of Object.entries(analysis.trackBuiltBySeat)) {
    const owned = analysis.ownedTracksBySeat[seat] ?? 0;
    const listed = edges.length === 0 ? "none" : edges.join(", ");
    lines.push(`Seat ${seat} built ${edges.length} segments (${listed}). Final owned track: ${owned}.`);
  }
  if (analysis.passesRaced.length === 0) {
    lines.push("No pass was touched by more than one seat.");
  } else {
    for (const race of analysis.passesRaced) {
      lines.push(`${race.name} was raced by seats ${race.seats.join(", ")}: ${race.edges.join(", ")}.`);
    }
  }
  lines.push("");

  lines.push("## Towns");
  lines.push("");
  const towns: string[] = [];
  for (const [townId, town] of Object.entries(analysis.finalState.towns)) {
    if (!town) continue;
    towns.push(`${cityName(townId)} (${town.improvement.replaceAll("_", " ")}, seat ${town.owner})`);
  }
  lines.push(towns.length === 0 ? "No towns." : towns.join(", ") + ".");
  lines.push(`Town levels per seat: ${analysis.townLevelsPerSeat.toFixed(2)}.`);
  lines.push("");

  lines.push("## Income");
  lines.push("");
  for (const [seat, income] of Object.entries(analysis.income)) lines.push(incomeLine(seat, income));
  lines.push(
    `Shipments: ${analysis.shipments.total} total, ${analysis.shipments.regional} regional, ${analysis.shipments.local} local.`,
  );
  lines.push("");

  lines.push("## Debt");
  lines.push("");
  for (const [seat, debt] of Object.entries(analysis.debt)) lines.push(debtLine(seat, debt));
  lines.push("");

  lines.push("## Standings");
  lines.push("");
  if (report.observed) {
    lines.push(report.finished
      ? "Standings are the engine score of the final snapshot, printed with formatMoney."
      : "The game is still in progress. Standings are the engine score of the latest snapshot, printed with formatMoney.");
  } else if (report.finished && report.serverScores !== null) {
    lines.push("The server score matches the engine score of the final snapshot.");
  } else {
    lines.push("The server scores field is empty until the game ends. These standings are the engine score of the latest snapshot.");
  }
  for (const standing of analysis.standings.standings) {
    lines.push(standingLine(standing, analysis.finalState, report.seatKinds));
  }
  lines.push("");

  if (baseline) {
    lines.push("## Baseline");
    lines.push("");
    for (const paragraph of baselineParagraphs(analysis, baseline, report.finished)) lines.push(paragraph);
    lines.push("");
  }

  lines.push("## Narrative");
  lines.push("");
  analysis.lines.forEach((line, index) => {
    lines.push(`${index + 1}. ${line}`);
  });
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export function writeReport(outDir: string, report: PlaytestReport, baseline: BaselineFigures | null): void {
  mkdirSync(outDir, { recursive: true });
  const markdown = renderMarkdown(report, baseline);
  const json = {
    seats: report.seats,
    humans: report.humans,
    aiLevel: report.aiLevel,
    policy: report.policy,
    seed: report.seed,
    toEnd: report.toEnd,
    turnCap: report.turnCap,
    gameId: report.gameId,
    status: report.status,
    rounds: report.rounds,
    turnsPlayed: report.turnsPlayed,
    finished: report.finished,
    elapsedMs: report.elapsedMs,
    chatSkipped: report.chatSkipped,
    checks: report.checks,
    failures: report.failures,
    serverScores: report.serverScores,
    seatKinds: report.seatKinds,
    observed: report.observed,
    replayCursors: report.replayCursors,
    baseline: report.analysis && baseline ? baselineParagraphs(report.analysis, baseline, report.finished) : [],
    turns: report.analysis?.turns ?? [],
    trackBuiltBySeat: report.analysis?.trackBuiltBySeat ?? {},
    ownedTracksBySeat: report.analysis?.ownedTracksBySeat ?? {},
    contestedBuilds: report.analysis?.contestedBuilds ?? 0,
    siblingLaneBuilds: report.analysis?.siblingLaneBuilds ?? 0,
    adjacentRivalBuilds: report.analysis?.adjacentRivalBuilds ?? 0,
    totalBuilds: report.analysis?.totalBuilds ?? 0,
    passesRaced: report.analysis?.passesRaced ?? [],
    income: report.analysis?.income ?? {},
    debt: report.analysis?.debt ?? {},
    shipments: report.analysis?.shipments ?? { total: 0, regional: 0, local: 0 },
    townLevelsPerSeat: report.analysis?.townLevelsPerSeat ?? null,
    standings: report.analysis?.standings ?? null,
    narrative: report.analysis?.lines ?? [],
  };
  writeFileSync(path.join(outDir, "report.json"), `${JSON.stringify(json, null, 2)}\n`);
  writeFileSync(path.join(outDir, "report.md"), markdown);
}
