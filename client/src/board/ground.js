// Westbound board: the printed ground, a surveyor's plat over the whole map. The sheet is drawn in tiles (each canvas
// at most 4096 px a side and 16 Mpx, inside phone canvas limits); every tile replays the same seeded drawing clipped
// to itself, so the tiles meet without seams. Draw tools follow the kit harness's printGround (MIT).
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { paperMaterial } from 'papercraft/lib/paperkit-3d.js';
import { MAP, catmull, arcLength, along, inPoly } from './map.js';
import { BOUNDS, COAST, PATCHES, REGION_LABELS, PLACE_LABELS, NATIONS, BORDERS, TRAILS, RANGES, MESAS } from './layout.js';

const { rgba, shade, mix } = P2;

function tools(g, ppu, rnd, area) {
  const G = BOUNDS;
  const X = (x) => (x - G.x0) * ppu, Z = (z) => (z - G.z0) * ppu;
  const W = (G.x1 - G.x0) * ppu, H = (G.z1 - G.z0) * ppu;
  const dens = area / 20000;
  const washes = (cols, { scales = [[60, 180, 460, 0.3], [200, 50, 150, 0.2], [700, 10, 34, 0.12]] } = {}) => {
    for (const [n0, r0, r1, a] of scales) for (let i = 0, n = Math.round(n0 * dens); i < n; i++) {
      const x = rnd() * W, y = rnd() * H, r = (r0 + rnd() * (r1 - r0)) * ppu / 22, col = cols[Math.floor(rnd() * cols.length)];
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rgba(col, a * 0.6)); gr.addColorStop(0.78, rgba(col, a)); gr.addColorStop(0.9, rgba(shade(col, -0.15), a * 1.2)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  };
  const path = (pts, close) => { g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); if (close) g.closePath(); };
  const torn = (pts, fill, fringe = 'rgba(255,248,230,0.7)') => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 0.25));
      for (let k = 0; k < n; k++) { const t = k / n, j = (rnd() - 0.5) * 0.14 + Math.sin((x0 + z0 + t * L) * 1.7) * 0.06; out.push([x0 + (x1 - x0) * t + j, z0 + (z1 - z0) * t + j]); }
    }
    path(out, true); g.fillStyle = fill; g.fill(); if (fringe) { g.strokeStyle = fringe; g.lineWidth = 0.15 * ppu; g.stroke(); }
  };
  const bandOf = (pts, half) => {
    const Lf = [], Rt = [];
    pts.forEach(([x, z], i) => {
      const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(pts.length - 1, i + 1)], tx = bx - ax, tz = bz - az, n = Math.hypot(tx, tz) || 1;
      const w = typeof half === 'function' ? half(i / Math.max(1, pts.length - 1)) : half;
      Lf.push([x - tz / n * w, z + tx / n * w]); Rt.push([x + tz / n * w, z - tx / n * w]);
    });
    return [...Lf, ...Rt.reverse()];
  };
  const line = (pts, w, col, dash = null) => { g.strokeStyle = col; g.lineWidth = w * ppu; g.lineCap = 'round'; g.lineJoin = 'round'; if (dash) g.setLineDash(dash.map((d) => d * ppu)); path(pts); g.stroke(); if (dash) g.setLineDash([]); };
  const mask = P2.tileNoise(256, 9, rnd);
  const drifts = (fn, { n = 9000, inside = 0.5, outside = 0.005, threshold = 0.68 } = {}) => {
    const at = (x, y) => mask[(Math.floor(y / H * 256) & 255) * 256 + (Math.floor(x / W * 256) & 255)];
    for (let k = 0, N = Math.round(n * dens); k < N; k++) { const x = rnd() * W, y = rnd() * H; if (rnd() > (at(x, y) > threshold ? inside : outside)) continue; fn(x, y); }
  };
  const text = (s, x, z, { size = 0.9, spacing = 0.18, alpha = 0.82, italic = false, weight = 600, color = '#4a3122', angle = 0, align = 'center' } = {}) => {
    g.save(); g.translate(X(x), Z(z)); if (angle) g.rotate(angle);
    g.font = `${italic ? 'italic ' : ''}${weight} ${size * ppu}px Georgia, 'Times New Roman', serif`;
    g.letterSpacing = `${spacing * size * ppu}px`; g.textAlign = align; g.textBaseline = 'middle';
    g.fillStyle = rgba('#f4ead4', 0.55 * alpha); g.fillText(s, 0.04 * ppu, 0.05 * ppu);
    g.fillStyle = rgba(color, alpha); g.fillText(s, 0, 0);
    g.restore();
  };
  return { g, ppu, X, Z, W, H, rnd, washes, torn, bandOf, line, drifts, text, path };
}

