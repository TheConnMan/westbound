// Westbound look mock: a slice of the campaign map (Denver and Cheyenne west over the Rockies to Ogden and Salt Lake
// City) in pop-up papercraft, and the core moment of the game: opening it and watching the rival's turn replay.
//
// PAPER SPEC
// BRIEF    US West 1865-1895, a Total War style campaign map in paper; turns are seasons; async replay of the other
//          seats' turns (track inks in from pencil to colour, a depot and water tower fold up, a crew token moves).
//          Base "Survey Atlas" in autumn; winter borrows the kit's snow light, summer a harder desert light.
//          References: the kit gallery's night-country (a whole map from a high camera) and railway-rising (unbuilt
//          land as pencil), as the quality bar only.
// SUBJECT  the route west, read bottom to top: plains, the Front Range wall, Sherman Pass, the Red Desert basin, the
//          Green River viaduct, the Wasatch and the lake. The eye goes first to the pass, where the replay happens.
// STOCK    pale buff kraft for the ground (a surveyor's plat), cream cardstock for the pieces, fibre quiet.
// PALETTE  world.js SEASONS: ground pale buff #e6dcc6, plains ochre #cfb47c, sage #aeb08e, rust #b46e52, slate ranges
//          #64738f -> #9ba7bb, snow cream #f1eadb, pine #566749, cottonwood gold #d99b37 + rust #b5532d, ink umber
//          #4a3122, pencil #5d564d, seats crimson #a63b2b and prussian #2f4d79, lamp amber #f2c56b.
// LIGHT    autumn: golden hour, warm low key from the west-south-west against a cool fill, amber-umber leak;
//          winter: snow-bright, lilac-blue leak; summer: hard high sun, rose-violet fill, umber leak.
// LENS     fov 26, pitch 50, a wide sharp band for a strategy board (focusBand 0.6 phone, 0.46 desktop), max blur 10 px.
// FORMAT   phone portrait 390x844 (primary), desktop 1440x900; the view is authored for 16:9 and reframed.
// GROUND   a printed plat: washes, torn region patches, hachured foothills, rivers and the lake, a sparse pencil
//          graticule, pencil survey routes, both seats' track printed as tie ribbons, town names in plate lettering.
// LAYOUT   the leading line is the route west (track and survey line) climbing the screen; towns are tight groups.
// MOTION   static board baked (one atlas, one mesh); replay pieces rise on hinges, 8-15 % overshoot, staggered.
// TYPES    sails (ranges, mesas), crosses (pines, cottonwoods, water tower), facing cards (sage, bison, wagon,
//          tents, pennants, crew), box folds (cabins, stores, depots) plus false-front cards, arch cards (viaduct,
//          trestle), the printed page (rivers, lake, track).
// SOUND    none in the mock.
// BANNED   look.md section 12; a visible tile grid; colour alone for a seat; floating UI chrome.
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { boxFold, makeCard, paperMaterial } from 'papercraft/lib/paperkit-3d.js';
import { createHarness, MOODS } from './harness.js';
import { bake } from './bake.js';
import * as W from './world.js';
import * as K from './pieces.js';
import { mountUI } from './ui.js';

const Q = new URLSearchParams(location.search);
const SEASON = W.SEASONS[Q.get('season')] ? Q.get('season') : 'autumn';
const S = W.SEASONS[SEASON];
const PHONE = Q.has('phone') || Math.min(innerWidth, innerHeight) < 600;
const TOP = Q.has('top');            // a debug plan view straight down
const { shade, mix, rgba } = P2;

// ---- light per season (assets/lights.json presets as the start, our own leak and haze) ----------------------------
const MOOD = {
  autumn: { key: '#ffd9ac', ki: 3.1, dir: [-0.82, 0.55, 0.42], fill: '#bcc3de', fi: 1.0, sky: '#f4ead8', skyG: '#8a8072', si: 0.4, leak: '#8a5036',
    post: { exposure: 0.84, tint: [1.01, 0.99, 0.985], saturation: 0.9, haze: '#d6c7a6', shadowTint: '#3a2210', aoTint: '#5a3214' } },
  winter: { key: '#fbf0e0', ki: 3.0, dir: [-0.78, 0.7, 0.45], fill: '#a4bbe0', fi: 0.95, sky: '#eef2fa', skyG: '#9aa4b8', si: 0.5, leak: '#6c84b0',
    post: { exposure: 0.84, tint: [1.0, 1.0, 1.015], saturation: 0.92, haze: '#b4bccd', shadowTint: '#22304e', aoTint: '#3c4a6a', greenDesat: 0.15 } },
  summer: { key: '#fff2d6', ki: 3.2, dir: [-0.6, 0.95, 0.4], fill: '#d8b0b4', fi: 0.7, sky: '#fff4e2', skyG: '#a88a70', si: 0.4, leak: '#8a5a44',
    post: { exposure: 0.84, tint: [1.03, 0.99, 0.97], saturation: 1.02, haze: '#d6b98a', shadowTint: '#3c2214', aoTint: '#5a3214' } },
}[SEASON];

// the phone frame is tall: it looks further west (to the Wasatch) from the same pitch; the desktop frame is wide and
// takes in Denver and Cheyenne at its foot
const VIEW = TOP ? { pitch: 89, dist: 260, target: [0, 0, -22], fov: 26 }
  : PHONE ? { pitch: 50, dist: 112, target: [2.5, 1.5, -13], fov: 26 } : { pitch: 50, dist: 124, target: [1.5, 1.5, 4], fov: 26 };
