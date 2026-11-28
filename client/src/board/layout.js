// Westbound board: presentation coordinates for the whole map, keyed by the canonical node IDs, and the terrain
// dressing (coast, rivers, lakes, ranges, region patches, nation overlays, labels). Pure data: no three.js, no DOM.
//
// World units: x runs north (right on screen), z runs east (toward the camera, down the screen); the camera looks
// west, so going westbound is going up the screen. The layout is a schematic of the real geography (Missouri and
// Plains east, the Rockies, basins and plateau, the southwestern desert, the Pacific ranges and valleys west), spread
// where nodes crowd (the Front Range, Salt Lake, the Sierra) so every town has room for its cards. Prototype
// geography: editable, pending the cultural review of the overlays.

export const NODE_AT = {
  // Missouri and Plains
  omaha: [13, 96], kansas_city: [-9, 106], abilene: [-11, 85], dodge_city: [-23, 63], fort_worth: [-72, 86],
  north_platte: [12, 58], bismarck: [68, 58],
  // Northern Rockies
  deadwood: [44, 35], cheyenne: [11, 28], sherman_summit: [15, 17], helena: [66, -32], marias_pass: [82, -44],
  // Southern Rockies
  denver: [-3, 24], pueblo: [-18, 28], royal_gorge: [-15, 16], leadville: [-6, 2], raton_pass: [-31, 29],
  santa_fe: [-41, 20], albuquerque: [-52, 10],
  // basins and plateau
  wyoming_junction: [15, -12], south_pass: [27, -15], colorado_junction: [-12, -12], salt_lake_city: [3, -31],
  ogden: [14, -34], promontory_summit: [21, -45], nevada_junction: [10, -76], boise: [36, -66], virginia_city: [-7, -88],
  // southwestern desert
  el_paso: [-82, 12], tucson: [-78, -24], colorado_river_junction: [-74, -50], mojave_junction: [-48, -62],
  // Pacific ranges and valleys
  donner_pass: [-10, -100], sacramento: [-14, -111], san_francisco: [-24, -121], tehachapi_pass: [-45, -78],
  cajon_pass: [-57, -69], los_angeles: [-61, -80], san_diego: [-75, -71],
  spokane: [76, -76], stampede_pass: [72, -105], seattle: [78, -116], columbia_gorge: [56, -104], portland: [54, -118],
};

// the printed sheet, and where the camera's target may go (the sheet reaches well past it on every side)
export const BOUNDS = { x0: -104, x1: 104, z0: -156, z1: 140 };
export const PLAY = { x0: -86, x1: 86, z0: -126, z1: 112 };

// a few edges bend on purpose (a valley, around a range); every other edge gets a gentle seeded bend. Value: the
// sideways offset of the middle of the edge in units (+ = to the left walking from a to b, ids in edge order)
export const BEND = {
  'dodge_city~fort_worth': 6, 'el_paso~fort_worth': -8, 'bismarck~north_platte': -5, 'deadwood~helena': -6,
  'boise~helena': 4, 'sacramento~tehachapi_pass': -5, 'albuquerque~tucson': 4, 'promontory_summit~nevada_junction': 3,
};

// the Pacific shore, north to south (the ocean lies on the -z side of it)
export const COAST = [[120, -137], [96, -136], [86, -133], [76, -133], [62, -131], [48, -131], [34, -130], [20, -129], [6, -128], [-8, -127.5],
  [-18, -127], [-26, -126.5], [-34, -123], [-42, -116], [-49, -106], [-55, -96], [-60, -89], [-64, -85], [-70, -80], [-78, -77], [-88, -75], [-100, -73], [-120, -72]];

