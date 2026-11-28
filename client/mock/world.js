// Westbound mock: the map slice (Denver and Cheyenne west over the Rockies to Ogden and Salt Lake City) and the three
// seasonal palettes. World units: x runs north (right on screen), z runs east (toward the camera); the camera looks
// west, so going westbound is going up the screen. Pure data: no three.js, no DOM.

export const SEASONS = {
  // Survey Atlas, the base look: golden-hour light over pale buff kraft printed like a surveyor's plat
  autumn: {
    label: 'Autumn', year: 1868,
    ground: '#e6dcc6', stock: '#f6efe2', wash: ['#ddd0b2', '#d6ceb6', '#e0d4b8', '#d3cbb2'],
    plains: '#cfb47c', plainsB: '#c4b088', sage: '#aeb08e', rust: '#b46e52', rose: '#c9a088', salt: '#ece6d6',
    slate: '#64738f', slateMid: '#7d8aa3', slateLight: '#9ba7bb', snow: '#f1eadb', snowLine: 0.7, foot: '#a49a72',
    pine: '#566749', pineDark: '#3d4c37', pineSnow: 0,
    leaf: ['#d99b37', '#c9772e', '#b5532d'], leafAlt: '#8d8a4c', crown: '#c58a38', bare: false,
    sageBush: '#97997a', sageFlower: '#e2c77a', water: '#7b9aaf', waterDeep: '#5c7c95', bank: '#efe2c4',
    pencil: '#5d564d', ink: '#4a3122', board: '#a98663', boardLight: '#ccad86', paint: '#e9d9b6', red: '#9b4631',
    trim: '#5e7b7c', roof: '#7c6553', roofB: '#8f5a3f', stone: '#c2ae8e', stoneDark: '#9b8768', tin: '#9ba2a2',
  },
  // Winter Line light borrowed for the cold season: snow on the passes, lilac-blue shadows
  winter: {
    label: 'Winter', year: 1869,
    ground: '#e3e5e6', stock: '#eef1f6', wash: ['#d7dbe0', '#cfd4da', '#dfe0dd', '#d4d2cb'],
    plains: '#cfc6b0', plainsB: '#d6d1c4', sage: '#aab0a8', rust: '#b98a78', rose: '#c9aea4', salt: '#eef0f0',
    slate: '#66758f', slateMid: '#7f8ba2', slateLight: '#9eaabd', snow: '#f4f4f2', snowLine: 0.4, foot: '#c9ccc8',
    pine: '#4e5f4a', pineDark: '#38473a', pineSnow: 1,
    leaf: ['#b49a7a', '#9c8063', '#c8b49a'], leafAlt: '#8a8068', crown: '#a79583', bare: true,
    sageBush: '#9ba09a', sageFlower: '#eef0ee', water: '#8ea6b8', waterDeep: '#6f8aa0', bank: '#f2f3f2',
    pencil: '#55555a', ink: '#45322a', board: '#9d8064', boardLight: '#c2a988', paint: '#e7dcc4', red: '#94432f',
    trim: '#5a7479', roof: '#6f6058', roofB: '#85574a', stone: '#bdb2a0', stoneDark: '#988a76', tin: '#a2a8aa',
  },
  // High Desert light borrowed for summer: harder, higher sun, rose-violet fill, drier ground
  summer: {
    label: 'Summer', year: 1869,
    ground: '#e9dcbe', stock: '#f8f0e0', wash: ['#e2d0a4', '#d9c79e', '#d4c9a2', '#e4d2aa'],
    plains: '#d6b878', plainsB: '#ccb688', sage: '#a3aa7e', rust: '#bc6c48', rose: '#d0a080', salt: '#f0eadc',
    slate: '#6f7d93', slateMid: '#8a95a8', slateLight: '#abb3c0', snow: '#f1eadb', snowLine: 0.9, foot: '#9fa06c',
    pine: '#53684a', pineDark: '#3a4d36', pineSnow: 0,
    leaf: ['#7f9450', '#94a35c', '#6a8045'], leafAlt: '#d9b75a', crown: '#768a4a', bare: false,
    sageBush: '#949c74', sageFlower: '#e9cf7c', water: '#6f98ad', waterDeep: '#527b93', bank: '#f0e3c4',
    pencil: '#5d564d', ink: '#4a3122', board: '#ac8862', boardLight: '#d0b088', paint: '#ecdcb8', red: '#9e4730',
    trim: '#5c7b7d', roof: '#7f6753', roofB: '#94603f', stone: '#c6b190', stoneDark: '#9e8a69', tin: '#a0a6a4',
  },
};