const FOCUS = PHONE ? [4, 1, -5] : [4, 1, 0];
const H = createHarness({
  ground: S.ground, stock: S.stock, view: VIEW, bounds: { x0: -64, x1: 64, z0: -120, z1: 56 },
  subject: null, focus: FOCUS,
  light: { key: MOOD.key, keyIntensity: MOOD.ki, keyDir: MOOD.dir, fill: MOOD.fill, fillIntensity: MOOD.fi, sky: MOOD.sky, ground: MOOD.skyG, skyIntensity: MOOD.si,
    leak: MOOD.leak, target: new THREE.Vector3(0, 0, -14), distance: 200, shadowExtent: 74, mapSize: PHONE ? 2048 : 4096, softness: 0.26, maxPenumbra: 0.8,
    blockerSamples: PHONE ? 8 : 16, filterSamples: PHONE ? 12 : 24 },
  lens: { focusBand: PHONE ? 0.6 : 0.46, ramp: PHONE ? 0.42 : 0.36, maxBlur: 10, depthWeight: 0.75, haze: MOOD.post.haze, hazeStart: 60, hazeEnd: 160, hazeAmount: 0.28,
    taps: PHONE ? 24 : 40, ao: PHONE ? 0 : 1.0, aoRadius: 2.0, chroma: PHONE ? 0 : 0.4, sharpen: PHONE ? 0.15 : 0.3, ...MOOD.post },
  autoOpen: false, perf: { maxDPR: PHONE ? 1.5 : 2, onDemand: true, drift: false },
});
const { THREE: T3 } = H;
const rnd = P2.rng(SEASON === 'autumn' ? 101 : 101);   // one layout for every season: the seasons change prints and light only
const PPU = Math.min(22, 4000 / Math.max(H.bounds.x1 - H.bounds.x0, H.bounds.z1 - H.bounds.z0));

// ---- helpers on polylines -------------------------------------------------------------------------------------
function catmull(pts, n) {      // a Catmull-Rom curve through the control points: track and rivers bend, never kink
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function arcLength(pts) { const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return s; }
function along(pts, S0, d) {    // point and heading at distance d
  let i = 1; while (i < pts.length - 1 && S0[i] < d) i++;
  const t = (d - S0[i - 1]) / Math.max(1e-6, S0[i] - S0[i - 1]), [ax, az] = pts[i - 1], [bx, bz] = pts[i];
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: bx - ax, dz: bz - az };
}
const distTo = (pts, x, z) => { let m = Infinity; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L)); m = Math.min(m, Math.hypot(ax + vx * t - x, az + vz * t - z)); } return m; };

