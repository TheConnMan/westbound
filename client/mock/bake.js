// Westbound mock: bake settled pop-up cards into one atlas and one merged mesh per atlas page.
//
// Every kit card carries its own print texture and three material groups (face, side, back), so a board of ~200
// cards costs ~1,200 draw calls (main pass plus shadow pass). A turn-based board is still almost all the time, so once
// the static cards stand we repack their prints into one atlas canvas, rewrite their UVs into it, move the per-card
// tint into vertex colours, and draw the whole static board as one mesh with one paper material: two calls (main and
// shadow) per atlas page. The cards' own groups stay in the scene, hidden, so a piece can be unbaked to animate.
import * as THREE from 'three';
import { paperMaterial } from 'papercraft/lib/paperkit-3d.js';

const WHITE = 8;   // px: a white cell for plain-coloured sides (their colour goes in the vertex colours)

/**
 * bake(roots, { paper, maxSize, glowColor }) -> { meshes, stats, setGlow, dispose }.
 * roots: Object3Ds (hinge groups) standing at rest. Only meshes with an array material whose face has a map are baked.
 */
export function bake(roots, { paper, maxSize = 4096, pad = 3, glowColor = '#ffc45a', glow = 0.35, scene } = {}) {
  const t0 = performance.now();
  const parts = [];
  for (const r of roots) {
    r.updateMatrixWorld(true);
    r.traverse((o) => {
      if (!o.isMesh || !Array.isArray(o.material) || !o.geometry?.groups?.length) return;
      for (let a = o; a; a = a.parent) if (a.visible === false) return;
      parts.push(o);
    });
  }
  // the distinct print canvases (a print stamped on many cards packs once)
  const cells = new Map();
  const isPrint = (m) => m && m.map && m.map.image && m.map.wrapS !== THREE.RepeatWrapping;
  for (const o of parts) for (const m of o.material) if (isPrint(m) && !cells.has(m.map.image)) cells.set(m.map.image, { img: m.map.image, glow: m.emissiveMap?.image || null });
  // shelf-pack into pages, tallest first
  const list = [...cells.values()].sort((a, b) => b.img.height - a.img.height);
  const pages = [];
  const newPage = () => { const p = { x: pad + WHITE + pad, y: pad, rowH: WHITE, cells: [], glow: false }; pages.push(p); return p; };
  let page = newPage();
  for (const c of list) {
    const w = c.img.width, h = c.img.height;
    if (w + 2 * pad > maxSize || h + 2 * pad > maxSize) throw new Error(`bake: print ${w}x${h} larger than the atlas`);
    if (page.x + w + pad > maxSize) { page.x = pad; page.y += page.rowH + 2 * pad; page.rowH = 0; }
    if (page.y + h + pad > maxSize) page = newPage();
    c.page = page; c.x = page.x; c.y = page.y; page.cells.push(c); if (c.glow) page.glow = true;
    page.x += w + 2 * pad; page.rowH = Math.max(page.rowH, h);
  }
  // draw the pages (sized to what they hold, power of two), each print with a ring of bleed so mips never fringe
  const ring = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const p of pages) {
    const used = p.y + p.rowH + pad;
    p.W = maxSize; p.H = Math.min(maxSize, 2 ** Math.ceil(Math.log2(Math.max(64, used))));
    const cv = document.createElement('canvas'); cv.width = p.W; cv.height = p.H;
    const g = cv.getContext('2d');
    g.fillStyle = '#d9c8a8'; g.fillRect(0, 0, p.W, p.H);
    g.fillStyle = '#ffffff'; g.fillRect(pad, pad, WHITE, WHITE);
    for (const c of p.cells) {
      for (let d = pad; d >= 1; d--) for (const [dx, dy] of ring) g.drawImage(c.img, c.x + dx * d, c.y + dy * d);
      g.drawImage(c.img, c.x, c.y);
    }
    p.canvas = cv;
    if (p.glow) {
      const ge = document.createElement('canvas'); ge.width = p.W; ge.height = p.H;
      const eg = ge.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, p.W, p.H);
      for (const c of p.cells) if (c.glow) eg.drawImage(c.glow, c.x, c.y);
      p.glowCanvas = ge;
    }
  }
  // geometry: one buffer set per page
  const acc = pages.map(() => ({ pos: [], nrm: [], uv: [], uv1: [], col: [] }));
  const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3(), _uv = new THREE.Vector2();
  let tris = 0;
  for (const o of parts) {
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv;
    _nm.getNormalMatrix(o.matrixWorld);
    const faceMat = o.material.find(isPrint);
    // a mesh's plain (side) groups ride on the page that holds its face print
    const home = faceMat ? cells.get(faceMat.map.image).page : pages[0];
    for (const gr of geo.groups) {
      const m = o.material[gr.materialIndex];
      if (!m || m.visible === false) continue;
      const cell = isPrint(m) ? cells.get(m.map.image) : null, pg = cell ? cell.page : home, A = acc[pages.indexOf(pg)];
      const mt = cell ? m.map.matrix : null;
      if (mt) m.map.updateMatrix();
      const col = m.color;   // linear working colour (three keeps material colours linear)
      for (let i = gr.start; i < gr.start + gr.count; i++) {
        _p.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); A.pos.push(_p.x, _p.y, _p.z);
        _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize(); A.nrm.push(_n.x, _n.y, _n.z);
        const u = UV ? UV.getX(i) : 0, v = UV ? UV.getY(i) : 0;
        A.uv1.push(u, v);
        if (cell) {
          _uv.set(u, v).applyMatrix3(mt);
          const tx = Math.min(1, Math.max(0, _uv.x)), ty = Math.min(1, Math.max(0, _uv.y));
          const w = cell.img.width, h = cell.img.height;
          A.uv.push((cell.x + tx * w) / pg.W, 1 - (cell.y + (1 - ty) * h) / pg.H);
        } else {
          A.uv.push((pad + WHITE / 2) / pg.W, 1 - (pad + WHITE / 2) / pg.H);
        }
        A.col.push(col.r, col.g, col.b);
      }
      tris += gr.count / 3;
    }
    if (geo !== o.geometry) geo.dispose();
  }
  const meshes = [], mats = [];
  pages.forEach((p, i) => {
    const A = acc[i];
    if (!A.pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(A.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(A.uv1, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
    g.computeBoundingSphere();
    const tex = new THREE.CanvasTexture(p.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = paper.map.anisotropy;
    const nrm = paper.normalMap.clone(); nrm.channel = 1; nrm.needsUpdate = true;
    const mat = paperMaterial({ map: tex, normalMap: nrm, normalScale: 0.6, vertexColors: true, ...(p.glowCanvas ? { emissive: glowColor, emissiveIntensity: glow } : {}) });
    if (p.glowCanvas) { const e = new THREE.CanvasTexture(p.glowCanvas); e.colorSpace = THREE.SRGBColorSpace; mat.emissiveMap = e; }
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = mesh.receiveShadow = true; mesh.name = `baked-${i}`;
    mesh.userData.setGlow = (v) => { if (mat.emissiveMap) mat.emissiveIntensity = v; };
    scene?.add(mesh); meshes.push(mesh); mats.push(mat);
  });
  for (const r of roots) r.visible = false;
  const stats = { cards: parts.length, prints: cells.size, pages: pages.map((p) => `${p.W}x${p.H}`), tris: Math.round(tris), ms: Math.round(performance.now() - t0) };
  return {
    meshes, stats, roots,
    setGlow: (v) => meshes.forEach((m) => m.userData.setGlow(v)),
    dispose() { for (const m of meshes) { m.parent?.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.emissiveMap?.dispose(); m.material.dispose(); } for (const r of roots) r.visible = true; },
  };
}