// the two seats on this slice. Each has a colour AND a printed shape: its tie pattern and its pennant
export const SEATS = {
  you: { name: 'Crimson Western', short: 'Crimson', ink: '#a63b2b', light: '#d27a5e', ties: 'paired', pennant: 'triangle', emblem: 'star' },
  rival: { name: 'Prussian & Pacific', short: 'Prussian', ink: '#2f4d79', light: '#7d93b4', ties: 'spiked', pennant: 'swallowtail', emblem: 'ring' },
};

// towns: id, name, [x, z], size (how many cards the town holds), owner of its depot (or null)
export const TOWNS = [
  { id: 'den', name: 'Denver', at: [-15, 17], size: 7, depot: 'you', label: [4.6, 3.4] },
  { id: 'chy', name: 'Cheyenne', at: [12, 23], size: 6, depot: 'rival', label: [-4.5, 3.2] },
  { id: 'lar', name: 'Laramie', at: [5.5, -9], size: 3, depot: null, label: [3.4, 3.0] },   // the rival's depot rises here in the replay
  { id: 'raw', name: 'Rawlins', at: [-3, -21], size: 2, depot: null, label: [-2.5, 2.6] },
  { id: 'grv', name: 'Green River', at: [-4, -38.5], size: 3, depot: null, label: [0, 2.8] },
  { id: 'ogd', name: 'Ogden', at: [5, -63], size: 4, depot: 'rival', label: [0, 3.0] },
  { id: 'slc', name: 'Salt Lake City', at: [-10, -66], size: 6, depot: 'you', label: [0, 3.4] },
];

export const PASSES = [
  { id: 'sherman', name: 'Sherman Pass', at: [3.2, 4.2] },
  { id: 'weber', name: 'Weber Gap', at: [1.2, -54.5] },
];

// track as polylines [[x, z], ...] through nodes
export const TRACK = {
  you: [
    [[-15, 17], [-11, 19.5], [-5, 20.8], [1, 20.2], [6, 21.6], [12, 23]],                       // Denver - Cheyenne
    [[-15, 17], [-19, 23], [-21, 31], [-20, 40], [-23, 52], [-25, 66]],                       // Denver - east edge (Kansas)
    [[-10, -66], [-14, -72], [-15, -82]],                                                     // Salt Lake City - south
  ],
  rival: [
    [[12, 23], [15, 30], [15.5, 40], [19, 52], [20, 66]],                                     // Cheyenne - east edge (Omaha)
    [[7, -31.5], [1.2, -35.5], [-4, -38.5], [-3, -45], [0.5, -50], [1.2, -54.5], [3, -59], [5, -63]], // Green River viaduct - Ogden
    [[5, -63], [-1, -64], [-10, -66]],                                                        // Ogden - Salt Lake City
  ],
};

// the rival's turn being replayed: Cheyenne up Crow Creek, over the trestle, through Sherman Pass to Laramie
export const REPLAY_TRACK = [[12, 23], [10.5, 18.5], [8.6, 13.8], [6.2, 11.4], [3.4, 10.6], [2.4, 8.2], [3.2, 4.2], [3.6, 0], [3.8, -4.5], [5.5, -9]];
export const TRESTLE = { at: [4.8, 11.0], len: 4.2 };   // where the line crosses Crow Creek, running across the view

