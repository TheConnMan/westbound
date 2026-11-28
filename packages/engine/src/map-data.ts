// Generated from docs/RULES.md by packages/engine/scripts/generate-map-data.ts.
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

export const REGION_IDS = [
  "plains",
  "northern_rockies",
  "southern_rockies",
  "basin_and_desert",
  "pacific_southwest",
  "pacific_northwest"
] as const;
export type RegionId = (typeof REGION_IDS)[number];

export const CITY_IDS = [
  "abilene",
  "albuquerque",
  "bismarck",
  "boise",
  "cheyenne",
  "deadwood",
  "denver",
  "dodge_city",
  "el_paso",
  "fort_worth",
  "helena",
  "kansas_city",
  "leadville",
  "los_angeles",
  "north_platte",
  "ogden",
  "omaha",
  "portland",
  "pueblo",
  "sacramento",
  "salt_lake_city",
  "san_diego",
  "san_francisco",
  "santa_fe",
  "seattle",
  "spokane",
  "tucson",
  "virginia_city"
] as const;
export type CityId = (typeof CITY_IDS)[number];

export const NODE_IDS = [
  "abilene",
  "albuquerque",
  "bismarck",
  "boise",
  "cajon_pass",
  "cheyenne",
  "colorado_junction",
  "colorado_river_junction",
  "columbia_gorge",
  "deadwood",
  "denver",
  "dodge_city",
  "donner_pass",
  "el_paso",
  "fort_worth",
  "helena",
  "kansas_city",
  "leadville",
  "los_angeles",
  "marias_pass",
  "mojave_junction",
  "nevada_junction",
  "north_platte",
  "ogden",
  "omaha",
  "portland",
  "promontory_summit",
  "pueblo",
  "raton_pass",
  "royal_gorge",
  "sacramento",
  "salt_lake_city",
  "san_diego",
  "san_francisco",
  "santa_fe",
  "seattle",
  "sherman_summit",
  "south_pass",
  "spokane",
  "stampede_pass",
  "tehachapi_pass",
  "tucson",
  "virginia_city",
  "wyoming_junction"
] as const;
export type NodeId = (typeof NODE_IDS)[number];

export const EDGE_IDS = [
  "abilene~dodge_city#1",
  "abilene~dodge_city#2",
  "abilene~kansas_city#1",
  "abilene~kansas_city#2",
  "albuquerque~el_paso#1",
  "albuquerque~el_paso#2",
  "albuquerque~santa_fe#1",
  "albuquerque~santa_fe#2",
  "albuquerque~tucson#1",
  "albuquerque~tucson#2",
  "bismarck~deadwood#1",
  "bismarck~north_platte#1",
  "bismarck~north_platte#2",
  "boise~columbia_gorge#1",
  "boise~columbia_gorge#2",
  "boise~helena#1",
  "boise~helena#2",
  "boise~nevada_junction#1",
  "boise~nevada_junction#2",
  "cajon_pass~los_angeles#1",
  "cajon_pass~los_angeles#2",
  "cajon_pass~mojave_junction#1",
  "cheyenne~deadwood#1",
  "cheyenne~denver#1",
  "cheyenne~denver#2",
  "cheyenne~north_platte#1",
  "cheyenne~north_platte#2",
  "cheyenne~sherman_summit#1",
  "colorado_junction~leadville#1",
  "colorado_junction~salt_lake_city#1",
  "colorado_junction~salt_lake_city#2",
  "colorado_river_junction~mojave_junction#1",
  "colorado_river_junction~mojave_junction#2",
  "colorado_river_junction~tucson#1",
  "colorado_river_junction~tucson#2",
  "columbia_gorge~portland#1",
  "columbia_gorge~portland#2",
  "columbia_gorge~spokane#1",
  "deadwood~helena#1",
  "denver~pueblo#1",
  "denver~pueblo#2",
  "dodge_city~fort_worth#1",
  "dodge_city~fort_worth#2",
  "dodge_city~pueblo#1",
  "dodge_city~pueblo#2",
  "donner_pass~sacramento#1",
  "donner_pass~sacramento#2",
  "donner_pass~virginia_city#1",
  "el_paso~fort_worth#1",
  "el_paso~fort_worth#2",
  "el_paso~tucson#1",
  "el_paso~tucson#2",
  "helena~marias_pass#1",
  "leadville~royal_gorge#1",
  "leadville~royal_gorge#2",
  "los_angeles~san_diego#1",
  "los_angeles~san_diego#2",
  "marias_pass~spokane#1",
  "marias_pass~spokane#2",
  "mojave_junction~tehachapi_pass#1",
  "nevada_junction~promontory_summit#1",
  "nevada_junction~promontory_summit#2",
  "nevada_junction~virginia_city#1",
  "nevada_junction~virginia_city#2",
  "north_platte~omaha#1",
  "north_platte~omaha#2",
  "ogden~promontory_summit#1",
  "ogden~salt_lake_city#1",
  "ogden~salt_lake_city#2",
  "ogden~wyoming_junction#1",
  "ogden~wyoming_junction#2",
  "portland~seattle#1",
  "portland~seattle#2",
  "pueblo~raton_pass#1",
  "pueblo~royal_gorge#1",
  "raton_pass~santa_fe#1",
  "raton_pass~santa_fe#2",
  "sacramento~san_francisco#1",
  "sacramento~san_francisco#2",
  "sacramento~tehachapi_pass#1",
  "sacramento~tehachapi_pass#2",
  "salt_lake_city~south_pass#1",
  "salt_lake_city~south_pass#2",
  "seattle~stampede_pass#1",
  "seattle~stampede_pass#2",
  "sherman_summit~wyoming_junction#1",
  "sherman_summit~wyoming_junction#2",
  "south_pass~wyoming_junction#1",
  "spokane~stampede_pass#1"
] as const;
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
  readonly baseCost: number;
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

