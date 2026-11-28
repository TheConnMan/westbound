// Westbound board: bake standing cards into atlas pages and merged meshes (from the look mock's bake.js).
//
// Every kit card carries its own print texture and three material groups (face, side, back), so a board of a few
// hundred cards would cost thousands of draw calls. Once cards stand still we repack their prints into atlas pages,
// rewrite their UVs, move the per-card tint into vertex colours, and draw them as one mesh per (page, chunk) with one
// paper material: two calls (main and shadow) per visible mesh. Chunks are spatial, so the camera culls what it does
// not see. The source cards are dropped (scenery) or kept hidden (state pieces that may rise again).
import * as THREE from 'three';
import { paperMaterial } from 'papercraft/lib/paperkit-3d.js';

const WHITE = 8;   // px: a white cell for plain-coloured sides (their colour goes in the vertex colours)

/**
 * bake(roots, { paper, maxSize, chunk, scene, glow }) -> { meshes, stats, dispose }.
 * roots: standing Object3Ds. chunk(x, z) -> a key: roots in one chunk share meshes (default: one chunk).
 */
export function bake(roots, { paper, maxSize = 4096, pad = 3, glowColor = '#ffc45a', glow = 0.35, scene, chunk = null, name = 'baked' } = {}) {
  const t0 = performance.now();
  const parts = [];
  for (const r of roots) {
    r.updateMatrixWorld(true);
    const key = chunk ? chunk(r.userData.at?.[0] ?? r.position.x, r.userData.at?.[1] ?? r.position.z) : 0;
    r.traverse((o) => {
      if (!o.isMesh || !Array.isArray(o.material) || !o.geometry?.groups?.length) return;
      for (let a = o; a && a !== r.parent; a = a.parent) if (a.visible === false && a !== r) return;
      parts.push({ o, key });
    });
  }
  const cells = new Map();
  const isPrint = (m) => m && m.map && m.map.image && m.map.wrapS !== THREE.RepeatWrapping;
  for (const { o } of parts) for (const m of o.material) if (isPrint(m) && !cells.has(m.map.image)) cells.set(m.map.image, { img: m.map.image, glow: m.emissiveMap?.image || null });
  // shelf-pack into pages, tallest first; a print bigger than a page is drawn scaled into it
  const list = [...cells.values()].sort((a, b) => b.img.height - a.img.height);
  const pages = [];
  const newPage = () => { const p = { x: pad + WHITE + pad, y: pad, rowH: WHITE, cells: [], glow: false }; pages.push(p); return p; };
  let page = newPage();
  for (const c of list) {
    const k = Math.min(1, (maxSize - 2 * pad) / c.img.width, (maxSize - 2 * pad) / c.img.height);
    c.w = Math.floor(c.img.width * k); c.h = Math.floor(c.img.height * k);
    if (page.x + c.w + pad > maxSize) { page.x = pad; page.y += page.rowH + 2 * pad; page.rowH = 0; }
    if (page.y + c.h + pad > maxSize) page = newPage();
    c.page = page; c.x = page.x; c.y = page.y; page.cells.push(c); if (c.glow) page.glow = true;
    page.x += c.w + 2 * pad; page.rowH = Math.max(page.rowH, c.h);
  }
  const ring = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const p of pages) {
    const used = p.y + p.rowH + pad;
    p.W = maxSize; p.H = Math.min(maxSize, 2 ** Math.ceil(Math.log2(Math.max(64, used))));
    const cv = document.createElement('canvas'); cv.width = p.W; cv.height = p.H;
    const g = cv.getContext('2d');
    g.fillStyle = '#d9c8a8'; g.fillRect(0, 0, p.W, p.H);
    g.fillStyle = '#ffffff'; g.fillRect(pad, pad, WHITE, WHITE);
    for (const c of p.cells) {
      for (let d = pad; d >= 1; d--) for (const [dx, dy] of ring) g.drawImage(c.img, c.x + dx * d, c.y + dy * d, c.w, c.h);
      g.drawImage(c.img, c.x, c.y, c.w, c.h);
    }
    p.canvas = cv;
    if (p.glow) {
      const ge = document.createElement('canvas'); ge.width = p.W; ge.height = p.H;
      const eg = ge.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, p.W, p.H);
      for (const c of p.cells) if (c.glow) eg.drawImage(c.glow, c.x, c.y, c.w, c.h);
      p.glowCanvas = ge;
    }
  }
  // geometry: one buffer set per (page, chunk)
  const acc = new Map();
  const bucket = (pg, key) => { const k = `${pages.indexOf(pg)}|${key}`; if (!acc.has(k)) acc.set(k, { page: pg, key, pos: [], nrm: [], uv: [], uv1: [], col: [] }); return acc.get(k); };
  const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3(), _uv = new THREE.Vector2();
  let tris = 0;
  for (const { o, key } of parts) {
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv;
    _nm.getNormalMatrix(o.matrixWorld);
    const flip = o.matrixWorld.determinant() < 0;
    const faceMat = o.material.find(isPrint);
    const home = faceMat ? cells.get(faceMat.map.image).page : pages[0];
    for (const gr of geo.groups) {
      const m = o.material[gr.materialIndex];
      if (!m || m.visible === false) continue;
      const cell = isPrint(m) ? cells.get(m.map.image) : null, pg = cell ? cell.page : home, A = bucket(pg, key);
      const mt = cell ? m.map.matrix : null;
      if (mt) m.map.updateMatrix();
      const col = m.color;
      for (let i0 = gr.start; i0 < gr.start + gr.count; i0 += 3) for (let q = 0; q < 3; q++) {
        const i = i0 + (flip ? 2 - q : q);   // a mirrored card (scale.x < 0) keeps its faces facing out
        _p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); A.pos.push(_p.x, _p.y, _p.z);
        _n.fromBufferAttribute(N, i).applyMatrix3(_nm); if (!(_n.lengthSq() > 1e-12)) _n.set(0, 1, 0); _n.normalize(); A.nrm.push(_n.x, _n.y, _n.z);   // a degenerate normal would light as NaN (a white speck through the lens)
        const u = UV ? UV.getX(i) : 0, v = UV ? UV.getY(i) : 0;
        A.uv1.push(u, v);
        if (cell) {
          _uv.set(u, v).applyMatrix3(mt);
          const tx = Math.min(1, Math.max(0, _uv.x)), ty = Math.min(1, Math.max(0, _uv.y));
          A.uv.push((cell.x + tx * cell.w) / pg.W, 1 - (cell.y + (1 - ty) * cell.h) / pg.H);
        } else {
          A.uv.push((pad + WHITE / 2) / pg.W, 1 - (pad + WHITE / 2) / pg.H);
        }
        A.col.push(col.r, col.g, col.b);
      }
      tris += gr.count / 3;
    }
    if (geo !== o.geometry) geo.dispose();
  }
  const mats = pages.map((p) => {
    const tex = new THREE.CanvasTexture(p.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = paper.map.anisotropy;
    const nrm = paper.normalMap.clone(); nrm.channel = 1; nrm.needsUpdate = true;
    const mat = paperMaterial({ map: tex, normalMap: nrm, normalScale: 0.6, vertexColors: true, ...(p.glowCanvas ? { emissive: glowColor, emissiveIntensity: glow } : {}) });
    if (p.glowCanvas) { const e = new THREE.CanvasTexture(p.glowCanvas); e.colorSpace = THREE.SRGBColorSpace; mat.emissiveMap = e; }
    p.canvas = null; p.glowCanvas = null;
    return mat;
  });
  const meshes = [];
  for (const A of acc.values()) {
    if (!A.pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(A.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(A.uv1, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, mats[pages.indexOf(A.page)]);
    mesh.castShadow = mesh.receiveShadow = true; mesh.name = `${name}-${pages.indexOf(A.page)}-${A.key}`;
    scene?.add(mesh); meshes.push(mesh);
  }
  for (const r of roots) r.visible = false;
  const stats = { cards: parts.length, prints: cells.size, pages: pages.map((p) => `${p.W}x${p.H}`), meshes: meshes.length, tris: Math.round(tris), ms: Math.round(performance.now() - t0) };
  return {
    meshes, stats, roots,
    dispose() {
      for (const m of meshes) { m.parent?.remove(m); m.geometry.dispose(); }
      for (const mat of mats) { mat.map?.dispose(); mat.emissiveMap?.dispose(); mat.normalMap?.dispose(); mat.dispose(); }
    },
  };
}

/** free the prints of cards that will never be shown again (scenery once baked) */
export function disposeCards(roots) {
  const seen = new Set();
  for (const r of roots) r.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of [].concat(o.material)) {
      if (!m || seen.has(m)) continue; seen.add(m);
      if (m.map && m.map.wrapS !== THREE.RepeatWrapping) m.map.dispose();   // never the shared paper textures
      m.emissiveMap?.dispose(); m.dispose();
    }
  });
}
