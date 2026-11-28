// Westbound board: what is printed on the page over the plat and changes with the game. Built track (a ribbon of
// ties in the owner's colour AND tie pattern), the winter hatch on closed segments, the inked dashed marks that light
// legal targets, and the pencil sketch of a draft with its printed cost. Every mark comes from one small atlas, laid
// as ribbons along the lanes: one mesh, one draw call per layer, nothing casts a shadow.
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { paperMaterial } from 'papercraft/lib/paperkit-3d.js';
import { arcLength, along } from './map.js';
import { SEAT_STYLES, BUILD } from './palette.js';

const { rgba, mix } = P2;
export const CELL = 1.68;        // world units of track one atlas cell covers (every tie pattern repeats on it)
export const HALF = 0.72;        // half the ribbon's width
const PX = 92;                   // atlas px per world unit
const CW = Math.round(CELL * PX), RH = Math.round(HALF * 2 * PX), PADX = 10, PADY = 4;

/** one cell of a seat's track: bed, ties in its pattern, the two rails in its ink, plates (cell coords: x along, y across) */
function drawTieCell(g, seat, x0, y0) {
  const ink = seat.ink, tie = mix('#4a3122', ink, 0.62), cy = y0 + RH / 2, U = PX;
  const put = (d, half, w, col) => { g.fillStyle = col; g.fillRect(x0 + d * U - w * U / 2, cy - half * U, w * U, half * 2 * U); };
  g.fillStyle = rgba('#8a6a48', 0.2); g.fillRect(x0, cy - 0.46 * U, CW, 0.92 * U);
  const T = rgba(tie, 0.88);
  if (seat.ties === 'paired') for (const d of [0.3, 0.5, 1.14, 1.34]) put(d, 0.36, 0.11, T);
  else if (seat.ties === 'spiked') [0.21, 0.63, 1.05, 1.47].forEach((d, i) => put(d, i === 0 ? 0.5 : 0.33, i === 0 ? 0.15 : 0.1, T));
  else if (seat.ties === 'triple') for (const d of [0.22, 0.38, 0.54, 1.06, 1.22, 1.38]) put(d, 0.34, 0.08, T);
  else if (seat.ties === 'ladder') for (const d of [0.21, 0.63, 1.05, 1.47]) put(d, 0.4, 0.1, T);
  else if (seat.ties === 'chevron') for (const [d, s] of [[0.28, 1], [0.7, -1], [1.12, 1], [1.54, -1]]) {
    g.save(); g.translate(x0 + d * U, cy); g.rotate(s * 0.42); g.fillStyle = T; g.fillRect(-0.05 * U, -0.38 * U, 0.1 * U, 0.76 * U); g.restore();
  }
  else for (const [d, l] of [[0.21, 0.52], [0.63, 0.3], [1.05, 0.52], [1.47, 0.3]]) put(d, l, 0.11, T);   // long
  for (const s of [-1, 1]) { g.fillStyle = rgba(ink, 0.96); g.fillRect(x0, cy + s * 0.17 * U - 0.05 * U, CW, 0.1 * U); }
  const plate = (d) => { g.fillStyle = rgba('#efe3c6', 0.85); g.beginPath(); const r = 0.12 * U, x = x0 + d * U; g.moveTo(x, cy - r); g.lineTo(x + r, cy); g.lineTo(x, cy + r); g.lineTo(x - r, cy); g.closePath(); g.fill(); };
  if (seat.ties === 'spiked') plate(0.21);
  if (seat.ties === 'ladder') for (const d of [0.21, 0.63, 1.05, 1.47]) { g.fillStyle = rgba('#efe3c6', 0.85); g.beginPath(); g.arc(x0 + d * U, cy, 0.06 * U, 0, 7); g.fill(); }
}