/** pencil survey line along an unbuilt lane: graphite dashes and stake ticks */
function pencil(t, pts, S) {
  const { g, X, Z, ppu, rnd } = t, S0 = arcLength(pts), L = S0.at(-1);
  g.save(); g.strokeStyle = rgba(S.pencil, 0.5); g.lineWidth = 0.08 * ppu; g.setLineDash([0.55 * ppu, 0.35 * ppu]); g.lineCap = 'round';
  t.path(pts); g.stroke(); g.setLineDash([]);
  g.strokeStyle = rgba(S.pencil, 0.34); g.lineWidth = 0.05 * ppu;
  for (let d = 0.8; d < L - 0.5; d += 1.7) { const p = along(pts, S0, d), n = Math.hypot(p.dx, p.dz) || 1, nx = -p.dz / n, nz = p.dx / n;
    g.beginPath(); g.moveTo(X(p.x - nx * 0.38), Z(p.z - nz * 0.38)); g.lineTo(X(p.x + nx * 0.38 + (rnd() - 0.5) * 0.05), Z(p.z + nz * 0.38)); g.stroke(); }
  g.restore();
}

/** the whole plat; t from tools() */
export function drawPlat(t, S, season) {
  const { g, ppu, X, Z, rnd, washes, torn, bandOf, line, drifts, text } = t;
  const blob = (cx, cz, rx, rz, n = 16, j = 0.22) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, k = 1 + (rnd() - 0.5) * j * 2; return [cx + Math.cos(a) * rx * k, cz + Math.sin(a) * rz * k]; });
  g.fillStyle = S.ground; g.fillRect(0, 0, t.W, t.H);
  washes(S.wash);
  for (const [cx, cz, rx, rz, key, a] of PATCHES) torn(blob(cx, cz, rx, rz, 18), rgba(S[key], a));
  // the nation overlays: a pale wash with a fine hatch, a dash-dot boundary, their names (provisional, pending review)
  for (const N of NATIONS) {
    torn(N.pts, rgba(mix(S.rust, S.rose, 0.5), 0.16), 'rgba(255,248,230,0.5)');
    g.save(); t.path(N.pts, true); g.clip();
    g.strokeStyle = rgba(S.rust, 0.16); g.lineWidth = 0.06 * ppu;
    for (let k = -400; k < 400; k += 1.1) { g.beginPath(); g.moveTo(X(k), Z(-200)); g.lineTo(X(k + 300), Z(100)); g.stroke(); }
    g.restore();
    g.save(); g.strokeStyle = rgba(shade(S.rust, -0.25), 0.65); g.lineWidth = 0.12 * ppu; g.setLineDash([1.2 * ppu, 0.35 * ppu, 0.2 * ppu, 0.35 * ppu]); t.path(N.pts, true); g.stroke(); g.restore();
    text(N.name.toUpperCase(), N.label[0], N.label[1], { size: 1.25, spacing: 0.28, italic: true, weight: 600, alpha: 0.72, color: shade(S.rust, -0.35) });
    text(N.sub, N.label[0], N.label[1] + 1.7, { size: 0.75, spacing: 0.04, italic: true, weight: 400, alpha: 0.7, color: shade(S.rust, -0.35) });
  }
  // foothill hachures in front of every range: pencil strokes so the sails sit in printed relief
  g.save(); g.lineCap = 'round';
  for (const R of RANGES) for (let x = R.x0; x < R.x1; x += 0.34) {
    const z0 = R.z + 1.2 + rnd() * 0.6, l = 1.0 + rnd() * R.h * 0.22;
    g.strokeStyle = rgba(S.pencil, 0.12 + rnd() * 0.08); g.lineWidth = 0.06 * ppu;
    g.beginPath(); g.moveTo(X(x), Z(z0)); g.lineTo(X(x + (rnd() - 0.5) * 0.3), Z(z0 + l)); g.stroke();
  }
  for (const [x, z, h] of MESAS) for (let a = 0; a < Math.PI * 2; a += 0.35) {
    g.strokeStyle = rgba(S.rust, 0.18); g.lineWidth = 0.05 * ppu; const r0 = h * 1.2, r1 = r0 + 0.6 + rnd();
    g.beginPath(); g.moveTo(X(x + Math.cos(a) * r0), Z(z + 0.4 + Math.sin(a) * r0 * 0.7)); g.lineTo(X(x + Math.cos(a) * r1), Z(z + 0.4 + Math.sin(a) * r1 * 0.7)); g.stroke();
  }
  g.restore();
  // a sparse graticule, faint as a plat's: never a tile grid
  g.save(); g.strokeStyle = rgba(S.pencil, 0.075); g.lineWidth = 0.05 * ppu; g.setLineDash([1.4 * ppu, 0.6 * ppu]);
  for (let x = -96; x <= 96; x += 24) { g.beginPath(); for (let z = BOUNDS.z0; z <= BOUNDS.z1; z += 4) (z === BOUNDS.z0 ? g.moveTo : g.lineTo).call(g, X(x + Math.sin(z * 0.01) * 0.6), Z(z)); g.stroke(); }
  for (let z = -144; z <= 136; z += 24) { g.beginPath(); for (let x = BOUNDS.x0; x <= BOUNDS.x1; x += 4) (x === BOUNDS.x0 ? g.moveTo : g.lineTo).call(g, X(x), Z(z + x * x * 0.0004)); g.stroke(); }
  g.restore();
  // the borders and the emigrant trail
  for (const b of BORDERS) line(catmull(b, 4), 0.1, rgba(S.ink, 0.28), [0.25, 0.5]);
  g.save(); g.fillStyle = rgba('#7a5a3a', 0.3);
  for (const tr of TRAILS) { const p = catmull(tr, 6), S0 = arcLength(p); for (let d = 0; d < S0.at(-1); d += 0.7) { const q = along(p, S0, d); g.beginPath(); g.arc(X(q.x), Z(q.z), 0.09 * ppu, 0, 7); g.fill(); } }
  g.restore();
  // the Pacific: a torn shore, the sea in two tones, swell lines
  const sea = [...COAST, [130, -260], [-130, -260]];
  torn(bandOf(catmull(COAST, 4), 1.2), S.bank);
  torn(sea, S.water, 'rgba(250,244,228,0.55)');
  const deep = [...COAST.map(([x, z]) => [x, z - 6]), [130, -260], [-130, -260]];
  torn(deep, rgba(S.waterDeep, 0.45), null);
  g.save(); g.strokeStyle = rgba('#f3ecdc', 0.5); g.lineWidth = 0.09 * ppu; g.lineCap = 'round';
  for (let i = 0; i < 900 * (t.area / 60000); i++) { const x = BOUNDS.x0 + rnd() * (BOUNDS.x1 - BOUNDS.x0), z = BOUNDS.z0 + rnd() * 40; if (!inPoly(sea, x, z - 1.5)) continue; g.beginPath(); g.moveTo(X(x - 0.6), Z(z)); g.quadraticCurveTo(X(x), Z(z - 0.25), X(x + 0.6), Z(z)); g.stroke(); }
  g.restore();
  // rivers and lakes: a pale torn bank, the slate water, a deeper channel, light ripples
  for (const R of MAP.rivers) {
    const w = R.w * (season === 'spring' ? 1.18 : season === 'summer' ? 0.9 : 1);
    torn(bandOf(R.line, w + 0.45), S.bank);
    torn(bandOf(R.line, w), S.water, 'rgba(250,244,228,0.35)');
    line(R.line, w * 0.8, rgba(S.waterDeep, 0.5));
    for (let i = 0; i < R.line.length; i += 3) { const [x, z] = R.line[i]; g.strokeStyle = rgba(season === 'winter' ? '#ffffff' : '#f3ecdc', 0.6); g.lineWidth = 0.08 * ppu; g.beginPath(); g.moveTo(X(x - 0.25), Z(z)); g.lineTo(X(x + 0.25), Z(z + 0.05)); g.stroke(); }
  }
  // lakes: the authored outline smoothed (Chaikin, closed) so no straight cut shows
  const smooth = (pts, n = 3) => { let q = pts; for (let k = 0; k < n; k++) { const o = []; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } q = o; } return q; };
  for (const L0 of MAP.lakes) {
    const Lk = { ...L0, pts: smooth(L0.pts) };
    const c = Lk.pts.reduce((a, [x, z]) => [a[0] + x / Lk.pts.length, a[1] + z / Lk.pts.length], [0, 0]);
    const about = (k) => Lk.pts.map(([x, z]) => [c[0] + (x - c[0]) * k, c[1] + (z - c[1]) * k]);
    torn(about(1.08), S.bank); torn(Lk.pts, S.water); torn(about(0.62), rgba(S.waterDeep, 0.5), null);
    if (season === 'winter') { g.strokeStyle = 'rgba(250,250,250,0.7)'; g.lineWidth = 0.05 * ppu; for (let k = 0; k < 20; k++) { let px = c[0] + (rnd() - 0.5) * 8, pz = c[1] + (rnd() - 0.5) * 8; g.beginPath(); g.moveTo(X(px), Z(pz)); for (let s = 0; s < 3; s++) { px += (rnd() - 0.5) * 1.6; pz += (rnd() - 0.5) * 1.6; g.lineTo(X(px), Z(pz)); } g.stroke(); } }
  }
  // marks in drifts: grass tufts on the plains, sage dots in the basins, stones; snow in winter
  drifts((px, py) => {
    const x = px / ppu + BOUNDS.x0, z = py / ppu + BOUNDS.z0; if (inPoly(sea, x, z)) return;
    const plains = z > 34 || (x < -60 && z > 0), c = plains ? shade(S.plains, -0.25) : shade(S.sage, -0.2);
    g.strokeStyle = rgba(c, 0.5); g.lineWidth = 0.06 * ppu; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) { const a = -1.9 + k * 0.4 + (rnd() - 0.5) * 0.3; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * 0.32 * ppu, py + Math.sin(a) * 0.32 * ppu); g.stroke(); }
  }, { n: 26000 });
  drifts((px, py) => { const x = px / ppu + BOUNDS.x0, z = py / ppu + BOUNDS.z0; if (inPoly(sea, x, z)) return; g.fillStyle = rgba(shade(S.rust, -0.25), 0.35); g.beginPath(); g.arc(px, py, (0.06 + rnd() * 0.06) * ppu, 0, 7); g.fill(); }, { n: 14000, threshold: 0.72 });
  if (season === 'spring') drifts((px, py) => { g.fillStyle = rgba(['#e6d27a', '#d9c3e0', '#f2efe4'][Math.floor(rnd() * 3)], 0.55); g.beginPath(); g.arc(px, py, (0.05 + rnd() * 0.05) * ppu, 0, 7); g.fill(); }, { n: 16000, threshold: 0.7 });
  if (season === 'winter') {
    for (const R of RANGES) torn(blob((R.x0 + R.x1) / 2, R.z + 3, (R.x1 - R.x0) * 0.55, 3 + R.h * 0.25, 18, 0.3), rgba('#f6f6f4', 0.8), 'rgba(205,214,232,0.9)');
    drifts((px, py) => { g.fillStyle = rgba('#fbfbf8', 0.55); g.beginPath(); g.ellipse(px, py, (0.4 + rnd() * 0.8) * ppu, (0.12 + rnd() * 0.2) * ppu, 0, 0, 7); g.fill(); }, { n: 18000, threshold: 0.6 });
  }
  // every lane as a pencil survey line (built track inks over it); a double corridor shows both lanes
  for (const e of MAP.edges.values()) pencil(t, e.line, S);
  // right-of-way corridors on the marked routes: thin ruled lines either side and a small note
  const seen = new Set();
  for (const e of MAP.edges.values()) {
    if (!e.right || seen.has(e.pair)) continue; seen.add(e.pair);
    for (const s of [-1, 1]) line(bandOf(e.line, 1.25).slice(s < 0 ? 0 : e.line.length, s < 0 ? e.line.length : undefined), 0.06, rgba(shade(S.rust, -0.3), 0.6), [0.5, 0.3]);
    const m = along(e.line, e.S, e.length * 0.36), ang = Math.atan2((m.dz) * ppu, (m.dx) * ppu);
    const up = Math.abs(ang) > Math.PI / 2 ? ang + Math.PI : ang;
    const n = Math.hypot(m.dx, m.dz) || 1;
    text(`right of way (${e.right})`, m.x - m.dz / n * 2.1, m.z + m.dx / n * 2.1, { size: 0.62, spacing: 0.04, italic: true, weight: 400, alpha: 0.78, color: shade(S.rust, -0.4), angle: up });
  }
  // node marks: a city is an inked ring with a dot, a pass a chevron, a junction a small open circle
  for (const n of MAP.nodes.values()) {
    g.strokeStyle = rgba(S.ink, 0.6); g.lineWidth = 0.09 * ppu;
    if (n.kind === 'city') { g.beginPath(); g.arc(X(n.x), Z(n.z), (2.4 + n.value * 0.3) * ppu, 0, 7); g.stroke(); g.fillStyle = rgba(S.ink, 0.55); g.beginPath(); g.arc(X(n.x), Z(n.z), 0.16 * ppu, 0, 7); g.fill(); }
    else if (n.kind === 'pass') { g.strokeStyle = rgba(S.ink, 0.7); g.lineWidth = 0.11 * ppu; g.beginPath(); g.moveTo(X(n.x - 0.8), Z(n.z + 0.6)); g.lineTo(X(n.x), Z(n.z - 0.35)); g.lineTo(X(n.x + 0.8), Z(n.z + 0.6)); g.stroke(); }
    else { g.beginPath(); g.arc(X(n.x), Z(n.z), 0.55 * ppu, 0, 7); g.stroke(); }
  }
  // plate lettering: cities in spaced capitals below their ring, passes and junctions in italic
  for (const n of MAP.nodes.values()) {
    if (n.kind === 'city') text(n.name.toUpperCase(), n.x, n.z + 4.6 + n.value * 0.35, { size: n.value >= 3 ? 1.25 : 1.05 });
    else text(n.name, n.x + 1.0, n.z + 1.9, { size: 0.68, italic: true, weight: 400, spacing: 0.05, alpha: 0.8, align: 'left' });
  }
  for (const [s, x, z, size] of REGION_LABELS) text(s.toUpperCase().split('').join(' '), x, z, { size, italic: true, weight: 400, spacing: 0.1, alpha: 0.42 });
  for (const [s, x, z, size] of PLACE_LABELS) text(s, x, z, { size, italic: true, weight: 400, spacing: 0.08, alpha: 0.55 });
  for (const R of MAP.rivers) if (R.label) text(R.name, R.label[0], R.label[1], { size: 0.62, italic: true, weight: 400, spacing: 0.04, alpha: 0.7, color: shade(S.waterDeep, -0.3) });
  for (const Lk of MAP.lakes) if (Lk.label) text(Lk.name, Lk.label[0], Lk.label[1], { size: 0.8, italic: true, weight: 400, spacing: 0.06, alpha: 0.6, color: shade(S.waterDeep, -0.4) });
}

