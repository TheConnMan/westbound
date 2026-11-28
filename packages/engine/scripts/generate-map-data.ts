import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../../..");
const RULES_PATH = resolve(ROOT, "docs/RULES.md");
const OUT_PATH = resolve(ROOT, "packages/engine/src/map-data.ts");

function toId(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "_");
}

function parseRules(markdown: string) {
  // 1. Parse Regions and Cities table
  const regionTableMatch = markdown.match(/\| Region \| Cities \|\n\| --- \| --- \|\n([\s\S]*?)\n\n/);
  if (!regionTableMatch) throw new Error("Could not find Region/Cities table in docs/RULES.md");

  const regions: Array<{ id: string; name: string; cityIds: string[] }> = [];
  const cityMeta = new Map<string, { id: string; name: string; regionId: string; value: number }>();

  for (const line of regionTableMatch[1]!.trim().split("\n")) {
    const m = line.match(/^\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/);
    if (!m) throw new Error(`Bad region row: ${line}`);
    const regionName = m[1]!;
    const regionId = toId(regionName);
    const cityNames = m[2]!.split(",").map((s) => s.trim());
    const cityIds: string[] = [];
    for (const cityName of cityNames) {
      const cityId = toId(cityName);
      cityIds.push(cityId);
      cityMeta.set(cityId, { id: cityId, name: cityName, regionId, value: 2 });
    }
    regions.push({ id: regionId, name: regionName, cityIds });
  }

  // 2. Parse City values line
  const value4 = ["Omaha", "Kansas City", "San Francisco", "Los Angeles"];
  const value3 = ["Fort Worth", "Denver", "Salt Lake City", "Ogden", "Sacramento", "Portland", "Seattle"];
  const value1 = ["Deadwood", "Leadville", "Virginia City", "San Diego"];
  for (const n of value4) cityMeta.get(toId(n))!.value = 4;
  for (const n of value3) cityMeta.get(toId(n))!.value = 3;
  for (const n of value1) cityMeta.get(toId(n))!.value = 1;

  // 3. Parse Chains code block (first ```text block under ## Map)
  const mapSection = markdown.split("## Map")[1]!.split("## Crews, track and towns")[0]!;
  const chainMatch = mapSection.match(/```text\n([\s\S]*?)\n```/);
  if (!chainMatch) throw new Error("Could not find map chains block in docs/RULES.md");

  const nodes = new Map<string, { id: string; name: string; kind: "city" | "pass" | "junction"; regionId: string | null; value: number | null }>();
  for (const city of cityMeta.values()) {
    nodes.set(city.id, {
      id: city.id,
      name: city.name,
      kind: "city",
      regionId: city.regionId,
      value: city.value,
    });
  }

  const seenCorridors = new Set<string>();
  const edges: Array<{
    id: string;
    corridorId: string;
    lane: 1 | 2;
    lanes: 1 | 2;
    endpoints: [string, string];
    tier: 1 | 2 | 3;
    baseCost: 2 | 4 | 7;
    bridge: boolean;
    winterClosed: boolean;
    doubleTrack: boolean;
    rightOfWay: "L" | "S" | null;
    flags: string[];
  }> = [];

  const tierCostMap: Record<number, 2 | 4 | 7> = { 1: 2, 2: 4, 3: 7 };

  for (const rawLine of chainMatch[1]!.trim().split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+([123][BHPLS]*)\s+/);
    if (parts.length < 3 || parts.length % 2 === 0) {
      throw new Error(`Unexpected chain parse for line: ${line}`);
    }
    for (let i = 0; i < parts.length; i += 2) {
      const nodeName = parts[i]!.trim();
      const nodeId = toId(nodeName);
      if (!nodes.has(nodeId)) {
        const kind = nodeName.endsWith("Junction") ? "junction" : "pass";
        nodes.set(nodeId, { id: nodeId, name: nodeName, kind, regionId: null, value: null });
      }
    }
    for (let i = 1; i < parts.length; i += 2) {
      const aName = parts[i - 1]!.trim();
      const spec = parts[i]!.trim();
      const bName = parts[i + 1]!.trim();
      const aId = toId(aName);
      const bId = toId(bName);
      const [u, v] = aId < bId ? [aId, bId] : [bId, aId];
      const corridorId = `${u}~${v}`;
      if (seenCorridors.has(corridorId)) {
        throw new Error(`Duplicate corridor: ${corridorId}`);
      }
      seenCorridors.add(corridorId);

      const tier = Number(spec[0]) as 1 | 2 | 3;
      const flagChars = spec.slice(1).split("");
      const flagSet = new Set(flagChars);
      for (const ch of flagChars) {
        if (!["B", "H", "P", "L", "S"].includes(ch)) {
          throw new Error(`Unknown flag ${ch} in ${spec}`);
        }
      }
      const bridge = flagSet.has("B");
      const winterClosed = flagSet.has("H");
      const doubleTrack = flagSet.has("P");
      const hasL = flagSet.has("L");
      const hasS = flagSet.has("S");
      if (hasL && hasS) throw new Error(`Edge ${corridorId} has both L and S`);
      if (tier === 3 && doubleTrack) throw new Error(`Tier 3 edge ${corridorId} cannot have P`);

      const flags: string[] = [];
      if (bridge) flags.push("B");
      if (winterClosed) flags.push("H");
      if (doubleTrack) flags.push("P");
      if (hasL) flags.push("L");
      if (hasS) flags.push("S");

      const lanes: 1 | 2 = doubleTrack ? 2 : 1;
      for (let lane = 1; lane <= lanes; lane++) {
        edges.push({
          id: `${corridorId}#${lane}`,
          corridorId,
          lane: lane as 1 | 2,
          lanes,
          endpoints: [u, v],
          tier,
          baseCost: tierCostMap[tier]!,
          bridge,
          winterClosed,
          doubleTrack,
          rightOfWay: hasL ? "L" : hasS ? "S" : null,
          flags,
        });
      }
    }
  }

  // 4. Start pairs (in exact RULES order)
  const startRaw: Array<[string, string]> = [
    ["Omaha", "North Platte"],
    ["Sacramento", "San Francisco"],
    ["Kansas City", "Abilene"],
    ["Los Angeles", "San Diego"],
    ["Fort Worth", "Dodge City"],
    ["Portland", "Seattle"],
  ];
  const starts = startRaw.map(([homeName, spurEndName]) => {
    const homeCityId = toId(homeName);
    const spurCityId = toId(spurEndName);
    const [u, v] = homeCityId < spurCityId ? [homeCityId, spurCityId] : [spurCityId, homeCityId];
    const spurEdgeId = `${u}~${v}#1`;
    if (!edges.some((e) => e.id === spurEdgeId)) {
      throw new Error(`Missing start spur edge: ${spurEdgeId}`);
    }
    return { homeCityId, spurCityId, spurEdgeId };
  });

  // 5. Parse local contracts table
  const contractsSection = markdown.split("## Contracts and seasons")[1]!.split("## Debt and standings")[0]!;
  const localTableMatch = contractsSection.match(/\| Local contracts \| Cargo and base payout \|\n\| --- \| --- \|\n([\s\S]*?)\n\n/);
  if (!localTableMatch) throw new Error("Could not find local contracts table");

  const contractTemplates: Array<{
    index: number;
    kind: "local" | "regional";
    origin: string;
    destination: string;
    cargo: string;
    basePayout: number;
  }> = [];

  for (const line of localTableMatch[1]!.trim().split("\n")) {
    const m = line.match(/^\|\s*(.+?)\s+to\s+(.+?)\s*\|\s*(\w+)\s+\$(\d+)\s*\|$/);
    if (!m) throw new Error(`Bad local contract row: ${line}`);
    contractTemplates.push({
      index: contractTemplates.length,
      kind: "local",
      origin: toId(m[1]!),
      destination: toId(m[2]!),
      cargo: m[3]!.toLowerCase(),
      basePayout: Number(m[4]!),
    });
  }

  // 6. Parse regional contracts block
  const regionalMatch = contractsSection.match(/```text\n([\s\S]*?)\n```/);
  if (!regionalMatch) throw new Error("Could not find regional contracts block");

  for (const line of regionalMatch[1]!.trim().split("\n")) {
    const m = line.trim().match(/^(.+?)\s*->\s*(.+?),\s*(\w+)\s+(\d+)$/);
    if (!m) throw new Error(`Bad regional contract line: ${line}`);
    contractTemplates.push({
      index: contractTemplates.length,
      kind: "regional",
      origin: toId(m[1]!),
      destination: toId(m[2]!),
      cargo: m[3]!.toLowerCase(),
      basePayout: Number(m[4]!),
    });
  }

  // Sort nodes, cities, edges lexicographically
  const sortedNodes = [...nodes.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const sortedCities = sortedNodes.filter((n) => n.kind === "city");
  const sortedEdges = [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return { regions, sortedNodes, sortedCities, sortedEdges, starts, contractTemplates };
}

const markdown = readFileSync(RULES_PATH, "utf8");
const data = parseRules(markdown);

const out = `// Generated from docs/RULES.md by packages/engine/scripts/generate-map-data.ts.
// Pure static domain data; zero runtime dependencies.

export const CHAPTER_YEARS = [1867, 1869, 1873, 1893] as const;
export type ChapterYear = (typeof CHAPTER_YEARS)[number];

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export const TOTAL_ROUNDS = 16;

export const CARGO_TYPES = ["grain", "cattle", "mail", "timber", "supplies"] as const;
export type CargoType = (typeof CARGO_TYPES)[number];

export const EDGE_FLAGS = ["B", "H", "P", "L", "S"] as const;
export type EdgeFlag = (typeof EDGE_FLAGS)[number];

export const RIGHT_OF_WAY_TAGS = ["L", "S"] as const;
export type RightOfWayTag = (typeof RIGHT_OF_WAY_TAGS)[number];

export const HISTORY_CARD_IDS = [
  "railroad_workers",
  "chinese_workers_strike",
  "fort_laramie",
  "promontory",
  "panic_1873",
  "commerce_act",
  "panic_1893",
] as const;
export type HistoryCardId = (typeof HISTORY_CARD_IDS)[number];

export const REGION_IDS = ${JSON.stringify(data.regions.map((r) => r.id), null, 2)} as const;
export type RegionId = (typeof REGION_IDS)[number];

export const CITY_IDS = ${JSON.stringify(data.sortedCities.map((c) => c.id), null, 2)} as const;
export type CityId = (typeof CITY_IDS)[number];

export const NODE_IDS = ${JSON.stringify(data.sortedNodes.map((n) => n.id), null, 2)} as const;
export type NodeId = (typeof NODE_IDS)[number];

export const EDGE_IDS = ${JSON.stringify(data.sortedEdges.map((e) => e.id), null, 2)} as const;
export type EdgeId = (typeof EDGE_IDS)[number];

export interface RegionDef {
  readonly id: RegionId;
  readonly name: string;
  readonly cityIds: readonly CityId[];
}

export interface NodeDef {
  readonly id: NodeId;
  readonly name: string;
  readonly kind: "city" | "pass" | "junction";
  readonly regionId: RegionId | null;
  readonly value: number | null;
}

export interface CityDef extends NodeDef {
  readonly id: CityId;
  readonly kind: "city";
  readonly regionId: RegionId;
  readonly value: number;
}

export interface EdgeDef {
  readonly id: EdgeId;
  readonly corridorId: string;
  readonly lane: 1 | 2;
  readonly lanes: 1 | 2;
  readonly endpoints: readonly [NodeId, NodeId];
  readonly tier: 1 | 2 | 3;
  readonly baseCost: 2 | 4 | 7;
  readonly bridge: boolean;
  readonly winterClosed: boolean;
  readonly doubleTrack: boolean;
  readonly rightOfWay: RightOfWayTag | null;
  readonly flags: readonly EdgeFlag[];
}

export interface StartPairDef {
  readonly homeCityId: CityId;
  readonly spurCityId: CityId;
  readonly spurEdgeId: EdgeId;
}

export interface ContractTemplateDef {
  readonly index: number;
  readonly kind: "local" | "regional";
  readonly origin: CityId;
  readonly destination: CityId;
  readonly cargo: CargoType;
  readonly basePayout: number;
}

export interface RoundCalendarEntry {
  readonly roundIndex: number;
  readonly year: ChapterYear;
  readonly season: Season;
  readonly historyCardIds: readonly HistoryCardId[];
}

export const REGIONS: readonly RegionDef[] = ${JSON.stringify(data.regions, null, 2)};

export const NODES: readonly NodeDef[] = ${JSON.stringify(data.sortedNodes, null, 2)};

export const CITIES: readonly CityDef[] = NODES.filter((n): n is CityDef => n.kind === "city");

export const EDGES: readonly EdgeDef[] = ${JSON.stringify(data.sortedEdges, null, 2)};

export const START_PAIRS: readonly StartPairDef[] = ${JSON.stringify(data.starts, null, 2)};

export const CONTRACT_TEMPLATES: readonly ContractTemplateDef[] = ${JSON.stringify(data.contractTemplates, null, 2)};

export const LOCAL_CONTRACT_COUNT = 6;
export const REGIONAL_CONTRACT_DRAW_COUNT = 3;

export const ROUND_CALENDAR: readonly RoundCalendarEntry[] = [
  { roundIndex: 0, year: 1867, season: "spring", historyCardIds: ["railroad_workers"] },
  { roundIndex: 1, year: 1867, season: "summer", historyCardIds: ["chinese_workers_strike"] },
  { roundIndex: 2, year: 1867, season: "fall", historyCardIds: [] },
  { roundIndex: 3, year: 1867, season: "winter", historyCardIds: [] },
  { roundIndex: 4, year: 1869, season: "spring", historyCardIds: ["fort_laramie", "promontory"] },
  { roundIndex: 5, year: 1869, season: "summer", historyCardIds: [] },
  { roundIndex: 6, year: 1869, season: "fall", historyCardIds: [] },
  { roundIndex: 7, year: 1869, season: "winter", historyCardIds: [] },
  { roundIndex: 8, year: 1873, season: "spring", historyCardIds: [] },
  { roundIndex: 9, year: 1873, season: "summer", historyCardIds: [] },
  { roundIndex: 10, year: 1873, season: "fall", historyCardIds: ["panic_1873"] },
  { roundIndex: 11, year: 1873, season: "winter", historyCardIds: [] },
  { roundIndex: 12, year: 1893, season: "spring", historyCardIds: ["commerce_act", "panic_1893"] },
  { roundIndex: 13, year: 1893, season: "summer", historyCardIds: [] },
  { roundIndex: 14, year: 1893, season: "fall", historyCardIds: [] },
  { roundIndex: 15, year: 1893, season: "winter", historyCardIds: [] },
];

export const WINTER_CLOSED_EDGE_IDS: readonly EdgeId[] = EDGES
  .filter((edge) => edge.winterClosed)
  .map((edge) => edge.id);

export const REGION_BY_ID: Readonly<Record<RegionId, RegionDef>> = Object.fromEntries(
  REGIONS.map((region) => [region.id, region]),
) as Readonly<Record<RegionId, RegionDef>>;

export const NODE_BY_ID: Readonly<Record<NodeId, NodeDef>> = Object.fromEntries(
  NODES.map((node) => [node.id, node]),
) as Readonly<Record<NodeId, NodeDef>>;

export const CITY_BY_ID: Readonly<Record<CityId, CityDef>> = Object.fromEntries(
  CITIES.map((city) => [city.id, city]),
) as Readonly<Record<CityId, CityDef>>;

export const EDGE_BY_ID: Readonly<Record<EdgeId, EdgeDef>> = Object.fromEntries(
  EDGES.map((edge) => [edge.id, edge]),
) as Readonly<Record<EdgeId, EdgeDef>>;

export const EDGES_BY_NODE: Readonly<Record<NodeId, readonly EdgeDef[]>> = Object.fromEntries(
  NODES.map((node) => [
    node.id,
    EDGES.filter((edge) => edge.endpoints[0] === node.id || edge.endpoints[1] === node.id),
  ]),
) as unknown as Readonly<Record<NodeId, readonly EdgeDef[]>>;

export const CONTRACT_BY_INDEX: readonly ContractTemplateDef[] = CONTRACT_TEMPLATES;
`;

writeFileSync(OUT_PATH, out, "utf8");
console.log(
  `Generated map-data.ts: ${data.sortedNodes.length} nodes (${data.sortedCities.length} cities), ${data.sortedEdges.length} edges, ${data.starts.length} starts, ${data.contractTemplates.length} contracts`,
);
