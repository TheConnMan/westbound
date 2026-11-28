import os from "node:os";
import { performance } from "node:perf_hooks";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import {
  CITY_IDS,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGE_IDS,
  EDGES_BY_NODE,
  LOCAL_CONTRACT_COUNT,
  MAX_BONDS,
  START_PAIRS,
  TOTAL_ROUNDS,
  XorShift32,
  activeSeat,
  applyTurn,
  botTurn,
  createGame,
  isOver,
  parseContractId,
  score,
  type BotLevel,
  type CityId,
  type EdgeId,
  type GameState,
} from "../src/index.ts";
import { SIBLING_EDGE } from "../src/bots/precomputed.ts";

interface SimOptions {
  games: number;
  seed: number;
  workers: number;
}

interface HomeStats {
  appearances: number;
  expectedWins: number;
  wins: number;
  scoreSum: number;
}

interface SeatCountStats {
  games: number;
  winsBySeat: number[];
  scoreBySeat: number[];
  winnerScoreSum: number;
  runnerUpScoreSum: number;
  lastScoreSum: number;
  spreadTopBottomSum: number;
  spreadTopSecondSum: number;
  finalTrackSum: number;
}

interface TimingStats {
  turns: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
}

interface AggregateStats {
  games: number;
  totalTurns: number;
  bySeatCount: Record<number, SeatCountStats>;
  byHome: Record<string, HomeStats>;
  // Route competition
  totalBuilds: number;
  contestedBuilds: number;
  siblingLaneBuilds: number;
  adjacentRivalBuilds: number;
  gamesWithCompetition: number;
  // Growth per round (index 0..15)
  roundTrackSum: number[];
  roundTownCountSum: number[];
  roundTownLevelsSum: number[];
  roundSeatCountSum: number[];
  // Freight
  totalShipments: number;
  localShipments: number;
  repeatLocalShipments: number;
  regionalShipments: number;
  // Debt distress
  totalSeats: number;
  seatsIssuedBond: number;
  seatsWithArrears: number;
  seatsWithSixBonds: number;
  seatsDistressed: number;
  seatsFinishedDistressed: number;
  gamesWithDistress: number;
  peakBondSum: number;
  // Scores
  minScore: number;
  maxScore: number;
  spreads: number[];
  // Level matchup in mixed games
  mixedStdAppearances: number;
  mixedStdWins: number;
  mixedStdScoreSum: number;
  mixedEasyAppearances: number;
  mixedEasyWins: number;
  mixedEasyScoreSum: number;
  // Timing
  timingEasy: TimingStats;
  timingStandard: TimingStats;
}

function emptyAggregate(): AggregateStats {
  const bySeatCount: Record<number, SeatCountStats> = {};
  for (let n = 2; n <= 6; n++) {
    bySeatCount[n] = {
      games: 0,
      winsBySeat: Array.from({ length: n }, () => 0),
      scoreBySeat: Array.from({ length: n }, () => 0),
      winnerScoreSum: 0,
      runnerUpScoreSum: 0,
      lastScoreSum: 0,
      spreadTopBottomSum: 0,
      spreadTopSecondSum: 0,
      finalTrackSum: 0,
    };
  }
  const byHome: Record<string, HomeStats> = {};
  for (const pair of START_PAIRS) {
    byHome[pair.homeCityId] = { appearances: 0, expectedWins: 0, wins: 0, scoreSum: 0 };
  }
  return {
    games: 0,
    totalTurns: 0,
    bySeatCount,
    byHome,
    totalBuilds: 0,
    contestedBuilds: 0,
    siblingLaneBuilds: 0,
    adjacentRivalBuilds: 0,
    gamesWithCompetition: 0,
    roundTrackSum: Array.from({ length: TOTAL_ROUNDS }, () => 0),
    roundTownCountSum: Array.from({ length: TOTAL_ROUNDS }, () => 0),
    roundTownLevelsSum: Array.from({ length: TOTAL_ROUNDS }, () => 0),
    roundSeatCountSum: Array.from({ length: TOTAL_ROUNDS }, () => 0),
    totalShipments: 0,
    localShipments: 0,
    repeatLocalShipments: 0,
    regionalShipments: 0,
    totalSeats: 0,
    seatsIssuedBond: 0,
    seatsWithArrears: 0,
    seatsWithSixBonds: 0,
    seatsDistressed: 0,
    seatsFinishedDistressed: 0,
    gamesWithDistress: 0,
    peakBondSum: 0,
    minScore: Infinity,
    maxScore: -Infinity,
    spreads: [],
    mixedStdAppearances: 0,
    mixedStdWins: 0,
    mixedStdScoreSum: 0,
    mixedEasyAppearances: 0,
    mixedEasyWins: 0,
    mixedEasyScoreSum: 0,
    timingEasy: { turns: 0, totalMs: 0, maxMs: 0, samples: [] },
    timingStandard: { turns: 0, totalMs: 0, maxMs: 0, samples: [] },
  };
}

