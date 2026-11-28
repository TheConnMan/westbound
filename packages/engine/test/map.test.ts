import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CITIES,
  CITY_BY_ID,
  CITY_IDS,
  CONTRACT_TEMPLATES,
  EDGES,
  EDGES_BY_NODE,
  EDGE_BY_ID,
  EDGE_IDS,
  NODES,
  NODE_BY_ID,
  REGIONS,
  REGION_BY_ID,
  ROUND_CALENDAR,
  START_PAIRS,
  WINTER_CLOSED_EDGE_IDS,
  type CityId,
  type NodeId,
} from "../src/index.ts";

describe("Package 2: map data", () => {
  it("contains the exact 28 cities across 6 regions with correct values", () => {
    assert.equal(CITIES.length, 28);
    assert.equal(CITY_IDS.length, 28);
    assert.equal(REGIONS.length, 6);

    const expectedRegions: Record<string, string[]> = {
      plains: ["omaha", "kansas_city", "fort_worth", "abilene", "dodge_city", "north_platte"],
      northern_rockies: ["bismarck", "deadwood", "cheyenne", "helena"],
      southern_rockies: ["denver", "pueblo", "leadville", "santa_fe", "albuquerque"],
      basin_and_desert: ["el_paso", "tucson", "salt_lake_city", "ogden", "virginia_city", "boise"],
      pacific_southwest: ["sacramento", "san_francisco", "los_angeles", "san_diego"],
      pacific_northwest: ["spokane", "portland", "seattle"],
    };

    for (const [regionId, cities] of Object.entries(expectedRegions)) {
      const region = REGION_BY_ID[regionId as keyof typeof REGION_BY_ID];
      assert.ok(region, `Missing region ${regionId}`);
      assert.deepEqual([...region.cityIds], cities);
      for (const cityId of cities) {
        assert.equal(CITY_BY_ID[cityId as CityId].regionId, regionId);
      }
    }

    const expectedValues: Record<number, string[]> = {
      6: ["los_angeles"],
      5: ["omaha", "kansas_city", "san_francisco", "denver", "salt_lake_city"],
      3: [
        "north_platte",
        "abilene",
        "dodge_city",
        "bismarck",
        "santa_fe",
        "virginia_city",
        "deadwood",
        "leadville",
      ],
    };
    const seenSpecial = new Set<string>();
    for (const [valStr, ids] of Object.entries(expectedValues)) {
      const val = Number(valStr);
      for (const id of ids) {
        seenSpecial.add(id);
        assert.equal(CITY_BY_ID[id as CityId].value, val);
      }
    }
    for (const city of CITIES) {
      if (!seenSpecial.has(city.id)) {
        assert.equal(city.value, 4, `Expected ${city.id} to have value 4`);
      }
    }
  });

  it("encodes every chain segment, tier, flag, lane count, and canonical edge ID", () => {
    // 28 cities + 11 passes + 5 junctions = 44 nodes
    assert.equal(NODES.length, 44);
    assert.equal(NODES.filter((n) => n.kind === "city").length, 28);
    assert.equal(NODES.filter((n) => n.kind === "pass").length, 11);
    assert.equal(NODES.filter((n) => n.kind === "junction").length, 5);

    // Every edge ID uses lexicographically ordered endpoints + ~ + #lane
    for (const edge of EDGES) {
      const [a, b] = edge.endpoints;
      assert.ok(a < b, `Endpoints not sorted for ${edge.id}`);
      assert.equal(edge.corridorId, `${a}~${b}`);
      assert.equal(edge.id, `${a}~${b}#${edge.lane}`);
      assert.ok(NODE_BY_ID[a], `Missing node ${a}`);
      assert.ok(NODE_BY_ID[b], `Missing node ${b}`);
      if (edge.tier === 3) {
        assert.equal(edge.lanes, 1);
        assert.equal(edge.doubleTrack, false);
        assert.equal(edge.baseCost, 4);
      } else if (edge.tier === 2) {
        assert.equal(edge.baseCost, 2);
      } else {
        assert.equal(edge.baseCost, 1);
      }
    }

    // Verify all 52 corridors from the 14 chains in docs/RULES.md
    const expectedCorridors: Array<[string, string, 1 | 2 | 3, string]> = [
      // Chain 1
      ["omaha", "north_platte", 1, "BP"],
      ["north_platte", "cheyenne", 1, "P"],
      ["cheyenne", "sherman_summit", 3, "H"],
      ["sherman_summit", "wyoming_junction", 2, "P"],
      ["wyoming_junction", "ogden", 2, "P"],
      ["ogden", "promontory_summit", 3, "H"],
      ["promontory_summit", "nevada_junction", 2, "P"],
      ["nevada_junction", "virginia_city", 2, "P"],
      ["virginia_city", "donner_pass", 3, "H"],
      ["donner_pass", "sacramento", 1, "P"],
      ["sacramento", "san_francisco", 1, "P"],
      // Chain 2
      ["cheyenne", "denver", 2, "P"],
      ["denver", "pueblo", 2, "P"],
      ["pueblo", "royal_gorge", 3, "H"],
      ["royal_gorge", "leadville", 2, "P"],
      ["leadville", "colorado_junction", 3, "H"],
      ["colorado_junction", "salt_lake_city", 2, "P"],
      ["salt_lake_city", "ogden", 1, "P"],
      // Chain 3
      ["wyoming_junction", "south_pass", 3, "HS"],
      ["south_pass", "salt_lake_city", 2, "P"],
      // Chain 4
      ["kansas_city", "abilene", 1, "BP"],
      ["abilene", "dodge_city", 1, "P"],
      ["dodge_city", "pueblo", 1, "P"],
      ["pueblo", "raton_pass", 3, "H"],
      ["raton_pass", "santa_fe", 2, "P"],
      ["santa_fe", "albuquerque", 2, "P"],
      ["albuquerque", "el_paso", 2, "BP"],
      // Chain 5
      ["fort_worth", "dodge_city", 2, "P"],
      // Chain 6
      ["fort_worth", "el_paso", 2, "P"],
      ["el_paso", "tucson", 2, "P"],
      ["tucson", "colorado_river_junction", 2, "BP"],
      ["colorado_river_junction", "mojave_junction", 1, "P"],
      ["mojave_junction", "cajon_pass", 2, ""],
      ["cajon_pass", "los_angeles", 1, "P"],
      ["los_angeles", "san_diego", 1, "P"],
      // Chain 7
      ["mojave_junction", "tehachapi_pass", 2, ""],
      ["tehachapi_pass", "sacramento", 1, "P"],
      // Chain 8
      ["bismarck", "deadwood", 2, "BL"],
      ["deadwood", "cheyenne", 2, "L"],
      // Chain 9
      ["deadwood", "helena", 2, "L"],
      ["helena", "marias_pass", 3, "H"],
      ["marias_pass", "spokane", 2, "P"],
      ["spokane", "stampede_pass", 3, "H"],
      ["stampede_pass", "seattle", 2, "P"],
      // Chain 10
      ["helena", "boise", 2, "P"],
      ["boise", "columbia_gorge", 2, "P"],
      ["columbia_gorge", "portland", 2, "P"],
      ["portland", "seattle", 2, "BP"],
      // Chains 11-14
      ["spokane", "columbia_gorge", 2, "B"],
      ["boise", "nevada_junction", 2, "P"],
      ["north_platte", "bismarck", 2, "P"],
      ["albuquerque", "tucson", 2, "P"],
    ];

    assert.equal(expectedCorridors.length, 52);
    let expectedEdgeCount = 0;
    for (const [n1, n2, tier, flagStr] of expectedCorridors) {
      const [a, b] = n1 < n2 ? [n1, n2] : [n2, n1];
      const lanes = flagStr.includes("P") ? 2 : 1;
      expectedEdgeCount += lanes;
      for (let lane = 1; lane <= lanes; lane++) {
        const edgeId = `${a}~${b}#${lane}` as keyof typeof EDGE_BY_ID;
        const edge = EDGE_BY_ID[edgeId];
        assert.ok(edge, `Missing expected edge ${edgeId}`);
        assert.equal(edge.tier, tier);
        assert.equal(edge.bridge, flagStr.includes("B"));
        assert.equal(edge.winterClosed, flagStr.includes("H"));
        assert.equal(edge.doubleTrack, flagStr.includes("P"));
        assert.equal(edge.rightOfWay, flagStr.includes("L") ? "L" : flagStr.includes("S") ? "S" : null);
      }
      if (lanes === 1) {
        assert.equal(EDGE_BY_ID[`${a}~${b}#2` as keyof typeof EDGE_BY_ID], undefined);
      }
    }
    assert.equal(EDGE_IDS.length, expectedEdgeCount);
    assert.equal(WINTER_CLOSED_EDGE_IDS.length, 9);
  });

  it("verifies all six home/spur starts, all 22 contracts, and the history calendar", () => {
    assert.deepEqual(START_PAIRS, [
      { homeCityId: "omaha", spurCityId: "north_platte", spurEdgeId: "north_platte~omaha#1" },
      { homeCityId: "sacramento", spurCityId: "san_francisco", spurEdgeId: "sacramento~san_francisco#1" },
      { homeCityId: "kansas_city", spurCityId: "abilene", spurEdgeId: "abilene~kansas_city#1" },
      { homeCityId: "los_angeles", spurCityId: "san_diego", spurEdgeId: "los_angeles~san_diego#1" },
      { homeCityId: "fort_worth", spurCityId: "el_paso", spurEdgeId: "el_paso~fort_worth#1" },
      { homeCityId: "portland", spurCityId: "seattle", spurEdgeId: "portland~seattle#1" },
    ]);

    for (const pair of START_PAIRS) {
      assert.ok(CITY_BY_ID[pair.homeCityId]);
      assert.ok(CITY_BY_ID[pair.spurCityId]);
      const edge = EDGE_BY_ID[pair.spurEdgeId];
      assert.ok(edge);
      assert.equal(edge.lane, 1);
      assert.ok(edge.endpoints.includes(pair.homeCityId));
      assert.ok(edge.endpoints.includes(pair.spurCityId));
    }

    assert.equal(CONTRACT_TEMPLATES.length, 22);
    assert.equal(CONTRACT_TEMPLATES.filter((c) => c.kind === "local").length, 6);
    assert.equal(CONTRACT_TEMPLATES.filter((c) => c.kind === "regional").length, 16);

    for (let i = 0; i < CONTRACT_TEMPLATES.length; i++) {
      const c = CONTRACT_TEMPLATES[i]!;
      assert.equal(c.index, i);
      assert.ok(CITY_BY_ID[c.origin], `Contract ${i} origin ${c.origin} is not a city`);
      assert.ok(CITY_BY_ID[c.destination], `Contract ${i} destination ${c.destination} is not a city`);
      assert.notEqual(c.origin, c.destination);
      assert.ok(c.basePayout > 0);
    }

    assert.equal(ROUND_CALENDAR.length, 16);
    assert.deepEqual(ROUND_CALENDAR[0]?.historyCardIds, ["railroad_workers"]);
    assert.deepEqual(ROUND_CALENDAR[1]?.historyCardIds, ["chinese_workers_strike"]);
    assert.deepEqual(ROUND_CALENDAR[4]?.historyCardIds, ["fort_laramie", "promontory"]);
    assert.deepEqual(ROUND_CALENDAR[10]?.historyCardIds, ["panic_1873"]);
    assert.deepEqual(ROUND_CALENDAR[12]?.historyCardIds, ["commerce_act", "panic_1893"]);
  });

  it("connects every eastern start to a Pacific city and forms one connected graph", () => {
    const pacificCities = new Set<NodeId>([
      ...REGION_BY_ID.pacific_southwest.cityIds,
      ...REGION_BY_ID.pacific_northwest.cityIds,
    ]);

    function bfs(start: NodeId): Set<NodeId> {
      const visited = new Set<NodeId>([start]);
      const queue: NodeId[] = [start];
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const edge of EDGES_BY_NODE[current]) {
          const next = edge.endpoints[0] === current ? edge.endpoints[1] : edge.endpoints[0];
          if (!visited.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
      return visited;
    }

    for (const easternStart of ["omaha", "kansas_city", "fort_worth"] as const) {
      const reachable = bfs(easternStart);
      const reachedPacific = [...pacificCities].filter((c) => reachable.has(c));
      assert.ok(reachedPacific.length > 0, `No Pacific city reachable from ${easternStart}`);
      assert.equal(reachable.size, NODES.length, `Graph is not fully connected from ${easternStart}`);
    }
  });
});
