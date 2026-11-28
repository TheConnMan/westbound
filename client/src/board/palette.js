// Westbound board: season palettes, season light, and the six seat styles. Pure data: no three.js, no DOM.
//
// Autumn is the base Survey Atlas look (golden hour over pale buff kraft). Winter borrows the Winter Line light,
// summer the High Desert noon, spring is new in the same family: a clear cool morning, fresh grass, high water and
// late snow on the peaks. The prints of the scenery read the season palette; the state pieces (towns' improvements,
// crews, pennants, track) print from BUILD, which no season changes, so a season change swaps only the scenery.

export const SEASONS = {
  autumn: {
    label: 'Autumn',
    ground: '#e6dcc6', stock: '#f6efe2', wash: ['#ddd0b2', '#d6ceb6', '#e0d4b8', '#d3cbb2'],
    plains: '#cfb47c', plainsB: '#c4b088', sage: '#aeb08e', rust: '#b46e52', rose: '#c9a088', salt: '#ece6d6', sand: '#dcc596', forest: '#8e9a72',
    slate: '#64738f', slateMid: '#7d8aa3', slateLight: '#9ba7bb', snow: '#f1eadb', snowLine: 0.7, foot: '#a49a72',
    pine: '#566749', pineDark: '#3d4c37', pineSnow: 0,
    leaf: ['#d99b37', '#c9772e', '#b5532d'], leafAlt: '#8d8a4c', crown: '#c58a38', bare: false,
    sageBush: '#97997a', sageFlower: '#e2c77a', water: '#7b9aaf', waterDeep: '#5c7c95', bank: '#efe2c4',
    pencil: '#5d564d', ink: '#4a3122', board: '#a98663', boardLight: '#ccad86', paint: '#e9d9b6', red: '#9b4631',
    trim: '#5e7b7c', roof: '#7c6553', roofB: '#8f5a3f', stone: '#c2ae8e', stoneDark: '#9b8768', tin: '#9ba2a2', cactus: '#7d8a5a',
  },
  winter: {
    label: 'Winter',
    ground: '#e3e5e6', stock: '#eef1f6', wash: ['#d7dbe0', '#cfd4da', '#dfe0dd', '#d4d2cb'],
    plains: '#cfc6b0', plainsB: '#d6d1c4', sage: '#aab0a8', rust: '#b98a78', rose: '#c9aea4', salt: '#eef0f0', sand: '#d9d3c4', forest: '#8a948a',
    slate: '#66758f', slateMid: '#7f8ba2', slateLight: '#9eaabd', snow: '#f4f4f2', snowLine: 0.4, foot: '#c9ccc8',
    pine: '#4e5f4a', pineDark: '#38473a', pineSnow: 1,
    leaf: ['#b49a7a', '#9c8063', '#c8b49a'], leafAlt: '#8a8068', crown: '#a79583', bare: true,
    sageBush: '#9ba09a', sageFlower: '#eef0ee', water: '#8ea6b8', waterDeep: '#6f8aa0', bank: '#f2f3f2',
    pencil: '#55555a', ink: '#45322a', board: '#9d8064', boardLight: '#c2a988', paint: '#e7dcc4', red: '#94432f',
    trim: '#5a7479', roof: '#6f6058', roofB: '#85574a', stone: '#bdb2a0', stoneDark: '#988a76', tin: '#a2a8aa', cactus: '#7f8a6c',
  },
  summer: {
    label: 'Summer',
    ground: '#e9dcbe', stock: '#f8f0e0', wash: ['#e2d0a4', '#d9c79e', '#d4c9a2', '#e4d2aa'],
    plains: '#d6b878', plainsB: '#ccb688', sage: '#a3aa7e', rust: '#bc6c48', rose: '#d0a080', salt: '#f0eadc', sand: '#e2c58a', forest: '#86955f',
    slate: '#6f7d93', slateMid: '#8a95a8', slateLight: '#abb3c0', snow: '#f1eadb', snowLine: 0.9, foot: '#9fa06c',
    pine: '#53684a', pineDark: '#3a4d36', pineSnow: 0,
    leaf: ['#7f9450', '#94a35c', '#6a8045'], leafAlt: '#d9b75a', crown: '#768a4a', bare: false,
    sageBush: '#949c74', sageFlower: '#e9cf7c', water: '#6f98ad', waterDeep: '#527b93', bank: '#f0e3c4',
    pencil: '#5d564d', ink: '#4a3122', board: '#ac8862', boardLight: '#d0b088', paint: '#ecdcb8', red: '#9e4730',
    trim: '#5c7b7d', roof: '#7f6753', roofB: '#94603f', stone: '#c6b190', stoneDark: '#9e8a69', tin: '#a0a6a4', cactus: '#7a8a52',
  },
  // spring: a clear cool morning; new grass greening the plains, blossom in the cottonwoods, snow still high on the
  // passes, rivers running full
  spring: {
    label: 'Spring',
    ground: '#e5e0c8', stock: '#f5f1e4', wash: ['#d8d6b6', '#d2d3b4', '#dfd8bc', '#d0ccb0'],
    plains: '#b9bd82', plainsB: '#bfb98c', sage: '#a2b48a', rust: '#b27a5c', rose: '#c8a292', salt: '#ecebdc', sand: '#d8c99c', forest: '#7f9867',
    slate: '#617291', slateMid: '#7a89a6', slateLight: '#98a6bf', snow: '#f3f0e6', snowLine: 0.55, foot: '#9aa274',
    pine: '#52694a', pineDark: '#3a4d37', pineSnow: 0,
    leaf: ['#9fb85c', '#b5c46a', '#e6c9c4'], leafAlt: '#e8d8d0', crown: '#8faa52', bare: false,
    sageBush: '#93a07c', sageFlower: '#d9c7e0', water: '#7097b2', waterDeep: '#527896', bank: '#eee7cc',
    pencil: '#575650', ink: '#463224', board: '#a68564', boardLight: '#c9ab86', paint: '#e9dcbc', red: '#9a4733',
    trim: '#5b7b7e', roof: '#776454', roofB: '#8c5a42', stone: '#c0af90', stoneDark: '#988869', tin: '#9ca4a4', cactus: '#7f9058',
  },
};
export const SEASON_ORDER = ['spring', 'summer', 'autumn', 'winter'];