function mergeAggregate(target: AggregateStats, part: AggregateStats): void {
  target.games += part.games;
  target.totalTurns += part.totalTurns;
  for (let n = 2; n <= 6; n++) {
    const t = target.bySeatCount[n]!;
    const p = part.bySeatCount[n]!;
    t.games += p.games;
    t.winnerScoreSum += p.winnerScoreSum;
    t.runnerUpScoreSum += p.runnerUpScoreSum;
    t.lastScoreSum += p.lastScoreSum;
    t.spreadTopBottomSum += p.spreadTopBottomSum;
    t.spreadTopSecondSum += p.spreadTopSecondSum;
    t.finalTrackSum += p.finalTrackSum;
    for (let s = 0; s < n; s++) {
      t.winsBySeat[s]! += p.winsBySeat[s]!;
      t.scoreBySeat[s]! += p.scoreBySeat[s]!;
    }
  }
  for (const pair of START_PAIRS) {
    const t = target.byHome[pair.homeCityId]!;
    const p = part.byHome[pair.homeCityId]!;
    t.appearances += p.appearances;
    t.expectedWins += p.expectedWins;
    t.wins += p.wins;
    t.scoreSum += p.scoreSum;
  }
  target.totalBuilds += part.totalBuilds;
  target.contestedBuilds += part.contestedBuilds;
  target.siblingLaneBuilds += part.siblingLaneBuilds;
  target.adjacentRivalBuilds += part.adjacentRivalBuilds;
  target.gamesWithCompetition += part.gamesWithCompetition;
  for (let r = 0; r < TOTAL_ROUNDS; r++) {
    target.roundTrackSum[r]! += part.roundTrackSum[r]!;
    target.roundTownCountSum[r]! += part.roundTownCountSum[r]!;
    target.roundTownLevelsSum[r]! += part.roundTownLevelsSum[r]!;
    target.roundSeatCountSum[r]! += part.roundSeatCountSum[r]!;
  }
  target.totalShipments += part.totalShipments;
  target.localShipments += part.localShipments;
  target.repeatLocalShipments += part.repeatLocalShipments;
  target.regionalShipments += part.regionalShipments;
  target.totalSeats += part.totalSeats;
  target.seatsIssuedBond += part.seatsIssuedBond;
  target.seatsWithArrears += part.seatsWithArrears;
  target.seatsWithSixBonds += part.seatsWithSixBonds;
  target.seatsDistressed += part.seatsDistressed;
  target.seatsFinishedDistressed += part.seatsFinishedDistressed;
  target.gamesWithDistress += part.gamesWithDistress;
  target.peakBondSum += part.peakBondSum;
  if (part.minScore < target.minScore) target.minScore = part.minScore;
  if (part.maxScore > target.maxScore) target.maxScore = part.maxScore;
  for (const sp of part.spreads) target.spreads.push(sp);
  target.mixedStdAppearances += part.mixedStdAppearances;
  target.mixedStdWins += part.mixedStdWins;
  target.mixedStdScoreSum += part.mixedStdScoreSum;
  target.mixedEasyAppearances += part.mixedEasyAppearances;
  target.mixedEasyWins += part.mixedEasyWins;
  target.mixedEasyScoreSum += part.mixedEasyScoreSum;

  for (const key of ["timingEasy", "timingStandard"] as const) {
    const t = target[key];
    const p = part[key];
    t.turns += p.turns;
    t.totalMs += p.totalMs;
    if (p.maxMs > t.maxMs) t.maxMs = p.maxMs;
    for (const sample of p.samples) t.samples.push(sample);
  }
}