const TRACKS = { you: W.TRACK.you.map((p) => catmull(p, 8)), rival: W.TRACK.rival.map((p) => catmull(p, 8)) };
const REPLAY = catmull(W.REPLAY_TRACK, 10);
const SURVEY = W.SURVEY.map((p) => catmull(p, 8));
const RIVERS = W.RIVERS.map((r) => ({ ...r, pts: catmull(r.pts, 8) }));
const CREEK = catmull(W.CREEK, 8);
const ROUTES = [...TRACKS.you, ...TRACKS.rival, REPLAY, ...SURVEY];
const clearOf = (x, z, m = 1.4) => ROUTES.every((p) => distTo(p, x, z) > m) && RIVERS.every((r) => distTo(r.pts, x, z) > r.w + 0.8) && distTo(CREEK, x, z) > 0.9;
const nearTown = (x, z, m) => W.TOWNS.some((t) => Math.hypot(t.at[0] - x, t.at[1] - z) < m);
const inLake = (x, z) => { let c = false; const L = W.LAKE; for (let i = 0, j = L.length - 1; i < L.length; j = i++) { const [xi, zi] = L[i], [xj, zj] = L[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };

// ---- the printed ground: a surveyor's plat ---------------------------------------------------------------------
/** Track printed as a ribbon of ties: the seat's colour AND its tie pattern. */
export function drawTrack(g, pts, seat, { X, Z, ppu }, k = 1) {
  const S0 = arcLength(pts), L = S0[S0.length - 1];
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = rgba('#8a6a48', 0.22 * k); g.lineWidth = 0.95 * ppu; g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.stroke();
  const tie = mix('#4a3122', seat.ink, 0.62);
  const put = (d, half, w, col) => { const p = along(pts, S0, d), n = Math.hypot(p.dx, p.dz) || 1, nx = -p.dz / n, nz = p.dx / n;
    g.strokeStyle = col; g.lineWidth = w * ppu; g.beginPath(); g.moveTo(X(p.x - nx * half), Z(p.z - nz * half)); g.lineTo(X(p.x + nx * half), Z(p.z + nz * half)); g.stroke(); };
  if (seat.ties === 'paired') {   // pairs of ties, a gap between pairs
    for (let d = 0.3; d < L; d += 0.78) { put(d, 0.36, 0.11, rgba(tie, 0.85 * k)); put(d + 0.2, 0.36, 0.11, rgba(tie, 0.85 * k)); }
  } else {                        // single ties, every fourth one long with a spike plate
    let i = 0; for (let d = 0.25; d < L; d += 0.42, i++) { const long = i % 4 === 0; put(d, long ? 0.5 : 0.33, long ? 0.15 : 0.1, rgba(tie, 0.85 * k)); }
  }
  for (const side of [-1, 1]) {   // the rails, in the seat's ink
    g.strokeStyle = rgba(seat.ink, 0.95 * k); g.lineWidth = 0.095 * ppu; g.beginPath();
    pts.forEach(([x, z], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / n, nz = (b[0] - a[0]) / n;
      const px = X(x + nx * 0.17 * side), pz = Z(z + nz * 0.17 * side); i ? g.lineTo(px, pz) : g.moveTo(px, pz); });
    g.stroke();
  }
  if (seat.ties === 'spiked') {   // the plates: small diamonds on the long ties
    let i = 0; for (let d = 0.25; d < L; d += 0.42 * 4, i++) { const p = along(pts, S0, d); g.fillStyle = rgba('#efe3c6', 0.8 * k); g.beginPath(); const r = 0.12 * ppu; g.moveTo(X(p.x), Z(p.z) - r); g.lineTo(X(p.x) + r, Z(p.z)); g.lineTo(X(p.x), Z(p.z) + r); g.lineTo(X(p.x) - r, Z(p.z)); g.closePath(); g.fill(); }
  }
  g.restore();
}
function drawPencil(g, pts, { X, Z, ppu }, rnd) {       // an unbuilt survey line: graphite dashes and stake ticks
  const S0 = arcLength(pts), L = S0[S0.length - 1];
  g.save(); g.strokeStyle = rgba(S.pencil, 0.55); g.lineWidth = 0.08 * ppu; g.setLineDash([0.55 * ppu, 0.35 * ppu]); g.lineCap = 'round';
  g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.stroke(); g.setLineDash([]);
  g.strokeStyle = rgba(S.pencil, 0.38); g.lineWidth = 0.05 * ppu;
  for (let d = 0.6; d < L; d += 1.6) { const p = along(pts, S0, d), n = Math.hypot(p.dx, p.dz) || 1, nx = -p.dz / n, nz = p.dx / n;
    g.beginPath(); g.moveTo(X(p.x - nx * 0.4), Z(p.z - nz * 0.4)); g.lineTo(X(p.x + nx * 0.4 + (rnd() - 0.5) * 0.05), Z(p.z + nz * 0.4)); g.stroke(); }
  g.restore();
}
function plateText(g, text, x, z, { X, Z, ppu }, { size = 0.9, spacing = 0.18, alpha = 0.82, italic = false, weight = 600, color = S.ink } = {}) {
  g.save(); g.translate(X(x), Z(z));
  g.font = `${italic ? 'italic ' : ''}${weight} ${size * ppu}px Georgia, 'Times New Roman', serif`;
  g.letterSpacing = `${spacing * size * ppu}px`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = rgba('#f4ead4', 0.55 * alpha); g.fillText(text, 0.04 * ppu, 0.05 * ppu);
  g.fillStyle = rgba(color, alpha); g.fillText(text, 0, 0);
  g.restore();
}

H.printGround((t) => {
  const { g, ppu, X, Z, rnd: r, washes, torn, bandOf, line, drifts, water } = t;
  washes(S.wash);
  // regions as torn paper: the plains (ochre grass), the Laramie and Red Desert basins (rust and rose), the mountain
  // parks (sage), the salt flats by the lake
  const blob = (cx, cz, rx, rz, n = 14, j = 0.22) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, k = 1 + (r() - 0.5) * j * 2; return [cx + Math.cos(a) * rx * k, cz + Math.sin(a) * rz * k]; });
  torn(blob(-6, 30, 40, 16, 18), rgba(S.plains, 0.32));
  torn(blob(14, 16, 18, 8), rgba(S.plainsB, 0.3));
  torn(blob(-26, 22, 16, 9), rgba(S.plainsB, 0.28));
  torn(blob(2, -22, 24, 12, 16), rgba(S.rose, 0.28));
  torn(blob(14, -24, 10, 6), rgba(S.rust, 0.2));
  torn(blob(-14, -26, 9, 5), rgba(S.rust, 0.16));
  torn(blob(8, -6, 10, 4.5), rgba(S.sage, 0.38));
  torn(blob(-12, -38, 14, 6), rgba(S.sage, 0.32));
  torn(blob(-20, 2, 30, 5), rgba(S.sage, 0.34));
  torn(blob(-12, -58, 22, 5), rgba(S.sage, 0.32));
  torn(blob(-18, -76, 12, 6), rgba(S.plainsB, 0.34));
  torn(blob(24, -66, 26, 5), rgba(S.salt, 0.6));
  // foothill hachure fields: pencil strokes in front of every range so the sails sit in printed relief
  g.save(); g.lineCap = 'round';
  for (const R of W.RANGES) for (let x = R.x0; x < R.x1; x += 0.32) {
    const z0 = R.z + 1.2 + r() * 0.6, l = 1.2 + r() * 2.2;
    g.strokeStyle = rgba(S.pencil, 0.14 + r() * 0.08); g.lineWidth = 0.06 * ppu;
    g.beginPath(); g.moveTo(X(x), Z(z0)); g.lineTo(X(x + (r() - 0.5) * 0.3), Z(z0 + l)); g.stroke();
  }
  g.restore();
  // a sparse graticule, faint as a plat's: meridians and parallels every 16 units, not a tile grid
  g.save(); g.strokeStyle = rgba(S.pencil, 0.075); g.lineWidth = 0.05 * ppu; g.setLineDash([1.4 * ppu, 0.6 * ppu]);
  for (let x = -64; x <= 64; x += 16) { g.beginPath(); for (let z = -120; z <= 56; z += 4) (z === -120 ? g.moveTo : g.lineTo).call(g, X(x + Math.sin(z * 0.01) * 0.6), Z(z)); g.stroke(); }
  for (let z = -112; z <= 56; z += 16) { g.beginPath(); for (let x = -64; x <= 64; x += 4) (x === -64 ? g.moveTo : g.lineTo).call(g, X(x), Z(z + x * x * 0.0004)); g.stroke(); }
  g.restore();
  // rivers and the creek: a pale torn bank, the slate water, a deeper channel, light ripples
  for (const R of RIVERS) {
    torn(bandOf(R.pts, R.w + 0.45), S.bank);
    torn(bandOf(R.pts, R.w), S.water, 'rgba(250,244,228,0.35)');
    line(R.pts, R.w * 0.8, rgba(S.waterDeep, 0.5));
    for (let i = 0; i < R.pts.length; i += 3) { const [x, z] = R.pts[i]; g.strokeStyle = rgba('#f3ecdc', 0.6); g.lineWidth = 0.08 * ppu; g.beginPath(); g.moveTo(X(x - 0.25), Z(z)); g.lineTo(X(x + 0.25), Z(z + 0.05)); g.stroke(); }
  }
  torn(bandOf(CREEK, 0.55), S.bank); line(CREEK, 0.5, rgba(S.water, 0.85)); line(CREEK, 0.22, rgba(S.waterDeep, 0.5));
  water(W.LAKE, { colors: [S.water, S.waterDeep], rim: S.bank, marks: SEASON === 'winter' ? 'cracks' : 'ripples', flow: 0.3, density: 0.5 });
  // an emigrant trail across the plains: faint brown dots
  g.save(); g.fillStyle = rgba('#7a5a3a', 0.35);
  for (const [x, z] of catmull([[-40, 44], [-26, 38], [-14, 33], [-2, 34], [12, 31], [26, 28], [44, 30]], 10)) { g.beginPath(); g.arc(X(x), Z(z), 0.09 * ppu, 0, 7); g.fill(); }
  g.restore();
  // marks in drifts: grass tufts on the plains, sage dots in the basins, stones
  drifts((px, py) => { const x = px / ppu + H.bounds.x0, z = py / ppu + H.bounds.z0; if (inLake(x, z)) return;
    const plains = z > 8, c = plains ? shade(S.plains, -0.25) : shade(S.sage, -0.2);
    g.strokeStyle = rgba(c, 0.5); g.lineWidth = 0.06 * ppu; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) { const a = -1.9 + k * 0.4 + (r() - 0.5) * 0.3; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * 0.32 * ppu, py + Math.sin(a) * 0.32 * ppu); g.stroke(); } }, { n: 9000 });
  drifts((px, py) => { g.fillStyle = rgba(shade(S.rust, -0.25), 0.35); g.beginPath(); g.arc(px, py, (0.06 + r() * 0.06) * ppu, 0, 7); g.fill(); }, { n: 5000, threshold: 0.72 });
  if (SEASON === 'winter') {      // snow lying on the passes and the high parks: torn cream drifts with blue shade
    for (const [cx, cz, rx, rz] of [[3, 5, 6, 3.4], [1, -54, 6, 3], [-22, 4, 22, 4], [-14, -13, 12, 3], [-28, -48, 20, 3.5], [14, -56, 14, 3], [-14, -56, 18, 3], [18, 6, 16, 3]])
      torn(blob(cx, cz, rx, rz, 16, 0.3), rgba('#f6f6f4', 0.82), 'rgba(205,214,232,0.9)');
    drifts((px, py) => { g.fillStyle = rgba('#fbfbf8', 0.55); g.beginPath(); g.ellipse(px, py, (0.4 + r() * 0.8) * ppu, (0.12 + r() * 0.2) * ppu, 0, 0, 7); g.fill(); }, { n: 6000, threshold: 0.6 });
  }
  // survey lines in pencil, then both seats' track (the replayed segment is still pencil here: it inks in on top)
  for (const p of SURVEY) drawPencil(g, p, t, r);
  drawPencil(g, REPLAY, t, r);
  for (const p of TRACKS.you) drawTrack(g, p, W.SEATS.you, t);
  for (const p of TRACKS.rival) drawTrack(g, p, W.SEATS.rival, t);
  // node marks: a town is an inked ring with a dot, a pass a small inked chevron
  for (const tw of W.TOWNS) { const [x, z] = tw.at; g.strokeStyle = rgba(S.ink, 0.6); g.lineWidth = 0.09 * ppu; g.beginPath(); g.arc(X(x), Z(z), 3.4 * ppu, 0, 7); g.stroke(); }
  for (const ps of W.PASSES) { const [x, z] = ps.at; g.strokeStyle = rgba(S.ink, 0.7); g.lineWidth = 0.1 * ppu; g.beginPath(); g.moveTo(X(x - 0.7), Z(z + 0.5)); g.lineTo(X(x), Z(z - 0.3)); g.lineTo(X(x + 0.7), Z(z + 0.5)); g.stroke(); }
  // plate lettering: towns in spaced capitals, passes and regions in italic
  for (const tw of W.TOWNS) plateText(g, tw.name.toUpperCase(), tw.at[0] + tw.label[0], tw.at[1] + tw.label[1] * 1.45 + 0.6, t, { size: tw.size >= 6 ? 1.4 : 1.15 });
  plateText(g, 'Sherman Pass', 9.4, 6.6, t, { size: 0.7, italic: true, weight: 400, spacing: 0.05 });
  plateText(g, 'Weber Gap', 7.6, -52.6, t, { size: 0.7, italic: true, weight: 400, spacing: 0.05 });
  plateText(g, 'G R E A T   P L A I N S', 2, 37, t, { size: 1.4, italic: true, weight: 400, spacing: 0.1, alpha: 0.5 });
  plateText(g, 'Laramie Plains', 17.5, -7, t, { size: 0.9, italic: true, weight: 400, spacing: 0.08, alpha: 0.55 });
  plateText(g, 'R E D   D E S E R T', 12, -17.5, t, { size: 1.1, italic: true, weight: 400, spacing: 0.1, alpha: 0.5 });
  plateText(g, 'Green R.', 16, -38.5, t, { size: 0.7, italic: true, weight: 400, spacing: 0.04, alpha: 0.7, color: shade(S.waterDeep, -0.3) });
  plateText(g, 'Great Salt Lake', 26, -88, t, { size: 1.4, italic: true, weight: 400, spacing: 0.08, alpha: 0.55, color: shade(S.waterDeep, -0.4) });
  plateText(g, 'South Platte R.', -4.5, 41, t, { size: 0.65, italic: true, weight: 400, spacing: 0.04, alpha: 0.65, color: shade(S.waterDeep, -0.3) });
}, { ppu: PPU });