// rivers: polylines and their half widths
export const RIVERS = [
  { name: 'Missouri R.', w: 0.76, label: [30, 90], pts: [[96, 26], [88, 40], [80, 52], [74, 60], [66, 65], [56, 69], [44, 74], [32, 82], [24, 90], [17, 99], [8, 101], [0, 101], [-4, 104], [-3, 114], [-5, 124], [-6, 142]] },
  { name: 'Platte R.', w: 0.43, label: [6, 72], pts: [[18, 14], [17, 30], [15, 44], [8, 55], [6, 64], [7, 74], [8, 82], [11, 88], [17, 91], [22, 92]] },
  { name: 'South Platte R.', w: 0.32, pts: [[-12, 12], [-9, 19], [1, 30], [5, 40], [7, 52]] },
  { name: 'Arkansas R.', w: 0.47, label: [-30, 48], pts: [[-2, -4], [-6, 2], [-11, 10], [-14, 20], [-22, 26], [-24, 34], [-27, 46], [-28, 58], [-28, 68], [-25, 84], [-22, 100], [-20, 118], [-18, 142]] },
  { name: 'Smoky Hill R.', w: 0.32, pts: [[-20, 62], [-17, 72], [-15, 82], [-14, 92], [-8, 99], [-4, 102]] },
  { name: 'Cheyenne R.', w: 0.3, pts: [[38, 26], [46, 30], [52, 39], [58, 48], [62, 56], [66, 64]] },
  { name: 'Rio Grande', w: 0.43, label: [-62, 18], pts: [[-26, 4], [-34, 9], [-44, 15], [-52, 15.5], [-61, 14], [-70, 11], [-78, 8.5], [-85, 9], [-90, 22], [-96, 42], [-104, 64]] },
  { name: 'Colorado R.', w: 0.54, label: [-44, -34], pts: [[2, -2], [-4, -8], [-9, -16], [-18, -20], [-28, -24], [-36, -28], [-44, -32], [-52, -40], [-60, -46], [-68, -49], [-74, -53], [-84, -54], [-96, -56]] },
  { name: 'Gila R.', w: 0.3, pts: [[-56, -4], [-62, -18], [-68, -30], [-76, -36], [-84, -42], [-86, -50], [-80, -54]] },
  { name: 'Green R.', w: 0.43, label: [24, -6], pts: [[44, -2], [34, -7], [24, -10], [15, -14], [6, -15], [-2, -14], [-8, -15]] },
  { name: 'Snake R.', w: 0.43, label: [28, -60], pts: [[52, -22], [44, -34], [34, -46], [28, -58], [30, -70], [38, -78], [48, -84], [58, -86], [66, -85]] },
  { name: 'Columbia R.', w: 0.65, label: [62, -110], pts: [[104, -100], [92, -98], [82, -92], [74, -86], [68, -84], [63, -90], [59, -98], [56.5, -104], [57, -112], [59, -118], [61, -126], [63, -140]] },
  { name: 'Sacramento R.', w: 0.36, pts: [[22, -116], [10, -114], [0, -113], [-10, -114], [-17, -117], [-21, -119]] },
  { name: 'San Joaquin R.', w: 0.29, pts: [[-40, -92], [-32, -100], [-24, -108], [-18, -114]] },
];

// still water: the Great Salt Lake, the bay, the Sound
export const LAKES = [
  { name: 'Great Salt Lake', label: [14, -50], pts: [[8, -40], [16, -42.5], [20, -50], [17, -57], [9, -59], [2, -54], [0, -46], [3, -41]] },
  { name: 'San Francisco Bay', pts: [[-20, -118], [-26, -117], [-34, -114], [-36, -117], [-31, -120], [-26, -121.5], [-21, -121]] },
  { name: 'Puget Sound', pts: [[94, -121], [86, -119], [78, -120], [70, -121], [64, -124], [66, -129], [76, -128], [86, -127], [96, -127]] },
];

