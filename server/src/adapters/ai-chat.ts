import {
  BOND_AMOUNT,
  botIntent,
  CONTRACT_TEMPLATES,
  EDGE_BY_ID,
  EDGES,
  formatMoney,
  NODE_BY_ID,
  RULES_VERSION,
  score,
  TOTAL_ROUNDS,
  type BotIntent,
  type CityId,
  type EdgeId,
  type GameEvent,
  type GameState,
  type Improvement,
  type NodeId,
  type ScoreResult,
} from "../../../packages/engine/src/index.ts";
import {
  CHAT_TEXT_LIMIT,
  type ChatBudget,
  type ChatCompletionClient,
  type ChatContext,
  type ChatPrompt,
  type ChatReply,
  type ChatResponder,
  type PublicTurnSummary,
} from "../domain/chat";
import { directory, type Env } from "./contracts";

export const AI_CHAT_MAX_TOKENS = 120;

export interface RailroadIdentity {
  readonly companyName: string;
  readonly companyAliases: readonly string[];
  readonly homeAlias: string;
}

export const RAILROAD_BY_HOME: Readonly<Record<string, RailroadIdentity>> = {
  omaha: {
    companyName: "Platte Valley Railroad",
    companyAliases: ["platte valley railroad", "platte valley", "platte"],
    homeAlias: "omaha",
  },
  sacramento: {
    companyName: "Sierra & Bay Railroad",
    companyAliases: ["sierra & bay railroad", "sierra and bay railroad", "sierra & bay", "sierra and bay", "sierra"],
    homeAlias: "sacramento",
  },
  kansas_city: {
    companyName: "Prairie Star Railroad",
    companyAliases: ["prairie star railroad", "prairie star"],
    homeAlias: "kansas city",
  },
  los_angeles: {
    companyName: "Coastline & Basin Railroad",
    companyAliases: ["coastline & basin railroad", "coastline and basin railroad", "coastline & basin", "coastline"],
    homeAlias: "los angeles",
  },
  fort_worth: {
    companyName: "Lone Mesa Railroad",
    companyAliases: ["lone mesa railroad", "lone mesa"],
    homeAlias: "fort worth",
  },
  portland: {
    companyName: "Cascade Timber Railroad",
    companyAliases: ["cascade timber railroad", "cascade timber", "cascade"],
    homeAlias: "portland",
  },
};

export const AI_CHAT_SYSTEM_PROMPT = [
  "You are a rival railroad baron seated at a table playing Westbound, set in the American West from 1865 to 1895.",
  "Reply in one or two short sentences of plain text. Use a period 19th-century voice that stays plain, crisp, and readable.",
  "Never use markdown, bullet points, emojis, quotation marks around the whole reply, or a speaker prefix.",
  "Keep replies well under 500 characters.",
  "Use only the public board state, recent events, recent chat, and your own real intent given in the prompt.",
  "All dollar figures must match the $10,000-multiple amounts shown (for example $50,000 or $120,000).",
  "If you mention your plans, state only plans present in your real intent, and speak of them as leanings, never as certain moves. Never bluff, fabricate plans, or promise actions not in your intent; you may decline to share your plans instead.",
  "Never propose, accept, or invent deals, alliances, truces, trades, or toll exemptions: deals do not exist in this game.",
  "Do not mention game code, AI, prompts, or rules jargon; speak as a railroad director at the table.",
].join(" ");

const IMPROVEMENT_LABELS: Readonly<Record<Improvement, string>> = {
  office: "Office",
  depot: "Depot",
  grain_elevator: "Grain Elevator",
  freight_yard: "Freight Yard",
};

const SEASON_EFFECTS: Readonly<Record<GameState["season"], string>> = {
  spring: "Spring floods add $20,000 to bridge builds; local contracts are posted.",
  summer: "Summer drought lowers cattle contract payouts by $20,000.",
  fall: "Fall harvest raises grain contract payouts by $20,000.",
  winter: "Winter closes high-pass segments to movement, building, and shipping.",
};

export function railroadIdentityFor(state: GameState, seat: number): RailroadIdentity {
  const homeCityId = state.seats[seat]?.homeCityId;
  const known = homeCityId ? RAILROAD_BY_HOME[homeCityId] : undefined;
  if (known) return known;
  return {
    companyName: `Seat ${seat + 1} Railroad`,
    companyAliases: [`seat ${seat + 1} railroad`],
    homeAlias: homeCityId ? nodeName(homeCityId).toLowerCase() : "",
  };
}