// ---- pieces -------------------------------------------------------------------------------------------------------
const STATIC = [];
let seedN = 900;                 // hinges that stand from the start and get baked
const popup = (pts, paint, o = {}) => { const h = H.popup(pts, paint, o); STATIC.push(h); return h; };
const node = (n, o) => popup(null, null, { node: n, ...o });

// ranges: 3 sails per range, the back one tallest and darkest, each nearer one lower and lighter
for (const R of W.RANGES) {
  const w = R.x1 - R.x0, cx = (R.x0 + R.x1) / 2, rows = R.h > 6 ? 3 : 2;
  for (let row = 0; row < rows; row++) {
    const h = R.h * (1 - row * 0.28), ww = w * (1 - row * 0.12), seed = Math.floor(rnd() * 1e6);
    const { pts, peaks } = K.rangeOutline(P2.rng(seed), ww, h, Math.max(1, R.peaks - row));
    popup(pts, K.paintRange(S, peaks, { row: row + (rows === 2 ? 1 : 0), snow: R.snow * (1 - row * 0.35), seed }), { x: cx + (rnd() - 0.5) * 2, z: R.z + row * 1.7, yaw: (rnd() - 0.5) * 0.08, res: 0.7 });
  }
  if (R.h > 6) { const seed = Math.floor(rnd() * 1e6), hh = R.h * 0.26; popup(K.foothillOutline(P2.rng(seed), w * 0.82, hh), K.paintFoothill(S, seed), { x: cx + (rnd() - 0.5) * 3, z: R.z + rows * 1.7 + 0.6, yaw: (rnd() - 0.5) * 0.06, res: 0.7 }); }
}
// mesas in the basin, outcrops at the passes (V-folds)
for (const [x, z, h] of W.BUTTES) { const seed = Math.floor(rnd() * 1e6); popup(K.butteOutline(P2.rng(seed), h * 2.2, h), K.paintButte(S, seed), { x, z, res: 0.8 }); }
for (const [x, z] of W.OUTCROPS) { const seed = Math.floor(rnd() * 1e6); popup(K.outcropOutline(P2.rng(seed), 2.2, 1.7), K.paintOutcrop(S, seed), { x, z, cross: 'quarter', angle: 125 }); }