export const REGIONS: readonly RegionDef[] = [
  {
    "id": "plains",
    "name": "Plains",
    "cityIds": [
      "omaha",
      "kansas_city",
      "fort_worth",
      "abilene",
      "dodge_city",
      "north_platte"
    ]
  },
  {
    "id": "northern_rockies",
    "name": "Northern Rockies",
    "cityIds": [
      "bismarck",
      "deadwood",
      "cheyenne",
      "helena"
    ]
  },
  {
    "id": "southern_rockies",
    "name": "Southern Rockies",
    "cityIds": [
      "denver",
      "pueblo",
      "leadville",
      "santa_fe",
      "albuquerque"
    ]
  },
  {
    "id": "basin_and_desert",
    "name": "Basin and Desert",
    "cityIds": [
      "el_paso",
      "tucson",
      "salt_lake_city",
      "ogden",
      "virginia_city",
      "boise"
    ]
  },
  {
    "id": "pacific_southwest",
    "name": "Pacific Southwest",
    "cityIds": [
      "sacramento",
      "san_francisco",
      "los_angeles",
      "san_diego"
    ]
  },
  {
    "id": "pacific_northwest",
    "name": "Pacific Northwest",
    "cityIds": [
      "spokane",
      "portland",
      "seattle"
    ]
  }
];