/** the overlay atlas: rows of cells, then sprites; rects are { u0, u1, v0, v1 } */
export function makeOverlayAtlas(renderer) {
  const W = 512, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rows = {}, rect = (x, y, w, h) => ({ u0: x / W, u1: (x + w) / W, v0: 1 - (y + h) / H, v1: 1 - y / H });
  const cellRow = (name, col, row, draw) => {
    const x = col * 256 + PADX, y = row * (RH + 2 * PADY) + PADY;
    for (const k of [-1, 0, 1]) { g.save(); g.beginPath(); g.rect(x - PADX, y, CW + 2 * PADX, RH); g.clip(); draw(x + k * CW, y); g.restore(); }   // wrap into the padding: no seam between cells
    rows[name] = rect(x, y, CW, RH);
  };
  SEAT_STYLES.forEach((seat, i) => cellRow(`seat${i}`, 0, i, (x, y) => drawTieCell(g, seat, x, y)));
  // winter closure: a blue-grey cross hatch with snow ticks over the line
  cellRow('hatch', 0, 6, (x, y) => {
    g.fillStyle = 'rgba(236,240,246,0.55)'; g.fillRect(x, y + RH * 0.12, CW, RH * 0.76);
    g.strokeStyle = 'rgba(70,92,128,0.75)'; g.lineWidth = 3;
    for (let d = -RH; d < CW + RH; d += 14) { g.beginPath(); g.moveTo(x + d, y + RH * 0.14); g.lineTo(x + d + RH * 0.72, y + RH * 0.86); g.moveTo(x + d + RH * 0.72, y + RH * 0.14); g.lineTo(x + d, y + RH * 0.86); g.stroke(); }
  });
  // legal-target highlight: inked dashes either side of the line
  cellRow('dash', 1, 0, (x, y) => {
    g.fillStyle = rgba(BUILD.ink, 0.92);
    for (const s of [0.16, 0.84]) for (let d = 0; d < CW; d += CW / 4) g.fillRect(x + d + 4, y + RH * s - 3, CW / 4 - 14, 6);
  });
  // the pencil of a draft: a soft graphite band with a hard centre line
  cellRow('pencil', 1, 1, (x, y) => {
    g.fillStyle = 'rgba(90,86,78,0.16)'; g.fillRect(x, y + RH * 0.28, CW, RH * 0.44);
    g.fillStyle = 'rgba(70,66,60,0.85)'; for (let d = 0; d < CW; d += CW / 3) g.fillRect(x + d + 3, y + RH / 2 - 2.5, CW / 3 - 12, 5);
    g.strokeStyle = 'rgba(70,66,60,0.5)'; g.lineWidth = 2; for (let d = 10; d < CW; d += CW / 6) { g.beginPath(); g.moveTo(x + d, y + RH * 0.3); g.lineTo(x + d + 5, y + RH * 0.7); g.stroke(); }
  });
  // sprites: a dashed inked ring (legal node), a pencil ring (draft develop)
  const ring = (cx, cy, r, color, dash, lw) => { g.save(); g.strokeStyle = color; g.lineWidth = lw; g.setLineDash(dash); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.restore(); };
  ring(384, 520, 104, rgba(BUILD.ink, 0.95), [20, 12], 9); ring(384, 520, 88, rgba(BUILD.ink, 0.35), [], 3);
  rows.ring = rect(272, 408, 224, 224);
  ring(384, 780, 104, 'rgba(70,66,60,0.8)', [26, 10], 7); ring(384, 780, 92, 'rgba(90,86,78,0.25)', [], 12);
  rows.pencilRing = rect(272, 668, 224, 224);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return { canvas: c, texture: tex, rows };
}

export function overlayMaterial(map, order = 0) {
  const m = paperMaterial({ map });
  m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2 - order; m.polygonOffsetUnits = -2 - order;
  return m;
}

/** a layer of ribbons and sprites lying on the page; rebuild with begin() ... end() */
export class Ribbons {
  constructor(scene, material, { y = 0.012, order = 1, name = 'ribbons' } = {}) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.receiveShadow = true; this.mesh.castShadow = false; this.mesh.renderOrder = order; this.mesh.name = name; this.mesh.frustumCulled = false;
    this.y = y; scene.add(this.mesh); this.begin(); this.end();
  }
  begin() { this.pos = []; this.uv = []; this.quads = 0; return this; }
  /** a ribbon along pts from d0 to d1 (default whole), mapped cell by cell onto rect; returns its quad range */
  strip(pts, rc, { d0 = 0, d1 = null, half = HALF, cell = CELL } = {}) {
    const S = arcLength(pts), L = d1 ?? S.at(-1), start = this.quads, y = this.y;
    const cuts = new Set([d0, L]);
    for (let d = Math.ceil(d0 / cell) * cell; d < L; d += cell) cuts.add(d);
    for (const s of S) if (s > d0 && s < L) cuts.add(s);
    for (let d = d0; d < L; d += 0.5) cuts.add(d);
    const ds = [...cuts].sort((a, b) => a - b);
    const at = (d) => { const p = along(pts, S, d), n = Math.hypot(p.dx, p.dz) || 1; return [p.x, p.z, -p.dz / n * half, p.dx / n * half]; };
    for (let i = 1; i < ds.length; i++) {
      const a = ds[i - 1], b = ds[i]; if (b - a < 1e-4) continue;
      const ci = Math.floor((a + 1e-6) / cell), ua = (a - ci * cell) / cell, ub = Math.min(1, (b - ci * cell) / cell);
      const [ax, az, anx, anz] = at(a), [bx, bz, bnx, bnz] = at(b);
      const u0 = rc.u0 + (rc.u1 - rc.u0) * ua, u1 = rc.u0 + (rc.u1 - rc.u0) * ub;
      this.pos.push(ax - anx, y, az - anz, ax + anx, y, az + anz, bx - bnx, y, bz - bnz, ax + anx, y, az + anz, bx + bnx, y, bz + bnz, bx - bnx, y, bz - bnz);
      this.uv.push(u0, rc.v0, u0, rc.v1, u1, rc.v0, u0, rc.v1, u1, rc.v1, u1, rc.v0);
      this.quads++;
    }
    return { start, count: this.quads - start };
  }
  /** a square sprite lying on the page at (x, z) */
  sprite(x, z, size, rc, yaw = 0) {
    const c = Math.cos(yaw) * size / 2, s = Math.sin(yaw) * size / 2, y = this.y + 0.002;
    const P = [[-c + s, -s - c], [c + s, s - c], [c - s, s + c], [-c - s, -s + c]].map(([dx, dz]) => [x + dx, z + dz]);
    const [p0, p1, p2, p3] = P;
    this.pos.push(p0[0], y, p0[1], p3[0], y, p3[1], p1[0], y, p1[1], p3[0], y, p3[1], p2[0], y, p2[1], p1[0], y, p1[1]);
    this.uv.push(rc.u0, rc.v1, rc.u0, rc.v0, rc.u1, rc.v1, rc.u0, rc.v0, rc.u1, rc.v0, rc.u1, rc.v1);
    this.quads++;
  }
  end() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    const n = new Float32Array(this.pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
    this.mesh.visible = this.quads > 0;
    return this;
  }
  /** show only quads [0, n) (a ribbon inking along its length) */
  reveal(n) { this.mesh.geometry.setDrawRange(0, Math.max(0, Math.round(n)) * 6); }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); }
}