// stamped prints for the fill: a few variants per kind, varied in scale and turn
const PINES = [0, 1, 2, 3].map((i) => { const h = 1.7 + i * 0.25, pts = K.pineOutline(P2.rng(300 + i), h); return { pts, m: H.printed(pts, K.paintPine(S, h, 300 + i), { cross: true, res: 0.8 }) }; });
const COTTON = [0, 1, 2].map((i) => { const h = 2.0 + i * 0.3, pts = K.cottonwoodOutline(P2.rng(400 + i), h); return { pts, m: H.printed(pts, K.paintCottonwood(S, h, 400 + i), { cross: true, res: 0.8 }) }; });
const SAGE = [0, 1, 2, 3].map((i) => { const w = 1.0 + i * 0.18, pts = P2.shape.mound(P2.rng(500 + i), { w, h: w * 0.5, lobes: 5 + i, depth: 0.2 }); return { pts, m: H.printed(pts, K.paintSage(S, 500 + i), { res: 0.8 }) }; });
const stamp = (set, x, z, o = {}) => { const v = set[Math.floor(rnd() * set.length)]; return popup(v.pts, null, { materials: v.m, x, z, ...o }); };

// pines on the mountain flanks and at the passes, cottonwoods along the rivers, sage across the basins
const tryPlace = (n, area, fn, m = 1.4) => { let k = 0; for (let i = 0; i < n * 8 && k < n; i++) { const x = area.x0 + rnd() * (area.x1 - area.x0), z = area.z0 + rnd() * (area.z1 - area.z0); if (!clearOf(x, z, m) || nearTown(x, z, 3.2) || inLake(x, z)) continue; fn(x, z); k++; } };
for (const R of W.RANGES) tryPlace(Math.round((R.x1 - R.x0) / 3), { x0: R.x0, x1: R.x1, z0: R.z + 4.2, z1: R.z + 6.5 }, (x, z) => stamp(PINES, x, z, { cross: true, scale: 0.85 + rnd() * 0.35 }));
for (const R of RIVERS) for (let i = 4; i < R.pts.length; i += 7) { const [x, z] = R.pts[i], s = rnd() < 0.5 ? -1 : 1, ox = x + s * (R.w + 1.4), oz = z + (rnd() - 0.5) * 1.5; if (clearOf(ox, oz, 1.2) && !inLake(ox, oz) && !nearTown(ox, oz, 2.6)) stamp(COTTON, ox, oz, { cross: true, scale: 0.85 + rnd() * 0.3 }); }
for (let i = 2; i < CREEK.length - 2; i += 6) { const [x, z] = CREEK[i]; const ox = x + 1.4, oz = z + 0.4; if (clearOf(ox, oz, 1.1)) stamp(COTTON, ox, oz, { cross: true, scale: 0.8 }); }
tryPlace(26, { x0: -30, x1: 30, z0: -40, z1: -8 }, (x, z) => stamp(SAGE, x, z, { scale: 0.9 + rnd() * 0.4 }));
tryPlace(18, { x0: -34, x1: 34, z0: 8, z1: 44 }, (x, z) => stamp(SAGE, x, z, { scale: 0.8 + rnd() * 0.3 }));
tryPlace(8, { x0: -30, x1: 0, z0: -76, z1: -60 }, (x, z) => stamp(SAGE, x, z, { scale: 0.9 }));

// plains life: a bison herd, a wagon pair on the emigrant trail, a survey camp at Rawlins
for (const [x, z, f] of [[-6, 7.6, 1], [-3.8, 8.8, 1], [-7.6, 9.6, -1], [-2.2, 7, 1], [-5, 10.6, 1], [22, 18.5, -1], [24, 19.6, -1]]) { const [pts, paint] = K.bisonPiece(S, 7, f); popup(pts, paint, { x, z, scale: 0.95 }); }
for (const [x, z] of [[20, 27.8], [23.6, 27.4]]) { const [pts, paint] = K.wagonPiece(S, 3); popup(pts, paint, { x, z }); }
for (const [x, z] of [[-5.5, -18.6], [-1.2, -19.2], [-6.2, -22.6]]) { const [pts, paint] = K.tentPiece(S); popup(pts, paint, { x, z, scale: 1.1 }); }