// ranges: each a row of stepped sails. x0..x1 along the chain, z its line, h the back sail's height, snow 0..1. The
// builder cuts a gap wherever a route crosses the chain or a node would hide behind it, so passes read as passes.
export const RANGES = [
  // Southern Rockies
  { x0: -48, x1: -33, z: 12, h: 8, peaks: 3, snow: 0.8 },
  { x0: -31, x1: -17, z: 13, h: 10, peaks: 4, snow: 1 },
  { x0: -13, x1: 13, z: 13.5, h: 11, peaks: 5, snow: 1 },
  { x0: 18, x1: 35, z: 12, h: 7.5, peaks: 3, snow: 0.6 },
  { x0: -36, x1: -15, z: -1, h: 9, peaks: 4, snow: 1 },
  { x0: 3, x1: 14, z: -3, h: 8, peaks: 3, snow: 0.9 },
  { x0: -48, x1: -38, z: -4, h: 7, peaks: 3, snow: 0.8 },
  // Wasatch, Uintas, Wind River, Bighorns, Black Hills
  { x0: -10, x1: 30, z: -22, h: 8, peaks: 5, snow: 0.9 },
  { x0: -30, x1: -16, z: -16, h: 6.5, peaks: 3, snow: 0.8 },
  { x0: 31, x1: 48, z: -5, h: 8, peaks: 3, snow: 0.9 },
  { x0: 40, x1: 58, z: 10, h: 7, peaks: 3, snow: 0.7 },
  { x0: 34, x1: 50, z: 30, h: 4, peaks: 2, snow: 0, hills: true },
  // Northern Rockies
  { x0: 52, x1: 92, z: -18, h: 9, peaks: 5, snow: 1 },
  { x0: 58, x1: 98, z: -54, h: 10, peaks: 5, snow: 1 },
  { x0: 28, x1: 54, z: -47, h: 8, peaks: 3, snow: 0.9 },
  // basin and range (low)
  { x0: -24, x1: -6, z: -54, h: 4.6, peaks: 2, snow: 0.3 },
  { x0: 22, x1: 34, z: -60, h: 4.4, peaks: 2, snow: 0.3 },
  { x0: -30, x1: -14, z: -70, h: 4.8, peaks: 2, snow: 0.3 },
  { x0: 14, x1: 28, z: -82, h: 4.4, peaks: 2, snow: 0.3 },
  { x0: -42, x1: -26, z: -40, h: 4.2, peaks: 2, snow: 0.2 },
  { x0: -64, x1: -48, z: -6, h: 5, peaks: 2, snow: 0.2 },
  // Pacific ranges
  { x0: 30, x1: 46, z: -84, h: 6, peaks: 2, snow: 0.5 },
  { x0: 38, x1: 96, z: -99, h: 10, peaks: 5, snow: 1 },
  { x0: -44, x1: 14, z: -94, h: 11, peaks: 6, snow: 1 },
  { x0: 2, x1: 30, z: -110, h: 7.5, peaks: 3, snow: 0.7 },
  { x0: 34, x1: 70, z: -127, h: 4.5, peaks: 3, snow: 0.1 },
  { x0: -68, x1: -50, z: -73, h: 6, peaks: 3, snow: 0.4 },
];
// volcano cones over the Cascades and the Klamath: one tall snowy peak each
export const VOLCANOES = [[48, -108, 10], [64, -103, 11.5], [88, -102, 9], [18, -114, 10]];

// mesas and buttes (x, z, height): the plateau, the red desert, the high plains' caprock
export const MESAS = [[-38, -14, 2.4], [-30, -21, 2.0], [-46, -27, 2.6], [-24, -32, 2.2], [-54, -18, 2.0], [-36, -38, 2.4], [-62, 0, 2.2],
  [-66, -36, 1.8], [-58, -30, 2.1], [-44, 0, 1.9], [24, -1, 2.0], [6, -5, 1.6], [32, 4, 2.1], [-50, 40, 1.6], [-56, 54, 1.5], [-46, 62, 1.4],
  [-20, -42, 2.2], [-10, -40, 1.8], [-88, -6, 1.8], [-66, -60, 1.6]];