/** the sketch layer's own small atlas: the pencil row plus printed cost labels, redrawn per sketch */
export function makeSketchAtlas(labels) {
  const W = 1024, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rect = (x, y, w, h) => ({ u0: x / W, u1: (x + w) / W, v0: 1 - (y + h) / H, v1: 1 - y / H });
  // the pencil band (copy of the overlay's pencil cell, at the same scale)
  const x = PADX, y = PADY;
  for (const k of [-1, 0, 1]) {
    g.save(); g.beginPath(); g.rect(x - PADX, y, CW + 2 * PADX, RH); g.clip();
    const xx = x + k * CW;
    g.fillStyle = 'rgba(90,86,78,0.3)'; g.fillRect(xx, y + RH * 0.24, CW, RH * 0.52);
    g.fillStyle = 'rgba(52,48,42,0.95)'; for (let d = 0; d < CW; d += CW / 3) g.fillRect(xx + d + 3, y + RH / 2 - 5, CW / 3 - 12, 10);
    g.strokeStyle = 'rgba(62,58,52,0.55)'; g.lineWidth = 2.5; for (let d = 10; d < CW; d += CW / 6) { g.beginPath(); g.moveTo(xx + d, y + RH * 0.28); g.lineTo(xx + d + 6, y + RH * 0.72); g.stroke(); }
    g.restore();
  }
  // a pencil ring (a draft develop), below the band
  g.save(); g.strokeStyle = 'rgba(62,58,52,0.85)'; g.lineWidth = 5; g.setLineDash([16, 7]); g.beginPath(); g.arc(70, 198, 50, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]); g.strokeStyle = 'rgba(90,86,78,0.28)'; g.lineWidth = 9; g.beginPath(); g.arc(70, 198, 43, 0, Math.PI * 2); g.stroke(); g.restore();
  const rows = { pencil: rect(x, y, CW, RH), ring: rect(14, 142, 112, 112), labels: [] };
  // labels: pencil-hand cost notes on a torn paper slip
  let lx = 200, ly = 6;
  for (const text of labels) {
    g.font = 'italic 600 40px Georgia, serif';
    const w = Math.ceil(g.measureText(text).width) + 36, h = 58;
    if (lx + w > W - 4) { lx = 200; ly += h + 8; }
    g.fillStyle = 'rgba(244,236,214,0.92)';
    g.beginPath(); g.moveTo(lx + 4, ly + 3); for (let k = 0; k <= 10; k++) g.lineTo(lx + 4 + (w - 8) * k / 10, ly + 2 + (k % 2) * 2); g.lineTo(lx + w - 2, ly + h - 4); for (let k = 10; k >= 0; k--) g.lineTo(lx + 4 + (w - 8) * k / 10, ly + h - 3 - (k % 2) * 2); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(74,49,34,0.35)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = 'rgba(52,46,40,0.95)'; g.textBaseline = 'middle'; g.fillText(text, lx + 18, ly + h / 2 + 1);
    rows.labels.push({ ...rect(lx, ly, w, h), aspect: w / h });
    lx += w + 8;
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { texture: tex, rows };
}

/** a label quad lying on the page, facing the camera's way (its top toward -z) */
export function labelQuad(rib, x, z, h, rc) {
  const w = h * rc.aspect, y = rib.y + 0.004;
  const p = [[x - w / 2, z - h / 2], [x + w / 2, z - h / 2], [x + w / 2, z + h / 2], [x - w / 2, z + h / 2]];
  rib.pos.push(p[0][0], y, p[0][1], p[3][0], y, p[3][1], p[1][0], y, p[1][1], p[3][0], y, p[3][1], p[2][0], y, p[2][1], p[1][0], y, p[1][1]);
  rib.uv.push(rc.u0, rc.v1, rc.u0, rc.v0, rc.u1, rc.v1, rc.u0, rc.v0, rc.u1, rc.v0, rc.u1, rc.v1);
  rib.quads++;
}