// ---- towns: tight groups of different pieces, the depot's owner flying its pennant ---------------------------
const TS = 1.45;   // towns read at map zoom: every town piece and spacing at 1.45x
const cabin = (x, z, seed, yaw = 0, k = 1) => node(boxFold({ w: 1.5, d: 1.2, wallH: 0.95, roofH: 0.6, paper: H.paper, seed, print: H.cardOpts(x, z, TS),
  paints: { front: K.paintCabinFront(S, seed), gable: K.paintBoards(S.board, { vertical: false, seed: seed + 1 }), roof: K.paintRoof(S.roof, seed) } }), { x, z, yaw, height: 1.6, scale: TS * k });
function store(x, z, seed, { color, sign, kind = 0, storey = 1, yaw = 0, w = 1.7 } = {}) {
  const wallH = storey > 1 ? 1.9 : 1.25, n = boxFold({ w, d: 1.9, wallH, roofH: 0.45, paper: H.paper, seed, print: H.cardOpts(x, z),
    paints: { front: K.paintBoards(color || S.paint, { vertical: false, seed }), gable: K.paintBoards(S.board, { vertical: false, seed: seed + 2 }), roof: K.paintRoof(S.tin, seed) }, print: H.cardOpts(x, z, TS) });
  const ffh = wallH + 0.75, ff = makeCard(K.falseFrontOutline(w + 0.1, ffh, kind), { paint: K.paintStoreFront(S, seed, { color, sign, storey }), paper: H.paper, seed: seed + 9, thickness: 0.06, edgeWidth: 0.05, ...H.cardOpts(x, z, TS), back: 'kraft' });
  ff.position.z = 0.12; n.add(ff);
  return node(n, { x, z, yaw, height: ffh, scale: TS });
}
function depot(x, z, name, owner, yaw = 0, base = 1) {
  const n = boxFold({ w: 3.0, d: 1.5, wallH: 1.15, roofH: 0.7, overhang: 0.35, paper: H.paper, seed: 777 + name.length, print: H.cardOpts(x, z, TS),
    paints: { front: K.paintDepotFront(S, name, owner), gable: K.paintBoards('#d4b47c', { seed: 19 }), roof: K.paintRoof(S.roofB, 5) } });
  const h = H.popup(null, null, { node: n, x, z, yaw, height: 2, scale: TS });
  return h;
}
function pennant(x, z, seat) { const [pts, paint] = K.pennantPiece(seat); return H.popup(pts, paint, { x, z, scale: 1.25 }); }
function tower(x, z) { return H.popup(K.towerOutline(), K.paintTower(S), { x, z, cross: true, scale: 1.4 }); }

const TOWN_LAYOUT = {   // per town: a hand-placed group, nearest pieces first; d = depot
  den: [['depot', -1.6, 0.9], ['store', 0.9, 0.6, { sign: 'HOTEL', storey: 2, color: '#c9a27a', kind: 1 }], ['store', 2.8, 1.0, { sign: 'BANK', color: '#d8c6a4', kind: 2 }], ['store', 1.4, -1.6, { sign: 'GENERAL', color: '#b9867a' }], ['cabin', -2.6, -1.6], ['cabin', 3.6, -1.2], ['tower', -4.0, 0.4], ['cotton', 4.6, 1.8], ['pennant', -3.4, 2.2]],
  chy: [['depot', 1.2, 0.8], ['store', -1.6, 0.9, { sign: 'SALOON', color: '#b98a6b', kind: 1 }], ['store', -1.2, -1.6, { sign: 'FEED', color: '#cdb48c' }], ['cabin', 2.4, -1.4], ['tower', 3.8, 0.6], ['cotton', -3.6, -0.4], ['pennant', -0.6, 2.4]],
  lar: [['cabin', -1.8, -1.2], ['store', 1.8, -1.8, { sign: 'SUPPLY', color: '#c4a57f', kind: 2 }], ['tent', -2.7, 1.2]],
  raw: [['cabin', 1.0, -0.6]],
  grv: [['cabin', -1.6, -0.6], ['store', 1.4, -0.8, { sign: 'STORE', color: '#c8ad86' }], ['cotton', 3.2, 0.8]],
  ogd: [['depot', 0.8, 0.8], ['store', -1.8, -0.8, { sign: 'GOODS', color: '#c9a27a', kind: 2 }], ['cabin', 2.0, -1.6], ['tower', 3.6, 0.8], ['pennant', -1.4, 2.0]],
  slc: [['depot', -1.4, 1.0], ['store', 1.4, 0.8, { sign: 'MERCANTILE', storey: 2, color: '#d6c29e', kind: 1, w: 2.0 }], ['store', -0.8, -1.8, { sign: 'TITHING', color: '#cbb08a' }], ['store', 2.2, -1.6, { sign: 'BAKERY', color: '#b98a6b', kind: 2 }], ['cabin', -3.4, -0.8], ['cotton', 4.2, 0.2], ['pennant', -3.6, 2.0]],
};

for (const tw of W.TOWNS) {
  const [tx, tz] = tw.at, owner = tw.depot ? W.SEATS[tw.depot] : null;
  for (const [kind, dx, dz, o] of TOWN_LAYOUT[tw.id]) {
    const x = tx + dx * TS, z = tz + dz * TS, yaw = (rnd() - 0.5) * 0.3;
    if (kind === 'depot') STATIC.push(depot(x, z, tw.name, owner, yaw));
    else if (kind === 'store') store(x, z, seedN++, { ...o, yaw });
    else if (kind === 'cabin') cabin(x, z, seedN++, yaw);
    else if (kind === 'tower') STATIC.push(tower(x, z));
    else if (kind === 'cotton') stamp(COTTON, x, z, { cross: true, scale: 1.2 });
    else if (kind === 'pennant' && owner) STATIC.push(pennant(x, z, owner));
    else if (kind === 'tent') { const [pts, paint] = K.tentPiece(S); popup(pts, paint, { x, z, scale: 1.3 }); }
  }
}