export const NODES: readonly NodeDef[] = [
  {
    "id": "abilene",
    "name": "Abilene",
    "kind": "city",
    "regionId": "plains",
    "value": 3
  },
  {
    "id": "albuquerque",
    "name": "Albuquerque",
    "kind": "city",
    "regionId": "southern_rockies",
    "value": 4
  },
  {
    "id": "bismarck",
    "name": "Bismarck",
    "kind": "city",
    "regionId": "northern_rockies",
    "value": 3
  },
  {
    "id": "boise",
    "name": "Boise",
    "kind": "city",
    "regionId": "basin_and_desert",
    "value": 4
  },
  {
    "id": "cajon_pass",
    "name": "Cajon Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "cheyenne",
    "name": "Cheyenne",
    "kind": "city",
    "regionId": "northern_rockies",
    "value": 4
  },
  {
    "id": "colorado_junction",
    "name": "Colorado Junction",
    "kind": "junction",
    "regionId": null,
    "value": null
  },
  {
    "id": "colorado_river_junction",
    "name": "Colorado River Junction",
    "kind": "junction",
    "regionId": null,
    "value": null
  },
  {
    "id": "columbia_gorge",
    "name": "Columbia Gorge",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "deadwood",
    "name": "Deadwood",
    "kind": "city",
    "regionId": "northern_rockies",
    "value": 3
  },
  {
    "id": "denver",
    "name": "Denver",
    "kind": "city",
    "regionId": "southern_rockies",
    "value": 5
  },
  {
    "id": "dodge_city",
    "name": "Dodge City",
    "kind": "city",
    "regionId": "plains",
    "value": 3
  },
  {
    "id": "donner_pass",
    "name": "Donner Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "el_paso",
    "name": "El Paso",
    "kind": "city",
    "regionId": "basin_and_desert",
    "value": 4
  },
  {
    "id": "fort_worth",
    "name": "Fort Worth",
    "kind": "city",
    "regionId": "plains",
    "value": 4
  },
  {
    "id": "helena",
    "name": "Helena",
    "kind": "city",
    "regionId": "northern_rockies",
    "value": 4
  },
  {
    "id": "kansas_city",
    "name": "Kansas City",
    "kind": "city",
    "regionId": "plains",
    "value": 5
  },
  {
    "id": "leadville",
    "name": "Leadville",
    "kind": "city",
    "regionId": "southern_rockies",
    "value": 3
  },
  {
    "id": "los_angeles",
    "name": "Los Angeles",
    "kind": "city",
    "regionId": "pacific_southwest",
    "value": 6
  },
  {
    "id": "marias_pass",
    "name": "Marias Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "mojave_junction",
    "name": "Mojave Junction",
    "kind": "junction",
    "regionId": null,
    "value": null
  },
  {
    "id": "nevada_junction",
    "name": "Nevada Junction",
    "kind": "junction",
    "regionId": null,
    "value": null
  },
  {
    "id": "north_platte",
    "name": "North Platte",
    "kind": "city",
    "regionId": "plains",
    "value": 3
  },
  {
    "id": "ogden",
    "name": "Ogden",
    "kind": "city",
    "regionId": "basin_and_desert",
    "value": 4
  },
  {
    "id": "omaha",
    "name": "Omaha",
    "kind": "city",
    "regionId": "plains",
    "value": 5
  },
  {
    "id": "portland",
    "name": "Portland",
    "kind": "city",
    "regionId": "pacific_northwest",
    "value": 4
  },
  {
    "id": "promontory_summit",
    "name": "Promontory Summit",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "pueblo",
    "name": "Pueblo",
    "kind": "city",
    "regionId": "southern_rockies",
    "value": 4
  },
  {
    "id": "raton_pass",
    "name": "Raton Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "royal_gorge",
    "name": "Royal Gorge",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "sacramento",
    "name": "Sacramento",
    "kind": "city",
    "regionId": "pacific_southwest",
    "value": 4
  },
  {
    "id": "salt_lake_city",
    "name": "Salt Lake City",
    "kind": "city",
    "regionId": "basin_and_desert",
    "value": 5
  },
  {
    "id": "san_diego",
    "name": "San Diego",
    "kind": "city",
    "regionId": "pacific_southwest",
    "value": 4
  },
  {
    "id": "san_francisco",
    "name": "San Francisco",
    "kind": "city",
    "regionId": "pacific_southwest",
    "value": 5
  },
  {
    "id": "santa_fe",
    "name": "Santa Fe",
    "kind": "city",
    "regionId": "southern_rockies",
    "value": 3
  },
  {
    "id": "seattle",
    "name": "Seattle",
    "kind": "city",
    "regionId": "pacific_northwest",
    "value": 4
  },
  {
    "id": "sherman_summit",
    "name": "Sherman Summit",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "south_pass",
    "name": "South Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "spokane",
    "name": "Spokane",
    "kind": "city",
    "regionId": "pacific_northwest",
    "value": 4
  },
  {
    "id": "stampede_pass",
    "name": "Stampede Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "tehachapi_pass",
    "name": "Tehachapi Pass",
    "kind": "pass",
    "regionId": null,
    "value": null
  },
  {
    "id": "tucson",
    "name": "Tucson",
    "kind": "city",
    "regionId": "basin_and_desert",
    "value": 4
  },
  {
    "id": "virginia_city",
    "name": "Virginia City",
    "kind": "city",
    "regionId": "basin_and_desert",
    "value": 3
  },
  {
    "id": "wyoming_junction",
    "name": "Wyoming Junction",
    "kind": "junction",
    "regionId": null,
    "value": null
  }
];

export const CITIES: readonly CityDef[] = NODES.filter((n): n is CityDef => n.kind === "city");