// unbuilt survey routes (pencil)
export const SURVEY = [
  [[5.5, -9], [3.8, -14], [-3, -21], [1, -26], [7, -31.5]],                                   // Laramie - Rawlins - Green River crossing
  [[-15, 17], [-20, 8], [-23, 1], [-27, -8]],                                                // Denver toward the Front Range (stops at the wall)
  [[-4, -38.5], [-11, -44], [-16, -52]],                                                      // Green River south toward the Uintas
];

// Crow Creek: down from Sherman Pass to Cheyenne; the trestle crosses it
export const CREEK = [[4.2, 1], [4.6, 5.6], [5.0, 8.6], [4.8, 11.0], [5.6, 14.5], [8, 18], [11, 21.5], [13.5, 25], [16, 31], [19, 38]];
// rivers: South Platte past Denver, the Laramie, the Green (under the viaduct), the Weber to the lake
export const RIVERS = [
  { pts: [[-26, 6], [-19, 12], [-15.8, 15.2], [-13.6, 22], [-10, 30], [-4, 38], [2, 50], [4, 64]], w: 0.9 },
  { pts: [[-2, -1], [1.5, -5], [8.5, -8], [12, -13], [18, -15], [30, -12]], w: 0.55 },
  { pts: [[34, -48], [20, -43], [11, -37], [4, -33.3], [-3, -29], [-12, -26], [-26, -24], [-44, -22]], w: 1.15 },
  { pts: [[-2, -52], [0.2, -55.5], [2.6, -59.5], [4.8, -65.5], [8, -69]], w: 0.55 },
];
export const VIADUCT = { from: [7, -31.5], to: [1.2, -35.5] };
export const LAKE = [[3, -70], [12, -68.5], [26, -69], [44, -72], [62, -78], [66, -100], [40, -112], [10, -108], [-4, -98], [-6, -84], [-1, -76]];

// ranges: each a stack of 3-4 stepped sails. x0..x1 along the chain, z its line, h the back sail's height, snow
export const RANGES = [
  { name: 'front-a', x0: -46, x1: -31, z: 1.5, h: 11, peaks: 4, snow: 1.0 },
  { name: 'front-b', x0: -31, x1: -16.5, z: 2.5, h: 12.5, peaks: 4, snow: 1.0 },
  { name: 'front-c', x0: -16.5, x1: -3, z: 3.2, h: 9, peaks: 3, snow: 0.8 },
  { name: 'laramie-a', x0: -3, x1: 0.6, z: 4.6, h: 4.4, peaks: 1, snow: 0.2 },
  { name: 'laramie-b', x0: 6.2, x1: 18, z: 4.4, h: 5.2, peaks: 3, snow: 0.3 },
  { name: 'laramie-c', x0: 18, x1: 34, z: 3.6, h: 5.6, peaks: 3, snow: 0.35 },
  { name: 'medbow', x0: -26, x1: -9, z: -12, h: 7.6, peaks: 3, snow: 0.8 },
  { name: 'uinta-a', x0: -46, x1: -30, z: -46, h: 9, peaks: 4, snow: 1 },
  { name: 'uinta-b', x0: -30, x1: -14, z: -47, h: 8.5, peaks: 3, snow: 1 },
  { name: 'wasatch-a', x0: -30, x1: -1.6, z: -55.5, h: 9.5, peaks: 4, snow: 0.9 },
  { name: 'wasatch-b', x0: 4, x1: 26, z: -55, h: 9, peaks: 4, snow: 0.9 },
];
// buttes and mesas in the Red Desert basin, and rust outcrops at the passes
export const BUTTES = [[-13, -18, 2.6], [12, -22, 2.0], [16, -14.5, 2.3], [-9, -29, 1.8], [17, -31, 2.4], [24, -22, 1.9], [-18, -33, 2.2]];
export const OUTCROPS = [[0.9, 3.4], [5.6, 4.9], [-1.4, -53.6], [3.9, -54.8], [8.2, 3.2], [-0.8, 5.4]];