// homesteads on the plains and in the Laramie basin: a cabin, a haystack, a windbreak, close together
for (const [x, z] of [[-4, 12], [1, 31], [-26, 27], [17, 14], [15, -8], [-9, -4], [22, 0]]) {
  if (!clearOf(x, z, 1.6)) continue;
  cabin(x, z, seedN++, (rnd() - 0.5) * 0.4, 0.8);
  const [hp, hpaint] = K.haystackPiece(S, seedN++); popup(hp, hpaint, { x: x + 2.2, z: z + 0.6 });
  stamp(COTTON, x - 2.0, z - 0.8, { cross: true, scale: 0.9 });
}

// the stone viaduct over the Green River (the rival's): two arch walls and a deck, seen three-quarter on
{
  const [ax, az] = W.VIADUCT.from, [bx, bz] = W.VIADUCT.to, len = Math.hypot(bx - ax, bz - az) + 1.2, h = 1.5;
  const g = new T3.Group();
  for (const side of [-0.45, 0.45]) {
    const c = makeCard(K.viaductOutline(len, h, 4), { paint: K.paintViaduct(S), paper: H.paper, seed: 61 + side * 10, thickness: 0.1, edgeWidth: 0.05, ...H.cardOpts((ax + bx) / 2, (az + bz) / 2), back: 'kraft', folds: ['bottom'] });
    c.position.z = side; g.add(c);
  }
  const deck = makeCard(P2.shape.rect(len, 1.0), { paint: (P) => { P.fill(shade(S.stone, -0.05)); P.felt(0.4); P.draw((gg) => { gg.fillStyle = rgba(W.SEATS.rival.ink, 0.9); gg.fillRect(-len / 2, 0.3, len, 0.07); gg.fillRect(-len / 2, 0.63, len, 0.07); gg.fillStyle = rgba('#4a3122', 0.7); for (let x = -len / 2 + 0.2; x < len / 2; x += 0.42) gg.fillRect(x, 0.18, 0.1, 0.64); }); }, paper: H.paper, seed: 66, thickness: 0.06, edgeWidth: 0.04, ...H.cardOpts(ax, az), folds: [] });
  deck.rotation.x = -Math.PI / 2; deck.position.set(0, h + 0.02, 0.5); g.add(deck);
  const yaw = Math.atan2(-(bz - az), bx - ax);
  node(g, { x: (ax + bx) / 2, z: (az + bz) / 2, yaw, height: h });
}

// ---- the replay pieces (the rival's turn): not baked; they rise and move on the clock ----------------------------
const R = { seat: W.SEATS.rival };
{
  const [tx, tz] = W.TRESTLE.at, len = W.TRESTLE.len, h = 1.1;
  const g = new T3.Group();
  g.add(makeCard(K.trestleOutline(len, h), { paint: K.paintTrestle(S, R.seat), paper: H.paper, seed: 71, thickness: 0.07, edgeWidth: 0.04, ...H.cardOpts(tx, tz), back: 'kraft' }));
  const br = makeCard(K.braceOutline(len, h), { paint: (P) => { P.fill(shade(S.board, -0.25)); P.felt(0.4); }, paper: H.paper, seed: 72, thickness: 0.05, edgeWidth: 0.03, ...H.cardOpts(tx, tz), back: 'kraft' });
  br.position.z = 0.1; g.add(br);
  // the line through the replay runs across the view at the creek: the trestle faces the camera
  R.trestle = H.popup(null, null, { node: g, x: tx, z: tz, yaw: -0.18, height: h });
}
R.depot = depot(W.TOWNS[2].at[0] + 0.8, W.TOWNS[2].at[1] + 1.4, 'Laramie', R.seat, -0.08, 0);
R.tower = tower(W.TOWNS[2].at[0] + 4.6, W.TOWNS[2].at[1] + 0.2);
R.pennant = pennant(W.TOWNS[2].at[0] - 2.2, W.TOWNS[2].at[1] + 3.4, R.seat);
{ const [pts, paint] = K.crewPiece(R.seat); R.crew = H.popup(pts, paint, { x: W.TOWNS[1].at[0], z: W.TOWNS[1].at[1], yaw: 0, scale: 1.9 }); }
const DYNAMIC = [R.trestle, R.depot, R.tower, R.pennant, R.crew];