// torn paper patches for the terrain: [cx, cz, rx, rz, palette key, alpha]
export const PATCHES = [
  [0, 86, 70, 30, 'plains', 0.32], [-50, 74, 34, 26, 'plainsB', 0.3], [54, 52, 30, 22, 'plainsB', 0.3], [-30, 46, 26, 14, 'plains', 0.26],
  [26, 40, 22, 12, 'plains', 0.24], [-24, 6, 26, 9, 'sage', 0.34], [4, 6, 12, 6, 'sage', 0.32], [20, -2, 18, 10, 'rose', 0.3], [8, -16, 10, 6, 'rust', 0.18],
  [48, 22, 14, 18, 'forest', 0.26], [72, -34, 24, 22, 'forest', 0.32], [40, -60, 16, 14, 'sage', 0.3],
  [-2, -70, 30, 20, 'salt', 0.5], [-20, -54, 14, 8, 'rose', 0.22], [20, -66, 12, 8, 'rose', 0.2],
  [-44, -22, 22, 18, 'rust', 0.22], [-30, -30, 14, 8, 'rose', 0.24], [-74, -24, 16, 20, 'sand', 0.42], [-52, -64, 12, 10, 'sand', 0.4],
  [-62, 4, 18, 10, 'sand', 0.3], [-80, 40, 14, 22, 'plainsB', 0.26], [-26, -112, 20, 10, 'plains', 0.34], [-50, -88, 10, 8, 'plains', 0.3],
  [64, -116, 28, 14, 'forest', 0.4], [54, -86, 16, 8, 'plains', 0.26], [76, -78, 14, 8, 'plainsB', 0.3],
];

// scoring regions printed in large spaced italics; [label, x, z, size]
export const REGION_LABELS = [
  ['Plains', -8, 76, 2.2], ['Northern Rockies', 74, 4, 1.7], ['Southern Rockies', -26, 38, 1.6], ['Basin and Desert', -8, -60, 1.7],
  ['Basin and Desert', -84, -8, 1.4], ['Pacific Southwest', -40, -104, 1.6], ['Pacific Northwest', 84, -88, 1.5],
];
// smaller geographic names in italic
export const PLACE_LABELS = [
  ['Great Plains', 34, 70, 1.0], ['Llano Estacado', -50, 48, 0.9], ['Red Desert', 22, 6, 0.9], ['Great Basin', 12, -64, 1.0],
  ['Colorado Plateau', -34, -26, 0.9], ['Mojave', -54, -56, 0.9], ['Sonoran Desert', -86, -36, 0.9], ['Black Hills', 46, 26, 0.75],
  ['Sierra Nevada', -30, -89, 0.9], ['Cascades', 82, -95, 0.85], ['Central Valley', -24, -100, 0.8], ['Pacific Ocean', -10, -142, 1.8],
  ['Mexico', -96, 0, 1.2], ['British America', 98, -20, 1.0], ['Wasatch', -4, -18.5, 0.7], ['Front Range', -24, 17, 0.75],
];

// the nation overlays: provisional, pending cultural review. The L and S routes cross them.
export const NATIONS = [
  { id: 'lakota', name: 'Lakota', sub: 'treaty and unceded lands, 1868', mark: 'L', label: [52, 18],
    pts: [[30, 64], [42, 66], [56, 68], [62, 58], [60, 42], [58, 24], [56, 8], [48, 3], [38, 6], [30, 14], [28, 34], [28, 50]] },
  { id: 'shoshone', name: 'Eastern Shoshone', sub: 'lands, 1868', mark: 'S', label: [36, -20],
    pts: [[22, -25], [32, -28], [44, -24], [48, -14], [44, -2], [34, 0], [24, -4], [20, -14]] },
];

// faint borders: the international lines and the 1846 line in the north
export const BORDERS = [
  [[-86, 140], [-86, 40], [-88, 16], [-86, 0], [-88, -40], [-86, -74]],
  [[92, 140], [92, -60], [93, -100], [92, -134]],
];

// an emigrant trail across the plains and over South Pass: faint brown dots
export const TRAILS = [[[ -4, 120], [2, 106], [8, 92], [10, 76], [12, 60], [14, 44], [18, 30], [22, 16], [26, 2], [27, -14], [30, -30], [34, -48], [40, -64], [50, -82], [56, -100]]];