/**
 * printGround(stage, S, season, paper) -> { group, dispose, ms }: the sheet as tiles of plain paper material, plus the
 * plain card beyond it. Every tile replays the same seeded drawing.
 */
export function printGround(stage, S, season, paper, { ppu = 18 } = {}) {
  const t0 = performance.now();
  const G = BOUNDS, gw = G.x1 - G.x0, gd = G.z1 - G.z0, W = Math.round(gw * ppu), H = Math.round(gd * ppu);
  const nx = Math.max(1, Math.ceil(W / 4096)), nz = Math.max(1, Math.ceil(H / 4096), Math.ceil((W / nx) * H / 16e6));
  const group = new stage.THREE.Group(); group.name = 'ground';
  const pattern = (g) => g.createPattern(paper.sheet, 'repeat');
  const aniso = stage.renderer.capabilities.getMaxAnisotropy();
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const px0 = Math.floor(W * i / nx), px1 = Math.floor(W * (i + 1) / nx), pz0 = Math.floor(H * j / nz), pz1 = Math.floor(H * (j + 1) / nz);
    const c = document.createElement('canvas'); c.width = px1 - px0 + 2; c.height = pz1 - pz0 + 2;   // a pixel of overlap each side
    const g = c.getContext('2d');
    g.translate(-px0 + 1, -pz0 + 1);
    g.beginPath(); g.rect(px0 - 1, pz0 - 1, c.width, c.height); g.clip();
    const t = tools(g, ppu, P2.rng(20), gw * gd); t.area = gw * gd;
    drawPlat(t, S, season);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = pattern(g); g.fillRect(px0 - 1, pz0 - 1, c.width, c.height);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso;
    const mat = paperMaterial({ map: tex, normalMap: paper.normalMap.clone(), normalScale: 0.9 });
    const tw = (px1 - px0) / ppu, td = (pz1 - pz0) / ppu;
    mat.normalMap.repeat.set(tw / 5, td / 5); mat.normalMap.needsUpdate = true;
    // UVs inset by the overlap pixel so neighbouring tiles share their edge texels
    const geo = new THREE.PlaneGeometry(tw, td);
    const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, (1 + uv.getX(k) * (c.width - 2)) / c.width, (1 + uv.getY(k) * (c.height - 2)) / c.height);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2; m.position.set(G.x0 + (px0 + px1) / 2 / ppu, 0, G.z0 + (pz0 + pz1) / 2 / ppu); m.receiveShadow = true;
    m.name = `ground-${i}-${j}`;
    group.add(m);
  }
  const farMap = paper.map.clone(); farMap.repeat.set(200, 200); farMap.needsUpdate = true;
  const beyond = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), paperMaterial({ color: S.ground, map: farMap }));
  beyond.rotation.x = -Math.PI / 2; beyond.position.y = -0.03; beyond.receiveShadow = false; beyond.name = 'beyond';
  group.add(beyond);
  return {
    group, ms: Math.round(performance.now() - t0), tiles: nx * nz, px: [W, H],
    dispose() { group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.normalMap?.dispose(); o.material.dispose(); } }); group.parent?.remove(group); },
  };
}