export function seatLabel(state: GameState, seat: number): string {
  return `Seat ${seat + 1} (${railroadIdentityFor(state, seat).companyName})`;
}

function nodeName(nodeId: NodeId): string {
  return NODE_BY_ID[nodeId]?.name ?? nodeId.replace(/_/g, " ");
}

function edgeLabel(edgeId: EdgeId): string {
  const edge = EDGE_BY_ID[edgeId];
  if (!edge) return edgeId;
  return `${nodeName(edge.endpoints[0])} to ${nodeName(edge.endpoints[1])}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(phrase)}($|[^a-z0-9])`, "i").test(haystack);
}

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function isQuestion(text: string): boolean {
  if (text.includes("?")) return true;
  return /^(who|what|where|when|why|how|anybody|anyone|is|are|do|does|did|will|would|can|could)\b/i.test(text.trim());
}

function intentMentions(state: GameState, seat: number, level: string): string[] {
  const intent = botIntent(state, seat, level);
  const terms = new Set<string>();
  for (const c of intent.targetContracts) {
    terms.add(nodeName(c.origin).toLowerCase());
    terms.add(nodeName(c.destination).toLowerCase());
  }
  for (const corr of intent.targetCorridors) {
    terms.add(nodeName(corr.endpoints[0]).toLowerCase());
    terms.add(nodeName(corr.endpoints[1]).toLowerCase());
  }
  for (const town of intent.targetTowns) {
    terms.add(nodeName(town.townId).toLowerCase());
  }
  return [...terms];
}

function pickBestAiSeat(context: ChatContext, state: GameState, aiSeats: readonly number[], hash: number): number {
  const text = context.trigger.text.toLowerCase();
  const lastAiSpeaker = [...context.recentMessages]
    .reverse()
    .find((m) => m.id !== context.trigger.id && m.kind === "ai")?.seat ?? null;

  let bestSeat = aiSeats[hash % aiSeats.length]!;
  let bestScore = -Infinity;

  for (let i = 0; i < aiSeats.length; i++) {
    const seat = aiSeats[(hash + i) % aiSeats.length]!;
    let relevance = 0;
    const identity = railroadIdentityFor(state, seat);
    if (identity.homeAlias && hasPhrase(text, identity.homeAlias)) relevance += 3;

    const seatMeta = context.seats.find((s) => s.seat === seat);
    for (const term of intentMentions(state, seat, seatMeta?.aiLevel ?? "standard")) {
      if (hasPhrase(text, term)) {
        relevance += 2;
        break;
      }
    }

    const seatState = state.seats[seat];
    if (seatState) {
      for (const crewNode of seatState.crews) {
        if (hasPhrase(text, nodeName(crewNode).toLowerCase())) {
          relevance += 1;
          break;
        }
      }
    }

    if (seat === lastAiSpeaker && aiSeats.length > 1) relevance -= 1;

    if (relevance > bestScore) {
      bestScore = relevance;
      bestSeat = seat;
    }
  }
  return bestSeat;
}

/**
 * Pure, deterministic decision for whether an AI seat should answer a human chat message,
 * and if so, which single AI seat replies.
 */