export const EDGES: readonly EdgeDef[] = [
  {
    "id": "abilene~dodge_city#1",
    "corridorId": "abilene~dodge_city",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "abilene",
      "dodge_city"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "abilene~dodge_city#2",
    "corridorId": "abilene~dodge_city",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "abilene",
      "dodge_city"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "abilene~kansas_city#1",
    "corridorId": "abilene~kansas_city",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "abilene",
      "kansas_city"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "abilene~kansas_city#2",
    "corridorId": "abilene~kansas_city",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "abilene",
      "kansas_city"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "albuquerque~el_paso#1",
    "corridorId": "albuquerque~el_paso",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "albuquerque",
      "el_paso"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "albuquerque~el_paso#2",
    "corridorId": "albuquerque~el_paso",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "albuquerque",
      "el_paso"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "albuquerque~santa_fe#1",
    "corridorId": "albuquerque~santa_fe",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "albuquerque",
      "santa_fe"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "albuquerque~santa_fe#2",
    "corridorId": "albuquerque~santa_fe",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "albuquerque",
      "santa_fe"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "albuquerque~tucson#1",
    "corridorId": "albuquerque~tucson",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "albuquerque",
      "tucson"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "albuquerque~tucson#2",
    "corridorId": "albuquerque~tucson",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "albuquerque",
      "tucson"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "bismarck~deadwood#1",
    "corridorId": "bismarck~deadwood",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "bismarck",
      "deadwood"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": false,
    "rightOfWay": "L",
    "flags": [
      "B",
      "L"
    ]
  },
  {
    "id": "bismarck~north_platte#1",
    "corridorId": "bismarck~north_platte",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "bismarck",
      "north_platte"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "bismarck~north_platte#2",
    "corridorId": "bismarck~north_platte",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "bismarck",
      "north_platte"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "boise~columbia_gorge#1",
    "corridorId": "boise~columbia_gorge",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "boise",
      "columbia_gorge"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "boise~columbia_gorge#2",
    "corridorId": "boise~columbia_gorge",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "boise",
      "columbia_gorge"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "boise~helena#1",
    "corridorId": "boise~helena",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "boise",
      "helena"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "boise~helena#2",
    "corridorId": "boise~helena",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "boise",
      "helena"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "boise~nevada_junction#1",
    "corridorId": "boise~nevada_junction",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "boise",
      "nevada_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "boise~nevada_junction#2",
    "corridorId": "boise~nevada_junction",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "boise",
      "nevada_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cajon_pass~los_angeles#1",
    "corridorId": "cajon_pass~los_angeles",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "cajon_pass",
      "los_angeles"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cajon_pass~los_angeles#2",
    "corridorId": "cajon_pass~los_angeles",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "cajon_pass",
      "los_angeles"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cajon_pass~mojave_junction#1",
    "corridorId": "cajon_pass~mojave_junction",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "cajon_pass",
      "mojave_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": []
  },
  {
    "id": "cheyenne~deadwood#1",
    "corridorId": "cheyenne~deadwood",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "cheyenne",
      "deadwood"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": false,
    "rightOfWay": "L",
    "flags": [
      "L"
    ]
  },
  {
    "id": "cheyenne~denver#1",
    "corridorId": "cheyenne~denver",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "cheyenne",
      "denver"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cheyenne~denver#2",
    "corridorId": "cheyenne~denver",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "cheyenne",
      "denver"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cheyenne~north_platte#1",
    "corridorId": "cheyenne~north_platte",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "cheyenne",
      "north_platte"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cheyenne~north_platte#2",
    "corridorId": "cheyenne~north_platte",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "cheyenne",
      "north_platte"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "cheyenne~sherman_summit#1",
    "corridorId": "cheyenne~sherman_summit",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "cheyenne",
      "sherman_summit"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "colorado_junction~leadville#1",
    "corridorId": "colorado_junction~leadville",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "colorado_junction",
      "leadville"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "colorado_junction~salt_lake_city#1",
    "corridorId": "colorado_junction~salt_lake_city",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "colorado_junction",
      "salt_lake_city"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "colorado_junction~salt_lake_city#2",
    "corridorId": "colorado_junction~salt_lake_city",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "colorado_junction",
      "salt_lake_city"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "colorado_river_junction~mojave_junction#1",
    "corridorId": "colorado_river_junction~mojave_junction",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "colorado_river_junction",
      "mojave_junction"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "colorado_river_junction~mojave_junction#2",
    "corridorId": "colorado_river_junction~mojave_junction",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "colorado_river_junction",
      "mojave_junction"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "colorado_river_junction~tucson#1",
    "corridorId": "colorado_river_junction~tucson",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "colorado_river_junction",
      "tucson"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "colorado_river_junction~tucson#2",
    "corridorId": "colorado_river_junction~tucson",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "colorado_river_junction",
      "tucson"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "columbia_gorge~portland#1",
    "corridorId": "columbia_gorge~portland",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "columbia_gorge",
      "portland"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "columbia_gorge~portland#2",
    "corridorId": "columbia_gorge~portland",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "columbia_gorge",
      "portland"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "columbia_gorge~spokane#1",
    "corridorId": "columbia_gorge~spokane",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "columbia_gorge",
      "spokane"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "B"
    ]
  },
  {
    "id": "deadwood~helena#1",
    "corridorId": "deadwood~helena",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "deadwood",
      "helena"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": false,
    "rightOfWay": "L",
    "flags": [
      "L"
    ]
  },
  {
    "id": "denver~pueblo#1",
    "corridorId": "denver~pueblo",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "denver",
      "pueblo"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "denver~pueblo#2",
    "corridorId": "denver~pueblo",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "denver",
      "pueblo"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "dodge_city~fort_worth#1",
    "corridorId": "dodge_city~fort_worth",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "dodge_city",
      "fort_worth"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "dodge_city~fort_worth#2",
    "corridorId": "dodge_city~fort_worth",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "dodge_city",
      "fort_worth"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "dodge_city~pueblo#1",
    "corridorId": "dodge_city~pueblo",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "dodge_city",
      "pueblo"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "dodge_city~pueblo#2",
    "corridorId": "dodge_city~pueblo",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "dodge_city",
      "pueblo"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "donner_pass~sacramento#1",
    "corridorId": "donner_pass~sacramento",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "donner_pass",
      "sacramento"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "donner_pass~sacramento#2",
    "corridorId": "donner_pass~sacramento",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "donner_pass",
      "sacramento"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "donner_pass~virginia_city#1",
    "corridorId": "donner_pass~virginia_city",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "donner_pass",
      "virginia_city"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "el_paso~fort_worth#1",
    "corridorId": "el_paso~fort_worth",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "el_paso",
      "fort_worth"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "el_paso~fort_worth#2",
    "corridorId": "el_paso~fort_worth",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "el_paso",
      "fort_worth"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "el_paso~tucson#1",
    "corridorId": "el_paso~tucson",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "el_paso",
      "tucson"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "el_paso~tucson#2",
    "corridorId": "el_paso~tucson",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "el_paso",
      "tucson"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "helena~marias_pass#1",
    "corridorId": "helena~marias_pass",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "helena",
      "marias_pass"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "leadville~royal_gorge#1",
    "corridorId": "leadville~royal_gorge",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "leadville",
      "royal_gorge"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "leadville~royal_gorge#2",
    "corridorId": "leadville~royal_gorge",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "leadville",
      "royal_gorge"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "los_angeles~san_diego#1",
    "corridorId": "los_angeles~san_diego",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "los_angeles",
      "san_diego"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "los_angeles~san_diego#2",
    "corridorId": "los_angeles~san_diego",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "los_angeles",
      "san_diego"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "marias_pass~spokane#1",
    "corridorId": "marias_pass~spokane",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "marias_pass",
      "spokane"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "marias_pass~spokane#2",
    "corridorId": "marias_pass~spokane",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "marias_pass",
      "spokane"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "mojave_junction~tehachapi_pass#1",
    "corridorId": "mojave_junction~tehachapi_pass",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "mojave_junction",
      "tehachapi_pass"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": []
  },
  {
    "id": "nevada_junction~promontory_summit#1",
    "corridorId": "nevada_junction~promontory_summit",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "nevada_junction",
      "promontory_summit"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "nevada_junction~promontory_summit#2",
    "corridorId": "nevada_junction~promontory_summit",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "nevada_junction",
      "promontory_summit"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "nevada_junction~virginia_city#1",
    "corridorId": "nevada_junction~virginia_city",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "nevada_junction",
      "virginia_city"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "nevada_junction~virginia_city#2",
    "corridorId": "nevada_junction~virginia_city",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "nevada_junction",
      "virginia_city"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "north_platte~omaha#1",
    "corridorId": "north_platte~omaha",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "north_platte",
      "omaha"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "north_platte~omaha#2",
    "corridorId": "north_platte~omaha",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "north_platte",
      "omaha"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "ogden~promontory_summit#1",
    "corridorId": "ogden~promontory_summit",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "ogden",
      "promontory_summit"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "ogden~salt_lake_city#1",
    "corridorId": "ogden~salt_lake_city",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "ogden",
      "salt_lake_city"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "ogden~salt_lake_city#2",
    "corridorId": "ogden~salt_lake_city",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "ogden",
      "salt_lake_city"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "ogden~wyoming_junction#1",
    "corridorId": "ogden~wyoming_junction",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "ogden",
      "wyoming_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "ogden~wyoming_junction#2",
    "corridorId": "ogden~wyoming_junction",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "ogden",
      "wyoming_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "portland~seattle#1",
    "corridorId": "portland~seattle",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "portland",
      "seattle"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "portland~seattle#2",
    "corridorId": "portland~seattle",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "portland",
      "seattle"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": true,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "B",
      "P"
    ]
  },
  {
    "id": "pueblo~raton_pass#1",
    "corridorId": "pueblo~raton_pass",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "pueblo",
      "raton_pass"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "pueblo~royal_gorge#1",
    "corridorId": "pueblo~royal_gorge",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "pueblo",
      "royal_gorge"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  },
  {
    "id": "raton_pass~santa_fe#1",
    "corridorId": "raton_pass~santa_fe",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "raton_pass",
      "santa_fe"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "raton_pass~santa_fe#2",
    "corridorId": "raton_pass~santa_fe",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "raton_pass",
      "santa_fe"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "sacramento~san_francisco#1",
    "corridorId": "sacramento~san_francisco",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "sacramento",
      "san_francisco"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "sacramento~san_francisco#2",
    "corridorId": "sacramento~san_francisco",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "sacramento",
      "san_francisco"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "sacramento~tehachapi_pass#1",
    "corridorId": "sacramento~tehachapi_pass",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "sacramento",
      "tehachapi_pass"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "sacramento~tehachapi_pass#2",
    "corridorId": "sacramento~tehachapi_pass",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "sacramento",
      "tehachapi_pass"
    ],
    "tier": 1,
    "baseCost": 1,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "salt_lake_city~south_pass#1",
    "corridorId": "salt_lake_city~south_pass",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "salt_lake_city",
      "south_pass"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "salt_lake_city~south_pass#2",
    "corridorId": "salt_lake_city~south_pass",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "salt_lake_city",
      "south_pass"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "seattle~stampede_pass#1",
    "corridorId": "seattle~stampede_pass",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "seattle",
      "stampede_pass"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "seattle~stampede_pass#2",
    "corridorId": "seattle~stampede_pass",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "seattle",
      "stampede_pass"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "sherman_summit~wyoming_junction#1",
    "corridorId": "sherman_summit~wyoming_junction",
    "lane": 1,
    "lanes": 2,
    "endpoints": [
      "sherman_summit",
      "wyoming_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "sherman_summit~wyoming_junction#2",
    "corridorId": "sherman_summit~wyoming_junction",
    "lane": 2,
    "lanes": 2,
    "endpoints": [
      "sherman_summit",
      "wyoming_junction"
    ],
    "tier": 2,
    "baseCost": 2,
    "bridge": false,
    "winterClosed": false,
    "doubleTrack": true,
    "rightOfWay": null,
    "flags": [
      "P"
    ]
  },
  {
    "id": "south_pass~wyoming_junction#1",
    "corridorId": "south_pass~wyoming_junction",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "south_pass",
      "wyoming_junction"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": "S",
    "flags": [
      "H",
      "S"
    ]
  },
  {
    "id": "spokane~stampede_pass#1",
    "corridorId": "spokane~stampede_pass",
    "lane": 1,
    "lanes": 1,
    "endpoints": [
      "spokane",
      "stampede_pass"
    ],
    "tier": 3,
    "baseCost": 4,
    "bridge": false,
    "winterClosed": true,
    "doubleTrack": false,
    "rightOfWay": null,
    "flags": [
      "H"
    ]
  }
];