// the light of each season (assets/lights.json presets as the start; our own leak and haze)
export const MOODS = {
  autumn: { key: '#ffd9ac', ki: 3.1, dir: [-0.82, 0.55, 0.42], fill: '#bcc3de', fi: 1.0, sky: '#f4ead8', skyG: '#8a8072', si: 0.4, leak: '#8a5036',
    post: { exposure: 0.84, tint: [1.01, 0.99, 0.985], saturation: 0.9, haze: '#d6c7a6', shadowTint: '#3a2210', aoTint: '#5a3214', greenDesat: 0.3 } },
  winter: { key: '#fbf0e0', ki: 3.0, dir: [-0.78, 0.7, 0.45], fill: '#a4bbe0', fi: 0.95, sky: '#eef2fa', skyG: '#9aa4b8', si: 0.5, leak: '#6c84b0',
    post: { exposure: 0.84, tint: [1.0, 1.0, 1.015], saturation: 0.92, haze: '#b4bccd', shadowTint: '#22304e', aoTint: '#3c4a6a', greenDesat: 0.15 } },
  summer: { key: '#fff2d6', ki: 3.2, dir: [-0.6, 0.95, 0.4], fill: '#d8b0b4', fi: 0.7, sky: '#fff4e2', skyG: '#a88a70', si: 0.4, leak: '#8a5a44',
    post: { exposure: 0.84, tint: [1.03, 0.99, 0.97], saturation: 1.02, haze: '#d6b98a', shadowTint: '#3c2214', aoTint: '#5a3214', greenDesat: 0.3 } },
  spring: { key: '#fff1dc', ki: 3.05, dir: [-0.74, 0.66, 0.5], fill: '#b8c6e0', fi: 0.95, sky: '#f2f1e6', skyG: '#8c8a70', si: 0.45, leak: '#6f6a4a',
    post: { exposure: 0.85, tint: [1.0, 1.0, 0.99], saturation: 0.96, haze: '#cfcdb2', shadowTint: '#2c2a18', aoTint: '#4a3a1c', greenDesat: 0.18 } },
};

// The prints of state pieces (improvements, crews, pennants, bridges, poles) never change with the season: the light
// carries the season over them, so a season change never reprints them.
export const BUILD = SEASONS.autumn;

// Six seats. Each has a colour AND a printed shape: a pennant cut, an emblem on it and a tie pattern for its track, so
// no seat is ever told apart by colour alone.
export const SEAT_STYLES = [
  { ink: '#a63b2b', light: '#d27a5e', ties: 'paired', pennant: 'triangle', emblem: 'star', shapeName: 'triangle pennant, paired ties' },
  { ink: '#2f4d79', light: '#7d93b4', ties: 'spiked', pennant: 'swallowtail', emblem: 'ring', shapeName: 'swallowtail, spiked ties' },
  { ink: '#3d6a3a', light: '#86a77a', ties: 'triple', pennant: 'square', emblem: 'bar', shapeName: 'square flag, triple ties' },
  { ink: '#b07a1c', light: '#d9b46a', ties: 'ladder', pennant: 'tongue', emblem: 'dot', shapeName: 'rounded tongue, studded ties' },
  { ink: '#6e3f72', light: '#a789ab', ties: 'chevron', pennant: 'twin', emblem: 'cross', shapeName: 'twin pennants, chevron ties' },
  { ink: '#3d3834', light: '#8a827a', ties: 'long', pennant: 'diamond', emblem: 'diamond', shapeName: 'diamond banner, long-short ties' },
];
export const seatStyle = (seat) => SEAT_STYLES[((seat % 6) + 6) % 6];