export function selectResponderSeat(context: ChatContext, state: GameState): number | null {
  if (context.trigger.kind !== "human") return null;
  if (context.status === "waiting") return null;

  const aiSeats = context.seats
    .filter((s) => s.kind === "ai" && s.seat !== context.trigger.seat)
    .map((s) => s.seat);
  if (aiSeats.length === 0) return null;

  const aiSeatSet = new Set(aiSeats);
  const text = context.trigger.text;

  // 1. Explicit seat number mention ("Seat 2", "#2")
  const mentionedSeats: number[] = [];
  for (const match of text.matchAll(/(?:\bseat\s*|#)([1-6])\b/gi)) {
    const idx = Number(match[1]) - 1;
    if (idx >= 0 && idx < context.seats.length && idx !== context.trigger.seat && !mentionedSeats.includes(idx)) {
      mentionedSeats.push(idx);
    }
  }
  if (mentionedSeats.length > 0) {
    const addressedAi = mentionedSeats.find((s) => aiSeatSet.has(s));
    return addressedAi ?? null;
  }

  // 2. Explicit railroad company name mention
  const mentionedCompanies: number[] = [];
  for (const seat of context.seats) {
    if (seat.seat === context.trigger.seat) continue;
    const identity = railroadIdentityFor(state, seat.seat);
    if (identity.companyAliases.some((alias) => hasPhrase(text, alias))) {
      mentionedCompanies.push(seat.seat);
    }
  }
  if (mentionedCompanies.length > 0) {
    const addressedAi = mentionedCompanies.find((s) => aiSeatSet.has(s));
    return addressedAi ?? null;
  }

  // 3. Direct address by home city at start of message ("Omaha, ...", "Hey Omaha ...")
  for (const seat of context.seats) {
    if (seat.seat === context.trigger.seat) continue;
    const identity = railroadIdentityFor(state, seat.seat);
    if (!identity.homeAlias) continue;
    const directHome = new RegExp(`^(?:hey\\s+|yo\\s+|@)?${escapeRegExp(identity.homeAlias)}(?:\\s*[,:!]|$)`, "i");
    if (directHome.test(text.trim())) {
      return aiSeatSet.has(seat.seat) ? seat.seat : null;
    }
  }

  const hash = fnv1a(`${context.gameId}:${context.trigger.id}`);

  // 4. Generic AI/baron address or question
  if (/\b(ai|bot|bots|baron|barons)\b/i.test(text) || isQuestion(text)) {
    return pickBestAiSeat(context, state, aiSeats, hash);
  }

  // 5. Occasional unaddressed reply (~25%, never twice in a row on unaddressed statements)
  const previous = [...context.recentMessages]
    .filter((m) => m.id < context.trigger.id)
    .at(-1);
  if (previous?.kind === "ai") return null;
  if (hash % 4 === 0) {
    return pickBestAiSeat(context, state, aiSeats, hash);
  }
  return null;
}

function summarizeEvent(state: GameState, event: GameEvent): string | null {
  switch (event.type) {
    case "trackBuilt":
      return `${seatLabel(state, event.owner)} built ${edgeLabel(event.edgeId)}`;
    case "townDeveloped":
      return `${seatLabel(state, event.owner)} developed ${nodeName(event.townId)} (${IMPROVEMENT_LABELS[event.improvement]})`;
    case "shipmentDelivered": {
      const idx = Number(event.contractId.split("~")[1]);
      const tpl = CONTRACT_TEMPLATES[idx];
      const route = tpl ? `${nodeName(tpl.origin)} to ${nodeName(tpl.destination)} (${tpl.cargo})` : event.contractId;
      const tollTotal = event.tolls.reduce((sum, t) => sum + t.amount, 0);
      const tollNote = tollTotal > 0 ? `, tolls ${formatMoney(tollTotal)}` : "";
      return `${seatLabel(state, event.shipper)} shipped ${route} for ${formatMoney(event.payout)}${tollNote}`;
    }
    case "ledgerChanged":
      if (event.reason === "issueBond") return `${seatLabel(state, event.owner)} issued a ${formatMoney(BOND_AMOUNT)} bond`;
      if (event.reason === "repayBond") return `${seatLabel(state, event.owner)} repaid a ${formatMoney(BOND_AMOUNT)} bond`;
      return null;
    default:
      return null;
  }
}

function summarizeRecentTurns(state: GameState, turns: readonly PublicTurnSummary[]): string[] {
  const lines: string[] = [];
  for (const turn of turns.slice(-6)) {
    const highlights: string[] = [];
    for (const raw of turn.events) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const summary = summarizeEvent(state, raw as unknown as GameEvent);
      if (summary) highlights.push(summary);
    }
    if (highlights.length === 0) {
      highlights.push(`${seatLabel(state, turn.seat)} passed or repositioned crews`);
    }
    lines.push(`Turn ${turn.turn} (Round ${turn.round}): ${highlights.join("; ")}.`);
  }
  return lines;
}

function formatIntentLines(intent: BotIntent): string[] {
  const lines: string[] = [];
  if (intent.targetContracts.length > 0) {
    for (const c of intent.targetContracts) {
      const stateText =
        c.status === "ready_to_ship"
          ? "could ship it now"
          : `building toward (${c.unbuiltEdges.length} unbuilt segment${c.unbuiltEdges.length === 1 ? "" : "s"} left)`;
      lines.push(
        `- Contract: ${nodeName(c.origin)} to ${nodeName(c.destination)} (${c.cargo}, base ${formatMoney(c.basePayout)}) — ${stateText}.`,
      );
    }
  } else {
    lines.push("- Contract: no specific contract target right now.");
  }

  if (intent.targetCorridors.length > 0) {
    const corridors = intent.targetCorridors.map(
      (c) => `${nodeName(c.endpoints[0])} to ${nodeName(c.endpoints[1])} (${formatMoney(c.cost)})`,
    );
    lines.push(`- Some corridors it is weighing (not a full list): ${corridors.join("; ")}.`);
  }

  if (intent.targetTowns.length > 0) {
    const towns = intent.targetTowns.map(
      (t) => `${nodeName(t.townId)} -> ${IMPROVEMENT_LABELS[t.nextImprovement]} (${formatMoney(t.cost)})`,
    );
    lines.push(`- Some towns it is weighing: ${towns.join("; ")}.`);
  }

  // The bond stance is a leaning, not a commitment: bots often change course once a turn's draft is searched.
  if (intent.bondStance === "likely_issue") lines.push(`- Bonds: may borrow ${formatMoney(BOND_AMOUNT)} if it needs cash; undecided.`);
  if (intent.bondStance === "likely_repay") lines.push(`- Bonds: may repay a ${formatMoney(BOND_AMOUNT)} bond when cash allows; undecided.`);
  return lines;
}

/**
 * Build a strictly public-state + bot-intent prompt for the responding AI seat.
 * Never includes user IDs, usernames, display names, sessions, seeds, or secrets.
 */
export function buildAiChatPrompt(
  context: ChatContext,
  state: GameState,
  responderSeat: number,
  level: string,
): ChatPrompt {
  const standingResult: ScoreResult =
    context.scores && typeof context.scores === "object" && !Array.isArray(context.scores) && "standings" in context.scores
      ? (context.scores as unknown as ScoreResult)
      : score(state);

  const standingsBySeat = new Map(standingResult.standings.map((s) => [s.seat, s]));
  const trackBySeat = new Map<number, string[]>();
  const townsBySeat = new Map<number, string[]>();
  for (let i = 0; i < state.seatCount; i++) {
    trackBySeat.set(i, []);
    townsBySeat.set(i, []);
  }
  for (const edge of EDGES) {
    const owner = state.trackOwners[edge.id];
    if (owner !== null) {
      trackBySeat.get(owner)?.push(`${nodeName(edge.endpoints[0])}-${nodeName(edge.endpoints[1])}`);
    }
  }
  for (const [cityId, town] of Object.entries(state.towns) as [CityId, GameState["towns"][CityId]][]) {
    if (town !== null) {
      townsBySeat.get(town.owner)?.push(`${nodeName(cityId)} (${IMPROVEMENT_LABELS[town.improvement]})`);
    }
  }

  const seasonLabel = state.season.charAt(0).toUpperCase() + state.season.slice(1);
  const seatLines = standingResult.standings.map((st) => {
    const s = state.seats[st.seat]!;
    const crews = s.crews.map((n) => nodeName(n)).join(" & ");
    const towns = townsBySeat.get(st.seat) ?? [];
    const tracks = trackBySeat.get(st.seat) ?? [];
    const arrearsNote = s.arrears > 0 ? `, arrears ${formatMoney(s.arrears)}` : "";
    const youTag = st.seat === responderSeat ? " [YOU]" : "";
    return (
      `- #${st.rank} ${seatLabel(state, st.seat)}${youTag}: net worth ${formatMoney(st.total)}, ` +
      `cash ${formatMoney(s.cash)}, bonds ${s.bonds} (${formatMoney(s.bonds * BOND_AMOUNT)})${arrearsNote}, ` +
      `crews at ${crews}, ${tracks.length} track segment${tracks.length === 1 ? "" : "s"}, ` +
      `towns: ${towns.length ? towns.join(", ") : "none"}.`
    );
  });

  const trackLines = Array.from({ length: state.seatCount }, (_, i) => {
    const owned = trackBySeat.get(i) ?? [];
    return `- ${seatLabel(state, i)}: ${owned.length ? owned.join(", ") : "none"}.`;
  });

  const openContracts = state.contracts
    .filter((c) => !c.fulfilled)
    .map((c) => {
      const tpl = CONTRACT_TEMPLATES[c.templateIndex]!;
      return `- ${nodeName(tpl.origin)} to ${nodeName(tpl.destination)} (${tpl.cargo}, base ${formatMoney(tpl.basePayout)})`;
    });

  const recentEvents = summarizeRecentTurns(state, context.recentTurns);
  const intent = botIntent(state, responderSeat, level);
  const intentLines = state.finished
    ? [`- The game is over. You finished rank #${standingsBySeat.get(responderSeat)?.rank ?? "?"}.`]
    : formatIntentLines(intent);

  const chatLines = context.recentMessages.slice(-8).map((m) => {
    const marker = m.seat === responderSeat && m.kind === "ai" ? " [YOU]" : "";
    return `- ${seatLabel(state, m.seat)}${marker}: ${m.text}`;
  });

  const sections = [
    `Identity: You are ${seatLabel(state, responderSeat)}, headquartered in ${nodeName(state.seats[responderSeat]!.homeCityId)}.`,
    `Calendar: ${seasonLabel} ${state.year} (Round ${state.round + 1} of ${TOTAL_ROUNDS}), status: ${context.status}. ${SEASON_EFFECTS[state.season]}`,
    `Public Standings:\n${seatLines.join("\n")}`,
    `Owned Track:\n${trackLines.join("\n")}`,
    `Open Contracts (regional market refills after each turn; local contracts post in spring):\n${openContracts.length ? openContracts.join("\n") : "- None remaining."}`,
    `Recent Public Events:\n${recentEvents.length ? recentEvents.map((l) => `- ${l}`).join("\n") : "- Opening of the campaign."}`,
    `Your Real Intent (do not promise anything outside this):\n${intentLines.join("\n")}`,
    `Recent Table Chat:\n${chatLines.join("\n")}`,
    `Reply directly to the latest message from ${seatLabel(state, context.trigger.seat)}: ${context.trigger.text}`,
  ];

  return {
    system: AI_CHAT_SYSTEM_PROMPT,
    user: sections.join("\n\n"),
    maxTokens: AI_CHAT_MAX_TOKENS,
  };
}

/**
 * Normalize an LLM reply to clean plain text within the 500 Unicode code point limit.
 */
export function sanitizeChatText(raw: string, seatNumber?: number, companyName?: string): string {
  let text = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  text = text.replace(/\r?\n+/g, " ");
  // Strip common markdown emphasis, headings, code ticks, and list prefixes.
  text = text
    .replace(/^\s*#{1,6}\s+/g, "")
    .replace(/^\s*[-*•]\s+/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  // Strip wrapping quotes if the whole reply is quoted.
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("“") && text.endsWith("”"))
  ) {
    text = text.slice(1, -1).trim();
  }

  // Strip accidental speaker prefix ("Seat 2: ...", "Platte Valley Railroad: ...").
  const prefixes: string[] = [];
  if (seatNumber !== undefined) prefixes.push(`seat\\s*${seatNumber + 1}`);
  if (companyName) prefixes.push(escapeRegExp(companyName));
  if (prefixes.length > 0) {
    const prefixRe = new RegExp(`^(?:${prefixes.join("|")})(?:\\s*\\([^)]*\\))?\\s*[:\\-—]\\s*`, "i");
    text = text.replace(prefixRe, "").trim();
  }

  const codePoints = [...text];
  if (codePoints.length <= CHAT_TEXT_LIMIT) return text;

  const slice = codePoints.slice(0, CHAT_TEXT_LIMIT).join("");
  const lastSentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  if (lastSentence >= 80) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const truncated = codePoints.slice(0, CHAT_TEXT_LIMIT - 3).join("");
  const lastSpace = truncated.lastIndexOf(" ");
  const clean = lastSpace >= 40 ? truncated.slice(0, lastSpace) : truncated;
  return `${clean.trimEnd()}...`;
}

export function directoryChatBudget(env: Env): ChatBudget {
  return {
    consume(gameId: string, now: number): Promise<boolean> {
      return directory(env).consumeAiChatQuota(gameId, now);
    },
  };
}

export class AiChatResponder implements ChatResponder {
  constructor(
    private readonly client: ChatCompletionClient,
    private readonly budget: ChatBudget,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  async reply(context: ChatContext): Promise<ChatReply | null> {
    if (context.rulesVersion !== RULES_VERSION) return null;
    if (!context.state || typeof context.state !== "object" || Array.isArray(context.state)) return null;
    const state = context.state as unknown as GameState;
    if (!Array.isArray(state.seats)) return null;

    const responderSeat = selectResponderSeat(context, state);
    if (responderSeat === null) return null;

    const allowed = await this.budget.consume(context.gameId, this.clock());
    if (!allowed) return null;

    const seatMeta = context.seats.find((s) => s.seat === responderSeat);
    const prompt = buildAiChatPrompt(context, state, responderSeat, seatMeta?.aiLevel ?? "standard");
    const raw = await this.client.complete(prompt);
    if (!raw) {
      console.warn("Westbound AI chat reply empty after spending quota");
      return null;
    }

    const identity = railroadIdentityFor(state, responderSeat);
    const text = sanitizeChatText(raw, responderSeat, identity.companyName);
    if (!text) return null;

    return { seat: responderSeat, text };
  }
}