export const START_PAIRS: readonly StartPairDef[] = [
  {
    "homeCityId": "omaha",
    "spurCityId": "north_platte",
    "spurEdgeId": "north_platte~omaha#1"
  },
  {
    "homeCityId": "sacramento",
    "spurCityId": "san_francisco",
    "spurEdgeId": "sacramento~san_francisco#1"
  },
  {
    "homeCityId": "kansas_city",
    "spurCityId": "abilene",
    "spurEdgeId": "abilene~kansas_city#1"
  },
  {
    "homeCityId": "los_angeles",
    "spurCityId": "san_diego",
    "spurEdgeId": "los_angeles~san_diego#1"
  },
  {
    "homeCityId": "fort_worth",
    "spurCityId": "el_paso",
    "spurEdgeId": "el_paso~fort_worth#1"
  },
  {
    "homeCityId": "portland",
    "spurCityId": "seattle",
    "spurEdgeId": "portland~seattle#1"
  }
];

export const CONTRACT_TEMPLATES: readonly ContractTemplateDef[] = [
  {
    "index": 0,
    "kind": "local",
    "origin": "omaha",
    "destination": "north_platte",
    "cargo": "grain",
    "basePayout": 2
  },
  {
    "index": 1,
    "kind": "local",
    "origin": "sacramento",
    "destination": "san_francisco",
    "cargo": "mail",
    "basePayout": 2
  },
  {
    "index": 2,
    "kind": "local",
    "origin": "kansas_city",
    "destination": "abilene",
    "cargo": "cattle",
    "basePayout": 2
  },
  {
    "index": 3,
    "kind": "local",
    "origin": "los_angeles",
    "destination": "san_diego",
    "cargo": "mail",
    "basePayout": 2
  },
  {
    "index": 4,
    "kind": "local",
    "origin": "fort_worth",
    "destination": "el_paso",
    "cargo": "cattle",
    "basePayout": 2
  },
  {
    "index": 5,
    "kind": "local",
    "origin": "portland",
    "destination": "seattle",
    "cargo": "timber",
    "basePayout": 2
  },
  {
    "index": 6,
    "kind": "regional",
    "origin": "north_platte",
    "destination": "denver",
    "cargo": "grain",
    "basePayout": 7
  },
  {
    "index": 7,
    "kind": "regional",
    "origin": "north_platte",
    "destination": "ogden",
    "cargo": "grain",
    "basePayout": 10
  },
  {
    "index": 8,
    "kind": "regional",
    "origin": "bismarck",
    "destination": "deadwood",
    "cargo": "mail",
    "basePayout": 8
  },
  {
    "index": 9,
    "kind": "regional",
    "origin": "abilene",
    "destination": "denver",
    "cargo": "grain",
    "basePayout": 7
  },
  {
    "index": 10,
    "kind": "regional",
    "origin": "dodge_city",
    "destination": "santa_fe",
    "cargo": "cattle",
    "basePayout": 9
  },
  {
    "index": 11,
    "kind": "regional",
    "origin": "pueblo",
    "destination": "leadville",
    "cargo": "supplies",
    "basePayout": 8
  },
  {
    "index": 12,
    "kind": "regional",
    "origin": "fort_worth",
    "destination": "santa_fe",
    "cargo": "cattle",
    "basePayout": 13
  },
  {
    "index": 13,
    "kind": "regional",
    "origin": "san_diego",
    "destination": "tucson",
    "cargo": "mail",
    "basePayout": 15
  },
  {
    "index": 14,
    "kind": "regional",
    "origin": "los_angeles",
    "destination": "sacramento",
    "cargo": "supplies",
    "basePayout": 13
  },
  {
    "index": 15,
    "kind": "regional",
    "origin": "los_angeles",
    "destination": "el_paso",
    "cargo": "mail",
    "basePayout": 15
  },
  {
    "index": 16,
    "kind": "regional",
    "origin": "sacramento",
    "destination": "virginia_city",
    "cargo": "supplies",
    "basePayout": 12
  },
  {
    "index": 17,
    "kind": "regional",
    "origin": "sacramento",
    "destination": "boise",
    "cargo": "timber",
    "basePayout": 13
  },
  {
    "index": 18,
    "kind": "regional",
    "origin": "ogden",
    "destination": "san_francisco",
    "cargo": "mail",
    "basePayout": 16
  },
  {
    "index": 19,
    "kind": "regional",
    "origin": "boise",
    "destination": "portland",
    "cargo": "timber",
    "basePayout": 10
  },
  {
    "index": 20,
    "kind": "regional",
    "origin": "spokane",
    "destination": "seattle",
    "cargo": "timber",
    "basePayout": 10
  },
  {
    "index": 21,
    "kind": "regional",
    "origin": "helena",
    "destination": "spokane",
    "cargo": "supplies",
    "basePayout": 10
  }
];

export const LOCAL_CONTRACT_COUNT = 6;
export const REGIONAL_CONTRACT_DRAW_COUNT = 6;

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