function deriveSeed(masterSeed: number, salt: number): number {
  let x = (masterSeed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function chooseLevels(seatCount: number, gameIndex: number, rng: XorShift32): { levels: BotLevel[]; isMixed: boolean } {
  const mode = gameIndex % 3;
  if (mode === 0) {
    return { levels: Array.from({ length: seatCount }, () => "standard"), isMixed: false };
  }
  if (mode === 1) {
    return { levels: Array.from({ length: seatCount }, () => "easy"), isMixed: false };
  }
  const stdCount = Math.floor(seatCount / 2) + (gameIndex % 2 === 0 && seatCount % 2 === 1 ? 1 : 0);
  const levels: BotLevel[] = [];
  for (let i = 0; i < seatCount; i++) {
    levels.push(i < stdCount ? "standard" : "easy");
  }
  rng.shuffle(levels);
  return { levels, isMixed: true };
}

function isRivalOnSiblingOrAdjacent(
  trackOwners: Readonly<Record<EdgeId, number | null>>,
  owner: number,
  edgeId: EdgeId,
): { siblingRival: boolean; adjacentRival: boolean } {
  const sib = SIBLING_EDGE[edgeId];
  const siblingRival = sib !== null && trackOwners[sib] !== null && trackOwners[sib] !== owner;

  let adjacentRival = false;
  const [u, v] = EDGE_BY_ID[edgeId].endpoints;
  for (const node of [u, v] as const) {
    for (const adj of EDGES_BY_NODE[node]) {
      if (adj.id === edgeId || adj.id === sib) continue;
      const adjOwner = trackOwners[adj.id];
      if (adjOwner !== null && adjOwner !== owner) {
        adjacentRival = true;
        break;
      }
    }
    if (adjacentRival) break;
  }

  return { siblingRival, adjacentRival };
}

function simulateRange(masterSeed: number, startGame: number, endGame: number): AggregateStats {
  const stats = emptyAggregate();

  for (let gameIdx = startGame; gameIdx < endGame; gameIdx++) {
    const seatCount = 2 + (gameIdx % 5);
    const gameSeed = deriveSeed(masterSeed, gameIdx);
    const metaRng = new XorShift32(deriveSeed(gameSeed, 0x51a7));
    const { levels, isMixed } = chooseLevels(seatCount, gameIdx, metaRng);

    let state = createGame({ seatCount }, gameSeed);
    const openingState: GameState = structuredClone(state);
    const turnLog: { seat: number; actions: ReturnType<typeof botTurn>; seed: number }[] = [];

    const seatHadArrears = Array.from({ length: seatCount }, () => false);
    const seatHitSixBonds = Array.from({ length: seatCount }, () => false);
    const seatIssuedBond = Array.from({ length: seatCount }, () => false);
    const seatPeakBonds = Array.from({ length: seatCount }, () => 0);
    const seatLocalShipCounts = Array.from({ length: seatCount }, () =>
      Array.from({ length: LOCAL_CONTRACT_COUNT }, () => 0),
    );
    let gameHadCompetition = false;
    let turnNumber = 0;

    while (!isOver(state)) {
      const seat = activeSeat(state);
      if (seat === null) {
        throw new Error(`Game ${gameIdx} (seed ${gameSeed}): activeSeat is null before game over`);
      }
      const level = levels[seat]!;
      const turnSeed = deriveSeed(gameSeed, turnNumber + 1);
      const t0 = performance.now();
      const actions = botTurn(state, seat, turnSeed, level);
      const elapsed = performance.now() - t0;

      const timing = level === "easy" ? stats.timingEasy : stats.timingStandard;
      timing.turns++;
      timing.totalMs += elapsed;
      if (elapsed > timing.maxMs) timing.maxMs = elapsed;
      // Reservoir-like subsampling for p95 timing calculation (keep bounded memory)
      if ((gameIdx + turnNumber) % 23 === 0) {
        timing.samples.push(elapsed);
      }

      const beforeCash = state.seats.map((s) => s.cash);
      const beforeBonds = state.seats.map((s) => s.bonds);
      const beforeArrears = state.seats.map((s) => s.arrears);
      const preTrackOwners = { ...state.trackOwners };
      const roundBefore = state.round;
      const slotBefore = state.slot;

      let result;
      try {
        result = applyTurn(state, seat, actions, turnSeed);
      } catch (err) {
        throw new Error(
          `Rejected bot turn in game ${gameIdx} (seed=${gameSeed}, turn=${turnNumber}, seat=${seat}, level=${level}): ${String(err)}`,
        );
      }
      turnLog.push({ seat, actions, seed: turnSeed });

      // Check ledger arithmetic & track metrics on events
      const cashDeltas = Array.from({ length: seatCount }, () => 0);
      const bondDeltas = Array.from({ length: seatCount }, () => 0);
      const arrearsDeltas = Array.from({ length: seatCount }, () => 0);

      for (const ev of result.events) {
        if (ev.type === "ledgerChanged") {
          cashDeltas[ev.owner]! += ev.cashDelta;
          bondDeltas[ev.owner]! += ev.bondDelta;
          arrearsDeltas[ev.owner]! += ev.arrearsDelta;
          if (ev.reason === "issueBond") {
            seatIssuedBond[ev.owner] = true;
          }
        } else if (ev.type === "trackBuilt") {
          stats.totalBuilds++;
          const comp = isRivalOnSiblingOrAdjacent(preTrackOwners, ev.owner, ev.edgeId);
          if (comp.siblingRival || comp.adjacentRival) {
            stats.contestedBuilds++;
            gameHadCompetition = true;
          }
          if (comp.siblingRival) stats.siblingLaneBuilds++;
          if (comp.adjacentRival) stats.adjacentRivalBuilds++;
          preTrackOwners[ev.edgeId] = ev.owner;
        } else if (ev.type === "shipmentDelivered") {
          stats.totalShipments++;
          const parsed = parseContractId(ev.contractId);
          if (parsed === null) {
            throw new Error(`Invalid contractId in event: ${ev.contractId}`);
          }
          if (parsed.templateIndex < LOCAL_CONTRACT_COUNT) {
            stats.localShipments++;
            const prevCount = seatLocalShipCounts[ev.shipper]![parsed.templateIndex]!;
            if (prevCount >= 1) {
              stats.repeatLocalShipments++;
            }
            seatLocalShipCounts[ev.shipper]![parsed.templateIndex] = prevCount + 1;
          } else {
            stats.regionalShipments++;
          }
        }
      }

      for (let i = 0; i < seatCount; i++) {
        const afterSeat = result.state.seats[i]!;
        if (afterSeat.cash !== beforeCash[i]! + cashDeltas[i]!) {
          throw new Error(
            `Arithmetic inconsistency (cash) in game ${gameIdx} turn ${turnNumber} seat ${i}: expected ${beforeCash[i]! + cashDeltas[i]!}, got ${afterSeat.cash}`,
          );
        }
        if (afterSeat.bonds !== beforeBonds[i]! + bondDeltas[i]!) {
          throw new Error(
            `Arithmetic inconsistency (bonds) in game ${gameIdx} turn ${turnNumber} seat ${i}: expected ${beforeBonds[i]! + bondDeltas[i]!}, got ${afterSeat.bonds}`,
          );
        }
        if (afterSeat.arrears !== beforeArrears[i]! + arrearsDeltas[i]!) {
          throw new Error(
            `Arithmetic inconsistency (arrears) in game ${gameIdx} turn ${turnNumber} seat ${i}: expected ${beforeArrears[i]! + arrearsDeltas[i]!}, got ${afterSeat.arrears}`,
          );
        }
        if (afterSeat.arrears > 0) seatHadArrears[i] = true;
        if (afterSeat.bonds >= MAX_BONDS) seatHitSixBonds[i] = true;
        if (afterSeat.bonds > seatPeakBonds[i]!) seatPeakBonds[i] = afterSeat.bonds;
      }

      state = result.state;
      turnNumber++;
      stats.totalTurns++;

      // Record end-of-round town and track growth
      if (slotBefore === seatCount - 1) {
        let trackCount = 0;
        for (let e = 0; e < EDGE_IDS.length; e++) {
          if (state.trackOwners[EDGE_IDS[e]!] !== null) trackCount++;
        }
        let townCount = 0;
        let townLevels = 0;
        for (let c = 0; c < CITY_IDS.length; c++) {
          const t = state.towns[CITY_IDS[c]!];
          if (t !== null) {
            townCount++;
            townLevels += t.improvement === "office" ? 1 : t.improvement === "depot" ? 2 : 3;
          }
        }
        stats.roundTrackSum[roundBefore]! += trackCount;
        stats.roundTownCountSum[roundBefore]! += townCount;
        stats.roundTownLevelsSum[roundBefore]! += townLevels;
        stats.roundSeatCountSum[roundBefore]! += seatCount;
      }
    }

    // Verify full deterministic replay from opening state + stored seeds & actions
    let replayState = createGame({ seatCount }, gameSeed);
    if (JSON.stringify(replayState) !== JSON.stringify(openingState)) {
      throw new Error(`Opening state replay divergence in game ${gameIdx} (seed=${gameSeed})`);
    }
    for (let t = 0; t < turnLog.length; t++) {
      const step = turnLog[t]!;
      replayState = applyTurn(replayState, step.seat, step.actions, step.seed).state;
    }
    if (JSON.stringify(replayState) !== JSON.stringify(state)) {
      throw new Error(`Final state replay divergence in game ${gameIdx} (seed=${gameSeed})`);
    }

    // Verify score arithmetic consistency
    const { standings } = score(state);
    for (const entry of standings) {
      const seatObj = state.seats[entry.seat]!;
      const recomputed =
        seatObj.cash + entry.cityValue + entry.townLevels - seatObj.bonds * 5 - seatObj.arrears;
      if (
        entry.cash !== seatObj.cash ||
        entry.bonds !== seatObj.bonds ||
        entry.arrears !== seatObj.arrears ||
        entry.total !== recomputed
      ) {
        throw new Error(`Score arithmetic inconsistency in game ${gameIdx} seat ${entry.seat}`);
      }
      if (entry.total < stats.minScore) stats.minScore = entry.total;
      if (entry.total > stats.maxScore) stats.maxScore = entry.total;
    }

    // Aggregate standings, home stats, distress, spread
    stats.games++;
    if (gameHadCompetition) stats.gamesWithCompetition++;
    const scStats = stats.bySeatCount[seatCount]!;
    scStats.games++;

    const winners = standings.filter((s) => s.rank === 1);
    const winShare = 1 / winners.length;
    const winnerTotal = standings[0]!.total;
    const runnerUpTotal = standings[1]!.total;
    const lastTotal = standings[standings.length - 1]!.total;
    const spread = winnerTotal - lastTotal;

    scStats.winnerScoreSum += winnerTotal;
    scStats.runnerUpScoreSum += runnerUpTotal;
    scStats.lastScoreSum += lastTotal;
    scStats.spreadTopBottomSum += spread;
    scStats.spreadTopSecondSum += winnerTotal - runnerUpTotal;
    let finalTracks = 0;
    for (let e = 0; e < EDGE_IDS.length; e++) {
      if (state.trackOwners[EDGE_IDS[e]!] !== null) finalTracks++;
    }
    scStats.finalTrackSum += finalTracks;
    stats.spreads.push(spread);

    let gameDistressed = false;
    for (const entry of standings) {
      const isWinner = entry.rank === 1;
      const winCredit = isWinner ? winShare : 0;
      scStats.winsBySeat[entry.seat]! += winCredit;
      scStats.scoreBySeat[entry.seat]! += entry.total;

      const homeCityId: CityId = state.seats[entry.seat]!.homeCityId;
      const hs = stats.byHome[homeCityId]!;
      hs.appearances++;
      hs.expectedWins += 1 / seatCount;
      hs.wins += winCredit;
      hs.scoreSum += entry.total;

      if (isMixed) {
        if (levels[entry.seat] === "standard") {
          stats.mixedStdAppearances++;
          stats.mixedStdWins += winCredit;
          stats.mixedStdScoreSum += entry.total;
        } else {
          stats.mixedEasyAppearances++;
          stats.mixedEasyWins += winCredit;
          stats.mixedEasyScoreSum += entry.total;
        }
      }

      stats.totalSeats++;
      if (seatIssuedBond[entry.seat]) stats.seatsIssuedBond++;
      if (seatHadArrears[entry.seat]) stats.seatsWithArrears++;
      if (seatHitSixBonds[entry.seat]) stats.seatsWithSixBonds++;
      if (seatHadArrears[entry.seat] || seatHitSixBonds[entry.seat]) {
        stats.seatsDistressed++;
        gameDistressed = true;
      }
      if (state.seats[entry.seat]!.arrears > 0 || state.seats[entry.seat]!.bonds >= MAX_BONDS) {
        stats.seatsFinishedDistressed++;
      }
      stats.peakBondSum += seatPeakBonds[entry.seat]!;
    }
    if (gameDistressed) stats.gamesWithDistress++;
  }

  return stats;
}

function parseArgs(argv: readonly string[]): SimOptions {
  let games = 3000;
  let seed = 1869;
  let workers = Math.max(1, Math.min(os.availableParallelism(), 8));

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--games" && argv[i + 1] !== undefined) {
      games = Number(argv[++i]);
    } else if (arg === "--seed" && argv[i + 1] !== undefined) {
      seed = Number(argv[++i]);
    } else if (arg === "--workers" && argv[i + 1] !== undefined) {
      workers = Number(argv[++i]);
    }
  }
  if (!Number.isInteger(games) || games < 1) {
    throw new Error(`Invalid --games value: ${String(games)}`);
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error(`Invalid --seed value: ${String(seed)}`);
  }
  if (!Number.isInteger(workers) || workers < 1) {
    workers = 1;
  }
  return { games, seed, workers };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx]!;
}