// the inking ribbon: the rival's new track as a strip lying on the page, revealed along its length
const RS = arcLength(REPLAY), RL = RS[RS.length - 1];
{
  const ppu = 48, cw = Math.ceil(RL * ppu), ch = Math.ceil(1.4 * ppu), c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d'); const strip = [[0, 0.7], [RL, 0.7]];
  g.translate(0, 0);
  drawTrack(g, catmull(strip, 1), R.seat, { X: (x) => x * ppu, Z: (z) => z * ppu, ppu });
  const tex = new T3.CanvasTexture(c); tex.colorSpace = T3.SRGBColorSpace; tex.anisotropy = 8;
  // the strip mesh: quads every 0.08 units along the curve, uv u along it
  const pos = [], uv = [], step = 0.08, n = Math.ceil(RL / step);
  const at = (d) => { const p = along(REPLAY, RS, Math.min(RL, d)), m = Math.hypot(p.dx, p.dz) || 1; return [p.x, p.z, -p.dz / m, p.dx / m]; };
  for (let i = 0; i < n; i++) {
    const [x0, z0, nx0, nz0] = at(i * step), [x1, z1, nx1, nz1] = at((i + 1) * step), u0 = i * step / RL, u1 = Math.min(1, (i + 1) * step / RL), w = 0.7, y = 0.012;
    const A = [x0 - nx0 * w, y, z0 - nz0 * w], B = [x0 + nx0 * w, y, z0 + nz0 * w], C = [x1 - nx1 * w, y, z1 - nz1 * w], Dd = [x1 + nx1 * w, y, z1 + nz1 * w];
    pos.push(...A, ...B, ...C, ...B, ...Dd, ...C); uv.push(u0, 1, u0, 0, u1, 1, u0, 0, u1, 0, u1, 1);
  }
  const geo = new T3.BufferGeometry(); geo.setAttribute('position', new T3.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new T3.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
  const mat = paperMaterial({ map: tex }); mat.transparent = true; mat.depthWrite = false;
  mat.polygonOffset = true; mat.polygonOffsetFactor = -2;
  R.ink = new T3.Mesh(geo, mat); R.ink.receiveShadow = true; R.ink.renderOrder = 1; R.ink.geometry.setDrawRange(0, 0); H.scene.add(R.ink);
  R.inkTo = (k) => { const q = Math.round(Math.max(0, Math.min(1, k)) * n) * 6; R.ink.geometry.setDrawRange(0, q); };
}

// ---- the replay timeline ----------------------------------------------------------------------------------------
const T0 = Number(Q.get('t0') ?? 0.8), TL = { ink: [T0, T0 + 2.4], depot: T0 + 2.5, crew: [T0 + 3.3, T0 + 5.1], end: T0 + 5.4 };
const ease = (x) => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
const trestleAt = (() => { let best = 0, bd = Infinity; for (let i = 0; i < REPLAY.length; i++) { const d = Math.hypot(REPLAY[i][0] - W.TRESTLE.at[0], REPLAY[i][1] - W.TRESTLE.at[1]); if (d < bd) { bd = d; best = RS[i]; } } return best / RL; })();
const CREW = catmull([[12, 23], [10.5, 18.5], [8.6, 13.8], [6.2, 11.4], [3.4, 10.6], [2.4, 8.2], [3.2, 4.2]], 10), CS = arcLength(CREW), CL = CS[CS.length - 1];
let ui = null;
const REPLAY_ON = !Q.has('noreplay') && !TOP;
const NOBAKE = Q.has('nobake');
H.onStep((time) => {
  if (!REPLAY_ON) return;
  const k = ease((time - TL.ink[0]) / (TL.ink[1] - TL.ink[0]));
  R.inkTo(k);
  if (k >= trestleAt - 0.04 && R.trestle.open !== 1) H.fold(R.trestle, true, 0);
  const c = ease((time - TL.crew[0]) / (TL.crew[1] - TL.crew[0]));
  const p = along(CREW, CS, c * CL);
  R.crew.group.position.x = p.x; R.crew.group.position.z = p.z + 0.4;
  R.crew.group.position.y = 0.02 + Math.abs(Math.sin(c * CL * 1.6)) * 0.08 * (c > 0 && c < 1 ? 1 : 0);
  R.crew.pivot.scale.x = c > 0 && c < 1 && p.dx > 0 ? -1 : 1;
  ui?.at(time, TL);
});
H.onBusy((time) => REPLAY_ON && time < TL.end + 1.2);
H.cue(TL.depot, () => { if (!REPLAY_ON) return; H.fold(R.depot, true, 0); H.fold(R.tower, true, 0.18); H.fold(R.pennant, true, 0.36); });
H.onRestart(() => { R.inkTo(REPLAY_ON ? 0 : 1); turnBake?.dispose(); turnBake = null; });
let turnBake = null;
H.cue(TL.end + 1.3, () => { if (!REPLAY_ON || NOBAKE || turnBake) return; turnBake = bake(DYNAMIC.map((h) => h.group), { paper: H.paper, scene: H.scene, maxSize: 2048 }); H.glowing(turnBake.meshes[0]); window.__westbound.turnBake = turnBake.stats; });

// camera: the overview, easing in toward the pass while the ink runs, then back as the turn passes to you
const glide = { from: null };
if (!TOP) H.setCameraController((time, dt, ctx) => {
  const { camera, target, view } = ctx;
  if (!glide.from) { glide.from = target.clone(); ctx.fitShadow(ctx.lights, target); }
  const k = REPLAY_ON ? Math.min(ease((time - T0 + 0.3) / 1.6), 1 - ease((time - TL.end + 0.4) / 1.4)) : 0;
  const focus = new T3.Vector3(4.2, 1.2, 4.5);
  target.lerpVectors(glide.from, focus, 0.45 * k);
  const dist = view.dist * (1 - 0.18 * k), yaw = 0, pit = THREE.MathUtils.degToRad(view.pitch);
  camera.position.set(target.x + Math.sin(yaw) * Math.cos(pit) * dist, target.y + Math.sin(pit) * dist, target.z + Math.cos(yaw) * Math.cos(pit) * dist);
  camera.lookAt(target); ctx.setFocus(target.x + (focus.x - target.x) * 0.6 * k, 1, target.z + (focus.z - target.z) * 0.6 * k);
  if (k > 0 && k < 1) ctx.fitShadow(ctx.lights, target);
});
H.onBusy((time) => !TOP && REPLAY_ON && time < TL.end + 1.6);

// ---- start, settle the static board and bake it -------------------------------------------------------------------
for (const h of STATIC) { h.base = 1; h.reset(1); }
for (const h of DYNAMIC) { h.base = 0; h.reset(0); }
if (!REPLAY_ON) for (const h of DYNAMIC) { h.base = 1; h.reset(1); }
H.start();
const baked = NOBAKE ? null : bake(STATIC.map((h) => h.group), { paper: H.paper, scene: H.scene, maxSize: 4096 });
if (baked) H.glowing(baked.meshes[0]);
R.inkTo(REPLAY_ON ? 0 : 1);
if (!Q.has('noui')) { ui = mountUI({ S, SEATS: W.SEATS, season: SEASON, phone: PHONE, replay: REPLAY_ON }); if (!REPLAY_ON) ui.at(99, TL); }
window.__westbound = { baked: baked?.stats, statics: STATIC.length, dynamic: DYNAMIC.length, TL, season: SEASON, phone: PHONE, bounds: H.bounds, ppu: PPU };
H.requestRender();