function fmtPct(num: number, den: number): string {
  return den === 0 ? "0.0%" : `${((num / den) * 100).toFixed(1)}%`;
}

function formatReport(stats: AggregateStats, opts: SimOptions, elapsedMs: number): string {
  const lines: string[] = [];
  lines.push(`# Westbound Balance Simulation Report`);
  lines.push("");
  lines.push(
    `Games: ${stats.games} (2–6 seats, mixed easy/standard levels) | Seed: ${opts.seed} | Turns: ${stats.totalTurns} | Wall time: ${(elapsedMs / 1000).toFixed(2)}s`,
  );
  lines.push(
    `Verification: 0 rejected turns, 0 ledger/score arithmetic errors, 0 replay divergences (${stats.games}/${stats.games} full replays matched).`,
  );
  lines.push("");

  // Bot timing
  const easyAvg = stats.timingEasy.turns > 0 ? stats.timingEasy.totalMs / stats.timingEasy.turns : 0;
  const stdAvg =
    stats.timingStandard.turns > 0 ? stats.timingStandard.totalMs / stats.timingStandard.turns : 0;
  const easyP95 = percentile(stats.timingEasy.samples, 0.95);
  const stdP95 = percentile(stats.timingStandard.samples, 0.95);
  lines.push("## Bot Timing & Level Strength");
  lines.push(
    `- easy: ${stats.timingEasy.turns} turns, avg ${easyAvg.toFixed(3)} ms, p95 ${easyP95.toFixed(3)} ms, max ${stats.timingEasy.maxMs.toFixed(2)} ms`,
  );
  lines.push(
    `- standard: ${stats.timingStandard.turns} turns, avg ${stdAvg.toFixed(3)} ms, p95 ${stdP95.toFixed(3)} ms, max ${stats.timingStandard.maxMs.toFixed(2)} ms`,
  );
  if (stats.mixedStdAppearances > 0 && stats.mixedEasyAppearances > 0) {
    lines.push(
      `- mixed tables: standard win rate ${fmtPct(stats.mixedStdWins, stats.mixedStdAppearances)} (avg score ${(stats.mixedStdScoreSum / stats.mixedStdAppearances).toFixed(1)}) vs easy ${fmtPct(stats.mixedEasyWins, stats.mixedEasyAppearances)} (avg score ${(stats.mixedEasyScoreSum / stats.mixedEasyAppearances).toFixed(1)})`,
    );
  }
  lines.push("");

  // Wins by rotation position
  lines.push("## Wins by Rotation Position (Seat Index)");
  lines.push("| Seats | Games | Seat 0 | Seat 1 | Seat 2 | Seat 3 | Seat 4 | Seat 5 |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (let n = 2; n <= 6; n++) {
    const sc = stats.bySeatCount[n]!;
    if (sc.games === 0) continue;
    const cells: string[] = [];
    for (let s = 0; s < 6; s++) {
      cells.push(s < n ? fmtPct(sc.winsBySeat[s]!, sc.games) : "—");
    }
    lines.push(`| ${n} | ${sc.games} | ${cells.join(" | ")} |`);
  }
  lines.push("");

  // Wins by home city
  lines.push("## Wins by Home City");
  lines.push("| Home | Appearances | Win Rate | Expected (Fair) | Delta | Avg Score |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const pair of START_PAIRS) {
    const h = stats.byHome[pair.homeCityId]!;
    if (h.appearances === 0) continue;
    const actualPct = (h.wins / h.appearances) * 100;
    const expectedPct = (h.expectedWins / h.appearances) * 100;
    const delta = actualPct - expectedPct;
    const deltaStr = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}pp`;
    lines.push(
      `| ${pair.homeCityId} | ${h.appearances} | ${actualPct.toFixed(1)}% | ${expectedPct.toFixed(1)}% | ${deltaStr} | ${(h.scoreSum / h.appearances).toFixed(1)} |`,
    );
  }
  lines.push("");

  // Route competition
  lines.push("## Route Competition");
  lines.push(`- Total track builds: ${stats.totalBuilds} (${(stats.totalBuilds / stats.games).toFixed(1)}/game)`);
  lines.push(
    `- Contested builds (rival on same corridor or adjacent segment): ${stats.contestedBuilds} (${fmtPct(stats.contestedBuilds, stats.totalBuilds)})`,
  );
  lines.push(
    `  - Rival already on parallel lane: ${stats.siblingLaneBuilds} (${fmtPct(stats.siblingLaneBuilds, stats.totalBuilds)})`,
  );
  lines.push(
    `  - Rival already on adjacent segment: ${stats.adjacentRivalBuilds} (${fmtPct(stats.adjacentRivalBuilds, stats.totalBuilds)})`,
  );
  lines.push(
    `- Games with at least one contested build: ${stats.gamesWithCompetition}/${stats.games} (${fmtPct(stats.gamesWithCompetition, stats.games)})`,
  );
  lines.push("");

  // Freight & repeat local share
  lines.push("## Freight & Repeat Local Share");
  lines.push(
    `- Total shipments: ${stats.totalShipments} (${(stats.totalShipments / stats.games).toFixed(1)}/game)`,
  );
  lines.push(
    `- Local shipments: ${stats.localShipments} (${fmtPct(stats.localShipments, stats.totalShipments)} of all shipments)`,
  );
  lines.push(
    `- Repeat local shipments (2nd+ shipment of same local contract by a seat): ${stats.repeatLocalShipments} (${fmtPct(stats.repeatLocalShipments, stats.totalShipments)} of all shipments, ${fmtPct(stats.repeatLocalShipments, stats.localShipments)} of local)`,
  );
  lines.push(
    `- Regional shipments: ${stats.regionalShipments} (${fmtPct(stats.regionalShipments, stats.totalShipments)} of all shipments)`,
  );
  lines.push("");

  // Debt distress
  lines.push("## Debt & Distress");
  lines.push(
    `- Seats ever issuing a bond: ${stats.seatsIssuedBond}/${stats.totalSeats} (${fmtPct(stats.seatsIssuedBond, stats.totalSeats)}), avg peak bonds: ${(stats.peakBondSum / stats.totalSeats).toFixed(2)}`,
  );
  lines.push(
    `- Seats hitting arrears: ${stats.seatsWithArrears}/${stats.totalSeats} (${fmtPct(stats.seatsWithArrears, stats.totalSeats)})`,
  );
  lines.push(
    `- Seats hitting 6 bonds: ${stats.seatsWithSixBonds}/${stats.totalSeats} (${fmtPct(stats.seatsWithSixBonds, stats.totalSeats)})`,
  );
  lines.push(
    `- Distressed seats (ever arrears or 6 bonds): ${stats.seatsDistressed}/${stats.totalSeats} (${fmtPct(stats.seatsDistressed, stats.totalSeats)}); finished distressed: ${stats.seatsFinishedDistressed}/${stats.totalSeats} (${fmtPct(stats.seatsFinishedDistressed, stats.totalSeats)})`,
  );
  lines.push(
    `- Games with any distressed seat: ${stats.gamesWithDistress}/${stats.games} (${fmtPct(stats.gamesWithDistress, stats.games)})`,
  );
  lines.push("");

  // Score spread
  const medSpread = percentile(stats.spreads, 0.5);
  const p90Spread = percentile(stats.spreads, 0.9);
  lines.push("## Score Spread");
  lines.push("| Seats | Avg Winner | Avg 2nd | Avg Last | Avg 1st–2nd | Avg 1st–Last |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: |");
  for (let n = 2; n <= 6; n++) {
    const sc = stats.bySeatCount[n]!;
    if (sc.games === 0) continue;
    lines.push(
      `| ${n} | ${(sc.winnerScoreSum / sc.games).toFixed(1)} | ${(sc.runnerUpScoreSum / sc.games).toFixed(1)} | ${(sc.lastScoreSum / sc.games).toFixed(1)} | ${(sc.spreadTopSecondSum / sc.games).toFixed(1)} | ${(sc.spreadTopBottomSum / sc.games).toFixed(1)} |`,
    );
  }
  lines.push(
    `- Overall 1st–Last spread: median ${medSpread.toFixed(0)}, p90 ${p90Spread.toFixed(0)} | All-seat score range: ${stats.minScore} to ${stats.maxScore}`,
  );
  lines.push("");

  // Town and track growth per round
  lines.push("## Town & Track Growth per Round");
  const seatTrackParts: string[] = [];
  let tracks46 = 0;
  let seats46 = 0;
  for (let n = 2; n <= 6; n++) {
    const sc = stats.bySeatCount[n]!;
    if (sc.games === 0) continue;
    const perSeat = sc.finalTrackSum / (sc.games * n);
    seatTrackParts.push(`${n}p: ${perSeat.toFixed(2)}`);
    if (n >= 4) {
      tracks46 += sc.finalTrackSum;
      seats46 += sc.games * n;
    }
  }
  const avg46 = seats46 > 0 ? tracks46 / seats46 : 0;
  lines.push(
    `- Final tracks / seat by table size: ${seatTrackParts.join(", ")} (4–6 seat avg: ${avg46.toFixed(2)})`,
  );
  lines.push("");
  lines.push("| Round | Avg Total Tracks | Tracks / Seat | Avg Owned Towns | Avg Town Levels | Town Levels / Seat |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: |");
  for (let r = 0; r < TOTAL_ROUNDS; r++) {
    const seats = stats.roundSeatCountSum[r]!;
    lines.push(
      `| ${r} | ${(stats.roundTrackSum[r]! / stats.games).toFixed(1)} | ${(stats.roundTrackSum[r]! / seats).toFixed(2)} | ${(stats.roundTownCountSum[r]! / stats.games).toFixed(1)} | ${(stats.roundTownLevelsSum[r]! / stats.games).toFixed(1)} | ${(stats.roundTownLevelsSum[r]! / seats).toFixed(2)} |`,
    );
  }

  return lines.join("\n");
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const t0 = performance.now();

  let finalStats: AggregateStats;
  if (opts.workers <= 1 || opts.games < 40) {
    finalStats = simulateRange(opts.seed, 0, opts.games);
  } else {
    const workerCount = Math.min(opts.workers, opts.games);
    const chunk = Math.ceil(opts.games / workerCount);
    const promises: Promise<AggregateStats>[] = [];
    for (let w = 0; w < workerCount; w++) {
      const startGame = w * chunk;
      const endGame = Math.min(opts.games, startGame + chunk);
      if (startGame >= endGame) break;
      promises.push(
        new Promise<AggregateStats>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { masterSeed: opts.seed, startGame, endGame },
          });
          worker.on("message", (msg: AggregateStats) => resolve(msg));
          worker.on("error", (err) => reject(err));
          worker.on("exit", (code) => {
            if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
          });
        }),
      );
    }
    const parts = await Promise.all(promises);
    finalStats = emptyAggregate();
    for (const part of parts) {
      mergeAggregate(finalStats, part);
    }
  }

  const elapsedMs = performance.now() - t0;
  console.log(formatReport(finalStats, opts, elapsedMs));
}

if (isMainThread) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
} else {
  const { masterSeed, startGame, endGame } = workerData as {
    masterSeed: number;
    startGame: number;
    endGame: number;
  };
  const result = simulateRange(masterSeed, startGame, endGame);
  parentPort!.postMessage(result);
}
