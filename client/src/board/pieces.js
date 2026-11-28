// Westbound board: the pieces of this world, each a chunky cut outline and a layered print (procedural-art.md section
// 3), designed for the US West of 1865-1895. Started from the look mock's pieces (client/mock/pieces.js): stepped ranges with hachured facets and snow caps, mesas with strata,
// pine and cottonwood crosses, sagebrush, bison, a covered wagon, survey tents, false-front stores, cabins, a depot,
// a water tower, a stone viaduct, a timber trestle, seat pennants and a crew token. Prints read the season palette S.
import * as P2 from 'papercraft/lib/paperkit-2d.js';

const { shade, mix, rgba, roughen } = P2;
const D = P2.draw2;
const LIGHT = [-0.55, 0.83];   // the key comes from the left (west-south-west at golden hour)

// ---- ranges: a stepped sail of peaks ----------------------------------------------------------------------------
/** A range sail: w wide, h tall, n peaks. Returns { pts, peaks } in shape units (base on y = 0). */
export function rangeOutline(r, w, h, n) {
  const peaks = [], pts = [[-w / 2, 0], [-w / 2, h * (0.12 + r() * 0.1)]];
  const step = w / n;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + step * (i + 0.5) + (r() - 0.5) * step * 0.3, ph = h * (i === Math.floor(n / 2) ? 0.92 + r() * 0.08 : 0.52 + r() * 0.42);
    const vl = h * (0.3 + r() * 0.2);
    // a shoulder, the summit (a small flat top: chunky, never a needle), the far shoulder, then the saddle
    pts.push([cx - step * 0.34, ph * (0.6 + r() * 0.15)]);
    pts.push([cx - step * 0.07, ph]); pts.push([cx + step * 0.06, ph * (0.985 - r() * 0.03)]);
    pts.push([cx + step * 0.3, ph * (0.66 + r() * 0.12)]);
    if (i < n - 1) pts.push([cx + step * 0.5, vl]);
    peaks.push({ x: cx, y: ph, w: step });
  }
  pts.push([w / 2, h * (0.1 + r() * 0.1)]); pts.push([w / 2, 0]);
  return { pts: roughen(pts, r, { amp: h * 0.008, step: h * 0.03 }), peaks };
}

export function paintRange(S, peaks, { row = 0, snow = 1, seed = 1 } = {}) {
  // row 0 = the back sail (darkest, tallest); nearer rows step lighter by ~12 %
  const base = [S.slate, S.slateMid, S.slateLight, mix(S.slateLight, S.foot, 0.35)][Math.min(3, row)];
  return (P) => {
    const r = P2.rng(seed), { box } = P, h = box.h;
    P.gradient(shade(base, 0.08), shade(base, -0.08), 0.5);
    P.felt(0.5);
    // shaded facets: the side of every peak away from the key, as one layer of cut wedges
    P.layer((g) => {
      for (const pk of peaks) {
        g.beginPath(); g.moveTo(pk.x + pk.w * 0.02, pk.y); g.lineTo(pk.x + pk.w * 0.5, pk.y * 0.25);
        g.lineTo(pk.x + pk.w * 0.5, -0.1); g.lineTo(pk.x + pk.w * 0.1, -0.1); g.lineTo(pk.x - pk.w * 0.06, pk.y * 0.5); g.closePath(); g.fill();
      }
    }, shade(base, -0.2), { shadow: 0.6, lip: 0.4 });
    // a paler lit facet on the key side of the tallest peaks
    P.layer((g) => {
      for (const pk of peaks) {
        g.beginPath(); g.moveTo(pk.x - pk.w * 0.07, pk.y * 0.97); g.lineTo(pk.x - pk.w * 0.3, pk.y * 0.62); g.lineTo(pk.x - pk.w * 0.18, pk.y * 0.42);
        g.lineTo(pk.x - pk.w * 0.04, pk.y * 0.7); g.closePath(); g.fill();
      }
    }, shade(base, 0.16), { shadow: 0.4 });
    // snow caps with a scalloped lower edge; the season sets how far down they reach
    const line = 1 - (1 - S.snowLine) * snow;
    if (snow > 0 && line < 0.97) P.layer((g) => {
      for (const pk of peaks) {
        const y0 = pk.y * line, top = pk.y + 0.3, half = pk.w * 0.5 * (pk.y - y0) / pk.y * 1.15;
        g.beginPath(); g.moveTo(pk.x - half * 1.05, y0);
        const n = 5;
        for (let i = 0; i <= n; i++) { const x = pk.x - half + (2 * half) * i / n; g.lineTo(x, y0 + (i % 2 ? -1 : 1) * pk.y * 0.04 * (0.6 + r() * 0.8)); }
        g.lineTo(pk.x + half * 0.2, top); g.lineTo(pk.x - half * 0.2, top); g.closePath(); g.fill();
      }
    }, S.snow, { rim: 0.5, shadow: 0.8 });
    // foothill band at the foot, then a row of pines in it
    const band = [];
    for (let x = box.x0 - 0.2; x <= box.x1 + 0.2; x += 0.35) band.push([x, h * 0.14 + Math.sin(x * 0.9 + seed) * h * 0.035 + r() * h * 0.02]);
    P.layer([[box.x0 - 1, -0.1], ...band, [box.x1 + 1, -0.1]], row >= 2 ? shade(S.foot, 0.05) : S.foot, { shadow: 0.7, rim: 0.3 });
    P.layer((g) => {
      for (let x = box.x0 + 0.3; x < box.x1 - 0.2; x += 0.42 + r() * 0.35) {
        if (r() < 0.3) continue;
        const y = h * 0.1 + r() * h * 0.05, s = 0.32 + r() * 0.2;
        g.beginPath(); g.moveTo(x - s * 0.42, y); g.lineTo(x, y + s * 1.5); g.lineTo(x + s * 0.42, y); g.closePath(); g.fill();
      }
    }, S.pineDark, { shadow: 0.6, lip: 0.6 });
    // hachures: the surveyor's way of drawing relief, short strokes falling from each ridge
    P.draw((g) => {
      g.strokeStyle = rgba(S.ink, 0.28); g.lineWidth = 0.05; g.lineCap = 'round';
      for (const pk of peaks) for (let i = 0; i < 9; i++) {
        const t = (i + 0.5) / 9, x = pk.x + (t - 0.5) * pk.w * 0.8, top = pk.y * (1 - Math.abs(t - 0.5) * 1.1) - 0.15;
        if (top < h * 0.25) continue;
        g.beginPath(); g.moveTo(x, top); g.lineTo(x + (t - 0.5) * 0.3, top - h * 0.12); g.stroke();
      }
    });
    P.innerShade(S.ink, { alpha: 0.25, blurPx: 12, dx: -0.01, dy: -0.02 });
  };
}

// ---- foothills: a low rolling sail in front of a range, warm where the slate is cold ------------------------------
export function foothillOutline(r, w, h) {
  const pts = [[-w / 2, 0]];
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += w / 40) pts.push([x, h * (0.55 + 0.3 * Math.sin(x * 0.55 + r() * 0.2) + 0.15 * Math.sin(x * 1.3 + 2))]);
  pts.push([w / 2, 0]);
  return roughen(pts, r, { amp: h * 0.02, step: h * 0.08 });
}
export function paintFoothill(S, seed) {
  return (P) => {
    const r = P2.rng(seed), { box } = P, h = box.h;
    P.gradient(shade(S.foot, 0.12), shade(S.foot, -0.06), 0.4); P.felt(0.5);
    P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 1, -0.1); for (let x = box.x0; x <= box.x1; x += 0.4) g.lineTo(x, h * (0.32 + 0.12 * Math.sin(x * 0.8 + seed))); g.lineTo(box.x1 + 1, -0.1); g.closePath(); g.fill(); }, shade(S.sage, -0.04), { shadow: 0.7, lip: 0.6 });
    P.layer((g) => { for (let x = box.x0 + 0.4; x < box.x1 - 0.3; x += 0.6 + r() * 0.9) { if (r() < 0.35) continue; const y = h * (0.15 + r() * 0.2); D.ell(g, x, y, 0.22 + r() * 0.12, 0.16); } }, S.leaf[r() < 0.5 ? 0 : 1], { shadow: 0.7, lip: 0.6 });
    P.draw((g) => { g.strokeStyle = rgba(S.ink, 0.2); g.lineWidth = 0.04; for (let x = box.x0 + 0.3; x < box.x1; x += 0.5) { g.beginPath(); g.moveTo(x, h * 0.75); g.lineTo(x + 0.1, h * 0.55); g.stroke(); } });
    P.innerShade(S.ink, { alpha: 0.2, blurPx: 8 });
  };
}

// ---- haystack ----------------------------------------------------------------------------------------------------
export function haystackPiece(S, seed) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink(S.bare ? '#d9d2c0' : '#d8b25a'); g.beginPath(); g.moveTo(-0.6, 0); g.bezierCurveTo(-0.62, 0.9, 0.62, 0.9, 0.6, 0); g.closePath(); g.fill();
    g.fillStyle = ink(S.bare ? '#f4f4f2' : '#e6c977'); g.beginPath(); g.moveTo(-0.42, 0.42); g.bezierCurveTo(-0.4, 0.82, 0.4, 0.82, 0.42, 0.42); g.closePath(); g.fill();
    g.fillStyle = ink('#8a6a3a', 'print'); for (let i = 0; i < 6; i++) D.rect(g, -0.45 + i * 0.17, 0.12 + (i % 2) * 0.12, 0.05, 0.22);
  }, { w: 1.4, h: 0.9 });
}

// ---- butte / mesa ------------------------------------------------------------------------------------------------
export function butteOutline(r, w, h) {
  const top = w * (0.38 + r() * 0.15), cap = h * 0.14;
  return roughen([[-w / 2, 0], [-w * 0.36, h * 0.3], [-top / 2 - 0.15, h - cap], [-top / 2, h], [top / 2, h], [top / 2 + 0.12, h - cap], [w * 0.38, h * 0.32], [w / 2, 0]], r, { amp: h * 0.012, step: h * 0.04 });
}
export function paintButte(S, seed) {
  return (P) => {
    const r = P2.rng(seed), { box } = P, h = box.h;
    P.gradient(shade(S.rust, 0.1), shade(S.rust, -0.1), 0.6); P.felt(0.5);
    const bands = [[0.82, shade(S.rose, 0.05)], [0.62, shade(S.rust, -0.12)], [0.46, mix(S.rose, S.paint, 0.4)], [0.3, shade(S.rust, 0.06)]];
    for (const [y, c] of bands) P.layer((g) => { g.beginPath(); g.moveTo(box.x0 - 1, y * h); for (let x = box.x0; x <= box.x1 + 0.3; x += 0.3) g.lineTo(x, y * h + Math.sin(x * 2 + seed) * 0.04 + r() * 0.03); g.lineTo(box.x1 + 1, (y - 0.1) * h); g.lineTo(box.x0 - 1, (y - 0.1) * h); g.closePath(); g.fill(); }, c, { shadow: 0.6, lip: 0.6 });
    // the shaded flank and talus at the foot
    P.layer([[box.x1 * 0.15, h], [box.x1 + 0.2, h], [box.x1 + 0.4, 0], [box.x1 * 0.4, 0]], rgba(shade(S.rust, -0.35), 0.55), { shadow: 0, lip: 0 });
    P.layer((g) => { for (let i = 0; i < 9; i++) { const x = box.x0 + 0.3 + r() * (box.w - 0.6); D.ell(g, x, 0.08, 0.18 + r() * 0.2, 0.12 + r() * 0.1); } }, shade(S.sage, -0.05), { shadow: 0.6 });
    P.innerShade(S.ink, { alpha: 0.22, blurPx: 10 });
  };
}

// ---- outcrop (a V-fold ridge of rock at the passes) -------------------------------------------------------------
export function outcropOutline(r, w, h) {
  return roughen([[-w / 2, 0], [-w * 0.42, h * 0.55], [-w * 0.15, h * 0.92], [w * 0.02, h], [w * 0.28, h * 0.7], [w * 0.46, h * 0.38], [w / 2, 0]], r, { amp: h * 0.02, step: h * 0.05 });
}
export function paintOutcrop(S, seed) {
  return (P) => {
    const r = P2.rng(seed), { box } = P, h = box.h, rock = mix(S.stoneDark, S.rust, 0.35);
    P.gradient(shade(rock, 0.12), shade(rock, -0.1), 0.6); P.felt(0.5);
    P.layer([[0.05, h * 0.98], [box.x1, 0], [0.2, 0]], shade(rock, -0.2), { shadow: 0.5, lip: 0.3 });
    P.layer([[-0.1, h * 0.95], [box.x0 + 0.15, h * 0.5], [box.x0 * 0.5, h * 0.35]], shade(rock, 0.18), { shadow: 0.4 });
    P.marks('dot', { color: shade(rock, -0.4), alpha: 0.4, size: 0.05 });
    P.layer((g) => { for (let i = 0; i < 4; i++) D.ell(g, box.x0 + r() * box.w, 0.1, 0.25, 0.14); }, S.pineSnow ? S.snow : S.sage, { shadow: 0.6 });
  };
}

// ---- pine (crossed) ----------------------------------------------------------------------------------------------
export function pineOutline(r, h) {
  const w = h * (0.48 + r() * 0.1), tiers = 4, pts = [[-0.07 * h, 0], [0.07 * h, 0], [0.07 * h, h * 0.12]];
  const right = [], left = [];
  for (let i = 0; i < tiers; i++) {
    const y0 = h * (0.12 + i * 0.2), ww = w / 2 * (1 - i * 0.2);
    right.push([ww, y0], [ww * 0.45, y0 + h * 0.16]);
    left.unshift([-ww * 0.45, y0 + h * 0.16], [-ww, y0]);
  }
  return [...pts, ...right, [0, h], ...left, [-0.07 * h, h * 0.12]];
}
export function paintPine(S, h, seed) {
  return (P) => {
    const r = P2.rng(seed), w = P.box.w;
    P.fill(S.pineDark);
    P.layer([[-0.07 * h, 0], [0.07 * h, 0], [0.07 * h, h * 0.2], [-0.07 * h, h * 0.2]], S.board, { shadow: 0.5 });
    for (let i = 0; i < 4; i++) {            // tiers from the bottom up, each overlapping the one below
      const y0 = h * (0.12 + i * 0.2), ww = w / 2 * (1 - i * 0.2) * 0.98, top = i === 3 ? h : y0 + h * 0.34;
      const tone = shade(S.pine, 0.04 * i);
      P.layer([[-ww, y0], [ww, y0], [0, top]], tone, { rim: 0.6, shadow: 0.8 });
      if (S.pineSnow) P.layer([[-ww * 0.55, y0 + h * 0.1], [ww * 0.3, y0 + h * 0.12], [0, top - 0.02], [-ww * 0.2, top - h * 0.06]], S.snow, { shadow: 0.5, lip: 0.6 });
      P.draw((g) => { g.strokeStyle = rgba(shade(S.pine, 0.35), 0.55); g.lineWidth = 0.035; g.lineCap = 'round';
        for (let k = 0; k < 4; k++) { const x = (r() - 0.5) * ww, y = y0 + 0.05 + r() * h * 0.08; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.06, y + 0.12); g.stroke(); } });
    }
  };
}

// ---- cottonwood (crossed): autumn gold, summer green, winter bare ----------------------------------------------------
export function cottonwoodOutline(r, h) {
  const crown = P2.shape.radial(r, { cx: 0, cy: h * 0.62, rx: h * 0.36, ry: h * 0.34, lobes: 6, depth: 0.16, wobble: 0.04 });
  return P2.shape.fromDrawing((g) => {
    g.beginPath(); P2.tracePath(g, crown); g.fill();
    D.poly(g, [[-0.09 * h, 0], [0.09 * h, 0], [0.05 * h, h * 0.4], [-0.05 * h, h * 0.4]]);
  }, { w: h * 0.8, h: h });
}
export function paintCottonwood(S, h, seed) {
  return (P) => {
    const r = P2.rng(seed), cy = h * 0.62;
    P.fill(S.bare ? shade(S.crown, 0.1) : S.crown); P.felt(0.6);
    // the branch tree
    P.layer((g) => {
      P2.fillLimb(g, 0, 0, 0, h * 0.3, 0, h * 0.52, 0.11 * h, 0.06 * h);
      for (let i = 0; i < 6; i++) { const a = -2.4 + i * 0.95 + (r() - 0.5) * 0.3; const L = h * (0.2 + r() * 0.08); P2.fillLimb(g, 0, h * 0.42, Math.cos(a + 1.57) * L * 0.4, h * 0.5 + 0.1, Math.cos(a + 1.57) * L, cy + Math.sin(a + 1.57) * L * 0.8, 0.045 * h, 0.015 * h); }
    }, shade(S.board, -0.25), { shadow: 0.6, lip: 0.4 });
    // leaves: fat almonds at the limb tips and out to the rim, two contrasting accents
    const n = S.bare ? 7 : 20;
    P.layer((g) => {
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * h * 0.3, x = Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.95;
        g.fillStyle = i % 3 === 2 ? S.leafAlt : S.leaf[i % 2];
        P2.fillLeaf(g, x, y, h * 0.12, a + 1.2 + (r() - 0.5));
      }
    }, S.leaf[0], { shadow: 0.8 });
    if (S.bare) P.layer((g) => { for (let i = 0; i < 6; i++) { D.ell(g, (r() - 0.5) * h * 0.5, cy + h * 0.15 + r() * h * 0.12, h * 0.08, h * 0.035); } }, S.snow, { shadow: 0.5 });
    P.innerShade(S.ink, { alpha: 0.3, blurPx: 9 });
  };
}

// ---- sagebrush (a low layered card) --------------------------------------------------------------------------------
export function paintSage(S, seed) {
  return (P) => {
    const r = P2.rng(seed), { box } = P;
    P.gradient(shade(S.sageBush, 0.1), shade(S.sageBush, -0.12), 0.4); P.felt(0.6);
    P.layer(P2.shape.mound(r, { w: box.w * 0.7, h: box.h * 0.62, lobes: 5, depth: 0.2 }).map(([x, y]) => [x + (r() - 0.5) * 0.1, y]), shade(S.sageBush, 0.14), { rim: 0.5 });
    P.layer((g) => { for (let i = 0; i < 9; i++) { const x = (r() - 0.5) * box.w * 0.8, y = box.h * (0.3 + r() * 0.55); D.ell(g, x, y, 0.07, 0.07); } }, S.sageFlower, { shadow: 0.7, lip: 0.6 });
    P.layer((g) => { for (let i = 0; i < 5; i++) { const x = (r() - 0.5) * box.w; P2.fillLeaf(g, x, 0.08, 0.32, 1.57 + (r() - 0.5) * 0.9, 0.22); } }, shade(S.plains, -0.1), { shadow: 0.5 });
    P.innerShade(S.ink, { alpha: 0.25, blurPx: 7 });
  };
}

// ---- bison --------------------------------------------------------------------------------------------------------
export function bisonPiece(S, seed, flip = 1) {
  const brown = '#5b4030', mane = '#7a5636';
  return P2.drawnPiece((g, ink) => {
    const r = P2.rng(seed), f = (pts) => pts.map(([x, y]) => [x * flip, y]);
    g.fillStyle = ink(shade(brown, -0.1)); D.poly(g, f([[-0.62, 0], [-0.5, 0], [-0.45, 0.4], [-0.32, 0.4], [-0.3, 0], [-0.2, 0], [-0.2, 0.45], [-0.7, 0.45]]));
    g.fillStyle = ink(shade(brown, -0.1)); D.poly(g, f([[0.25, 0], [0.36, 0], [0.4, 0.4], [0.55, 0.4], [0.56, 0], [0.66, 0], [0.66, 0.5], [0.22, 0.5]]));
    g.fillStyle = ink(brown); D.ell(g, -0.25 * flip, 0.62, 0.55, 0.3);
    g.fillStyle = ink(mane); D.ell(g, 0.3 * flip, 0.72, 0.42, 0.4);
    g.fillStyle = ink(shade(mane, -0.25)); D.ell(g, 0.68 * flip, 0.5, 0.2, 0.24);
    g.fillStyle = ink('#e8dcc0'); D.poly(g, f([[0.6, 0.66], [0.72, 0.82], [0.66, 0.66]]));
    g.fillStyle = ink(shade(mane, 0.2), 'print'); D.ell(g, 0.25 * flip, 0.88, 0.2, 0.08);
    g.fillStyle = ink('#2a1a12', 'print'); D.ell(g, 0.74 * flip, 0.56, 0.035, 0.035);
    r();
  }, { w: 1.9, h: 1.25 });
}

// ---- covered wagon -----------------------------------------------------------------------------------------------
export function wagonPiece(S, seed) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink(S.board); D.rect(g, -0.85, 0.32, 1.7, 0.36, 0.04);
    g.fillStyle = ink('#efe4cc'); g.beginPath(); g.moveTo(-0.95, 0.66); g.bezierCurveTo(-0.95, 1.55, 0.95, 1.55, 0.95, 0.66); g.closePath(); g.fill();
    g.fillStyle = ink('#d9c9a6', 'print'); for (const x of [-0.5, 0, 0.5]) D.rect(g, x - 0.035, 0.68, 0.07, 0.62);
    for (const x of [-0.6, 0.6]) {
      g.fillStyle = ink(shade(S.board, -0.35)); D.ell(g, x, 0.3, 0.3, 0.3);
      g.fillStyle = ink(S.boardLight, 'print'); D.ell(g, x, 0.3, 0.2, 0.2);
      g.fillStyle = ink(shade(S.board, -0.35), 'print'); for (let a = 0; a < 6; a++) { g.save(); g.translate(x, 0.3); g.rotate(a * Math.PI / 6); g.fillRect(-0.025, -0.2, 0.05, 0.4); g.restore(); }
    }
    g.fillStyle = ink(shade(S.board, -0.2)); D.poly(g, [[0.85, 0.42], [1.35, 0.25], [1.37, 0.31], [0.85, 0.5]]);
  }, { w: 2.9, h: 1.45 });
}

// ---- survey tent -------------------------------------------------------------------------------------------------
export function tentPiece(S) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#eadfc6'); D.poly(g, [[-0.7, 0], [0.7, 0], [0.06, 0.95], [-0.06, 0.95]]);
    g.fillStyle = ink(shade('#eadfc6', -0.12)); D.poly(g, [[0.05, 0.95], [0.7, 0], [0.25, 0]]);
    g.fillStyle = ink('#4b3a2c'); D.poly(g, [[-0.2, 0], [0.12, 0], [-0.03, 0.5]]);
    g.fillStyle = ink(S.board); D.rect(g, -0.03, 0.9, 0.06, 0.32);
    g.fillStyle = ink(S.red); D.poly(g, [[0.02, 1.2], [0.32, 1.12], [0.02, 1.04]]);
  }, { w: 1.5, h: 1.25 });
}

// ---- buildings: prints for box folds -----------------------------------------------------------------------------
const windowAt = (P, x, y, w, h, frame, glass) => {
  P.layer([[x - w / 2 - 0.05, y - 0.05], [x + w / 2 + 0.05, y - 0.05], [x + w / 2 + 0.05, y + h + 0.05], [x - w / 2 - 0.05, y + h + 0.05]], frame, { shadow: 0.7, lip: 0.6 });
  P.layer([[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + h], [x - w / 2, y + h]], glass, { shadow: 0.5, lip: 0 });
  P.draw((g) => { g.fillStyle = rgba(frame, 0.9); g.fillRect(x - 0.02, y, 0.04, h); g.fillRect(x - w / 2, y + h * 0.48, w, 0.04); });
  P.glow((g) => { g.globalAlpha = 0.85; g.fillRect(x - w / 2, y, w, h); });
};
const doorAt = (P, x, w, h, c) => {
  P.layer([[x - w / 2, 0], [x + w / 2, 0], [x + w / 2, h], [x - w / 2, h]], c, { shadow: 0.8, lip: 0.7 });
  P.draw((g) => { g.strokeStyle = rgba(shade(c, -0.35), 0.7); g.lineWidth = 0.025; for (const k of [-0.25, 0.25]) { g.beginPath(); g.moveTo(x + k * w, 0.05); g.lineTo(x + k * w, h - 0.05); g.stroke(); } });
};
const GLASS = '#f2c56b';

export function paintBoards(base, { vertical = true, battens = true, seed = 3 } = {}) {
  return (P) => {
    const r = P2.rng(seed), { box } = P;
    P.gradient(shade(base, 0.08), shade(base, -0.08), 0.5); P.felt(0.5);
    P.draw((g) => {
      g.strokeStyle = rgba(shade(base, -0.4), 0.55); g.lineWidth = 0.025;
      if (vertical) for (let x = box.x0 + 0.18; x < box.x1; x += 0.2 + r() * 0.04) { g.beginPath(); g.moveTo(x, box.y0); g.lineTo(x, box.y1); g.stroke(); }
      else for (let y = box.y0 + 0.16; y < box.y1; y += 0.17) { g.beginPath(); g.moveTo(box.x0, y); g.lineTo(box.x1, y + (r() - 0.5) * 0.02); g.stroke(); }
    });
    if (battens && vertical) P.layer((g) => { for (let x = box.x0 + 0.3; x < box.x1 - 0.1; x += 0.42) g.fillRect(x, box.y0, 0.05, box.h); }, shade(base, 0.1), { shadow: 0.5, lip: 0.6 });
  };
}
export function paintRoof(base, seed = 1) {
  return (P) => { P.fill(base); P.felt(0.5); P2.scallopTiles(P, P.box, { color: base, rows: 5 }); P.innerShade('#2e1608', { alpha: 0.2, blurPx: 6 }); };
}
export function paintCabinFront(S, seed) {
  return (P) => {
    paintBoards(S.board, { vertical: false, seed })(P);
    const { box } = P;
    doorAt(P, box.x0 + box.w * 0.3, 0.32, 0.62, shade(S.board, -0.25));
    windowAt(P, box.x0 + box.w * 0.7, 0.38, 0.3, 0.3, shade(S.board, -0.35), GLASS);
    P.layer([[box.x0, 0], [box.x1, 0], [box.x1, 0.1], [box.x0, 0.1]], S.stoneDark, { shadow: 0.6 });
  };
}
export function paintStoreFront(S, seed, { color, sign = '', storey = 1 } = {}) {
  return (P) => {
    const r = P2.rng(seed), { box } = P, c = color || S.paint;
    paintBoards(c, { vertical: false, seed })(P);
    // stepped false front cornice, sign band, shop window, door, a boardwalk awning band
    P.layer([[box.x0, box.y1 - 0.22], [box.x1, box.y1 - 0.22], [box.x1, box.y1], [box.x0, box.y1]], shade(c, -0.28), { shadow: 0.8, lip: 0.6 });
    const sy = storey > 1 ? box.h * 0.64 : box.h * 0.56;
    P.layer([[box.x0 + 0.12, sy], [box.x1 - 0.12, sy], [box.x1 - 0.12, sy + 0.36], [box.x0 + 0.12, sy + 0.36]], mix(S.paint, '#f6ecd6', 0.4), { shadow: 0.8, lip: 0.7, rim: 0.4 });
    if (sign) P.draw((g) => { g.save(); g.translate((box.x0 + box.x1) / 2, sy + 0.09); g.scale(1, -1); g.fillStyle = rgba(S.ink, 0.85); g.font = `600 ${0.2}px Georgia`; g.textAlign = 'center'; g.fillText(sign, 0, 0); g.restore(); });
    if (storey > 1) for (const k of [0.25, 0.5, 0.75]) windowAt(P, box.x0 + box.w * k, box.h * 0.42, 0.22, 0.3, shade(c, -0.4), GLASS);
    windowAt(P, box.x0 + box.w * 0.3, 0.2, 0.42, 0.42, shade(c, -0.4), GLASS);
    doorAt(P, box.x0 + box.w * 0.72, 0.3, 0.6, S.trim);
    P.layer([[box.x0 - 0.1, 0.72], [box.x1 + 0.1, 0.72], [box.x1 + 0.1, 0.84], [box.x0 - 0.1, 0.84]], S.trim, { shadow: 1, lip: 0.7 });
    r();
  };
}
/** a false front: a tall front card with a stepped top that hides the gable behind it */
export function falseFrontOutline(w, h, kind = 0) {
  if (kind === 1) return [[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.9], [w * 0.22, h * 0.9], [w * 0.22, h], [-w * 0.22, h], [-w * 0.22, h * 0.9], [-w / 2, h * 0.9]];
  if (kind === 2) return [[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.86], [0, h], [-w / 2, h * 0.86]];
  return P2.shape.rect(w, h);
}
export function paintDepotFront(S, name, owner) {
  return (P) => {
    const { box } = P, c = '#d4b47c';
    paintBoards(c, { seed: 17 })(P);
    P.layer([[box.x0, 0], [box.x1, 0], [box.x1, 0.42], [box.x0, 0.42]], shade(c, -0.22), { shadow: 0.7, lip: 0.6 });
    for (const k of [0.16, 0.38, 0.84]) windowAt(P, box.x0 + box.w * k, 0.48, 0.24, 0.36, '#6b4a32', GLASS);
    doorAt(P, box.x0 + box.w * 0.6, 0.34, 0.78, '#6b4a32');
    // station board with the town name, and a stripe in the owner's ink
    P.layer([[box.x0 + box.w * 0.24, box.h - 0.32], [box.x1 - box.w * 0.24, box.h - 0.32], [box.x1 - box.w * 0.24, box.h - 0.06], [box.x0 + box.w * 0.24, box.h - 0.06]], '#efe3c6', { shadow: 0.9, lip: 0.7, rim: 0.4 });
    P.draw((g) => { g.save(); g.translate((box.x0 + box.x1) / 2, box.h - 0.26); g.scale(1, -1); g.fillStyle = rgba('#3c2a1e', 0.9); g.font = `600 0.16px Georgia`; g.textAlign = 'center'; g.fillText(name.toUpperCase(), 0, 0); g.restore(); });
    if (owner) P.layer([[box.x0, box.h - 0.04], [box.x1, box.h - 0.04], [box.x1, box.h], [box.x0, box.h]], owner.ink, { shadow: 0.4 });
  };
}

// ---- water tower (a full cross): a stave tank on four splayed legs ------------------------------------------------
export function towerOutline() {
  return P2.shape.fromDrawing((g) => {
    D.poly(g, [[-0.66, 0], [-0.48, 0], [-0.32, 1.25], [-0.48, 1.25]]);
    D.poly(g, [[0.66, 0], [0.48, 0], [0.32, 1.25], [0.48, 1.25]]);
    D.poly(g, [[-0.56, 0.42], [0.56, 0.42], [0.56, 0.52], [-0.56, 0.52]]);
    D.poly(g, [[-0.46, 0.92], [0.46, 0.92], [0.46, 1.0], [-0.46, 1.0]]);
    D.rect(g, -0.78, 1.2, 1.56, 1.0, 0.05);
    D.poly(g, [[-0.9, 2.16], [0.9, 2.16], [0.05, 2.9], [-0.05, 2.9]]);
  }, { w: 1.9, h: 3.0 });
}
export function paintTower(S) {
  return (P) => {
    const tank = S.boardLight;
    P.fill(shade(S.board, -0.3));
    P.layer((g) => { g.fillRect(-0.78, 1.2, 1.56, 1.0); }, tank, { shadow: 0.7, lip: 0.6 });
    P.draw((g) => { g.strokeStyle = rgba(shade(tank, -0.4), 0.6); g.lineWidth = 0.03; for (let x = -0.62; x < 0.78; x += 0.16) { g.beginPath(); g.moveTo(x, 1.22); g.lineTo(x, 2.18); g.stroke(); } });
    P.layer((g) => { for (const y of [1.3, 1.62, 1.94]) g.fillRect(-0.82, y, 1.64, 0.08); }, '#4e3a30', { shadow: 0.8, lip: 0.6 });
    P.layer([[-0.9, 2.16], [0.9, 2.16], [0.05, 2.9], [-0.05, 2.9]], S.roofB, { shadow: 0.8, rim: 0.4 });
    P.draw((g) => { g.strokeStyle = rgba(shade(S.roofB, -0.35), 0.5); g.lineWidth = 0.03; for (const y of [2.35, 2.55]) { const w = 0.9 * (2.9 - y) / 0.74; g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke(); } });
  };
}

// ---- stone viaduct and timber trestle: arch cards with cut openings -------------------------------------------------
export function viaductOutline(len, h, n) {
  // the piers stand on the page: the arches run down to the base, so the outline itself carries them
  const span = len / n, half = span * 0.33, spring = h * 0.42, out = [[-len / 2, 0]];
  for (let i = 0; i < n; i++) {
    const cx = -len / 2 + span * (i + 0.5);
    out.push([cx - half, 0], [cx - half, spring]);
    for (let k = 1; k < 12; k++) { const a = Math.PI - (k / 12) * Math.PI; out.push([cx + Math.cos(a) * half, spring + Math.sin(a) * half * 0.95]); }
    out.push([cx + half, spring], [cx + half, 0]);
  }
  out.push([len / 2, 0], [len / 2, h], [-len / 2, h]);
  return out;
}
export function paintViaduct(S) {
  return (P) => {
    const { box } = P;
    P.gradient(shade(S.stone, 0.08), shade(S.stone, -0.1), 0.5); P.felt(0.5);
    P.marks('brick', { color: shade(S.stone, -0.32), alpha: 0.5, size: 0.12, units: true, width: 1.1 });
    P.layer([[box.x0 - 0.1, box.y1 - 0.2], [box.x1 + 0.1, box.y1 - 0.2], [box.x1 + 0.1, box.y1], [box.x0 - 0.1, box.y1]], shade(S.stone, 0.12), { shadow: 1, rim: 0.6 });
    P.layer([[box.x0, box.y1 - 0.34], [box.x1, box.y1 - 0.34], [box.x1, box.y1 - 0.27], [box.x0, box.y1 - 0.27]], shade(S.stoneDark, -0.05), { shadow: 0.6 });
    P.innerShade(S.ink, { alpha: 0.25, blurPx: 8 });
  };
}
export function trestleOutline(len, h) {
  // bents of timber on the page with X bracing: the gaps run down to the base, so they are the outline's own notches
  const n = 4, span = len / n, out = [[-len / 2, 0]];
  for (let i = 0; i < n; i++) {
    const x0 = -len / 2 + span * i;
    out.push([x0 + 0.16, 0], [x0 + 0.16, h - 0.3], [x0 + span - 0.16, h - 0.3], [x0 + span - 0.16, 0]);
  }
  out.push([len / 2, 0], [len / 2, h], [-len / 2, h]);
  return out;
}
export function paintTrestle(S, seat) {
  return (P) => {
    const { box } = P, wood = shade(S.board, -0.1);
    P.fill(wood); P.felt(0.5);
    P.layer([[box.x0, box.y1 - 0.3], [box.x1, box.y1 - 0.3], [box.x1, box.y1], [box.x0, box.y1]], shade(wood, 0.12), { shadow: 1, rim: 0.5 });
    P.layer([[box.x0, box.y1 - 0.08], [box.x1, box.y1 - 0.08], [box.x1, box.y1], [box.x0, box.y1]], seat.ink, { shadow: 0.4 });
    P.draw((g) => { g.strokeStyle = rgba(shade(wood, -0.45), 0.6); g.lineWidth = 0.03; for (let x = box.x0 + 0.1; x < box.x1; x += 0.22) { g.beginPath(); g.moveTo(x, box.y1 - 0.28); g.lineTo(x, box.y1 - 0.1); g.stroke(); } });
  };
}
/** the X bracing of a trestle: its own card just in front of the bents */
export function braceOutline(len, h) {
  return P2.shape.fromDrawing((g) => {
    const n = 4, span = len / n;
    for (let i = 0; i < n; i++) {
      const x0 = -len / 2 + span * i + 0.16, x1 = x0 + span - 0.32;
      D.poly(g, [[x0, 0.1], [x0 + 0.1, 0.1], [x1, h - 0.4], [x1 - 0.1, h - 0.4]]);
      D.poly(g, [[x1, 0.1], [x1 - 0.1, 0.1], [x0, h - 0.4], [x0 + 0.1, h - 0.4]]);
    }
    D.rect(g, -len / 2, 0.02, len, 0.12);
  }, { w: len, h });
}

// ---- seat pennants: six cuts, six emblems. A seat is never told apart by colour alone ------------------------------
function flagPts(kind, h, x0 = 0.03, w = 1.02, top = 0.05, bot = 0.62) {
  const y0 = h - top, y1 = h - bot, ym = (y0 + y1) / 2, x1 = x0 + w;
  if (kind === 'triangle') return [[[x0, y0], [x1, ym], [x0, y1]]];
  if (kind === 'swallowtail') return [[[x0, y0], [x1, y0], [x0 + w * 0.68, ym], [x1, y1], [x0, y1]]];
  if (kind === 'square') return [[[x0, y0], [x0 + w * 0.82, y0], [x0 + w * 0.82, y1], [x0, y1]]];
  if (kind === 'tongue') { const r = (y0 - y1) / 2, cx = x0 + w * 0.68, out = [[x0, y0], [cx, y0]]; for (let k = 1; k < 10; k++) { const a = Math.PI / 2 - k / 10 * Math.PI; out.push([cx + Math.cos(a) * r, ym + Math.sin(a) * r]); } out.push([cx, y1], [x0, y1]); return [out]; }
  if (kind === 'twin') { const g = (y0 - y1) * 0.1, a = [[x0, y0], [x1 - w * 0.08, (y0 + ym + g) / 2], [x0, ym + g]], b = [[x0, ym - g], [x1 - w * 0.08, (ym - g + y1) / 2], [x0, y1]]; return [a, b]; }
  return [[[x0, ym], [x0 + w * 0.47, y0 + 0.08], [x1 - 0.04, ym], [x0 + w * 0.47, y1 - 0.08]]];   // diamond
}
export function drawEmblem(g, kind, x, y, s, fill) {
  g.fillStyle = fill; g.beginPath();
  if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 0.42 * s : s; g.lineTo(x + Math.cos(a) * rr, y - Math.sin(a) * rr); } g.closePath(); g.fill(); }
  else if (kind === 'ring') { g.arc(x, y, s, 0, Math.PI * 2); g.arc(x, y, s * 0.5, 0, Math.PI * 2, true); g.fill('evenodd'); }
  else if (kind === 'bar') { g.rect(x - s * 1.1, y - s * 0.32, s * 2.2, s * 0.64); g.fill(); }
  else if (kind === 'dot') { g.arc(x, y, s * 0.72, 0, Math.PI * 2); g.fill(); }
  else if (kind === 'cross') { g.rect(x - s, y - s * 0.28, s * 2, s * 0.56); g.rect(x - s * 0.28, y - s, s * 0.56, s * 2); g.fill(); }
  else { g.moveTo(x, y + s); g.lineTo(x + s * 0.8, y); g.lineTo(x, y - s); g.lineTo(x - s * 0.8, y); g.closePath(); g.fill(); }
}
/** a seat's pennant on a pole: its colour, its cut and its emblem */
export function pennantPiece(seat, h = 2.2) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#5b4030'); D.rect(g, -0.05, 0, 0.1, h);
    g.fillStyle = ink('#d9b45a'); D.ell(g, 0, h + 0.04, 0.11, 0.11);
    g.fillStyle = ink(seat.ink);
    for (const poly of flagPts(seat.pennant, h)) D.poly(g, poly);
    const ey = seat.pennant === 'twin' ? h - 0.2 : h - 0.335;
    drawEmblem(g, seat.emblem, 0.33, ey, seat.pennant === 'twin' ? 0.09 : 0.14, ink('#efe3c6', 'print'));
    g.fillStyle = ink(shade('#5b4030', 0.1)); D.ell(g, 0, 0.09, 0.22, 0.08);
  }, { w: 2.3, h: h + 0.25 });
}
/** the flag alone, for the board's printed marks (2D canvas, y down, origin at the pole top) */
export function drawFlag(g, seat, x, y, s = 1) {
  g.save(); g.translate(x, y); g.scale(s, -s);
  g.fillStyle = seat.ink;
  for (const poly of flagPts(seat.pennant, 0)) { g.beginPath(); poly.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fill(); }
  drawEmblem(g, seat.emblem, 0.33, seat.pennant === 'twin' ? -0.2 : -0.335, seat.pennant === 'twin' ? 0.09 : 0.14, '#efe3c6');
  g.fillStyle = '#5b4030'; g.fillRect(-0.05, -0.9, 0.1, 0.95);
  g.restore();
}

// ---- crew token: a handcar with two crew in the seat's ink, the seat's flag on a staff ------------------------------
export function crewPiece(seat) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#4b3a2c'); D.rect(g, -0.75, 0.22, 1.5, 0.16, 0.03);
    for (const x of [-0.45, 0.45]) { g.fillStyle = ink('#3a2c22'); D.ell(g, x, 0.18, 0.18, 0.18); g.fillStyle = ink('#a5947c', 'print'); D.ell(g, x, 0.18, 0.07, 0.07); }
    g.fillStyle = ink('#6e5644'); D.poly(g, [[-0.06, 0.36], [0.06, 0.36], [0.04, 0.9], [-0.04, 0.9]]);
    g.fillStyle = ink('#6e5644'); D.poly(g, [[-0.42, 0.95], [0.42, 0.82], [0.43, 0.9], [-0.41, 1.03]]);
    for (const [x, lean] of [[-0.36, 0.08], [0.38, -0.06]]) {
      g.fillStyle = ink('#4a3a30'); D.poly(g, [[x - 0.12, 0.38], [x - 0.02, 0.38], [x + lean, 0.75], [x - 0.13 + lean, 0.75]]);
      g.fillStyle = ink(seat.ink); D.rect(g, x - 0.16 + lean, 0.7, 0.3, 0.42, 0.06);
      g.fillStyle = ink('#e2bf98'); D.ell(g, x + lean, 1.22, 0.11, 0.12);
      g.fillStyle = ink('#5b4030'); D.ell(g, x + lean, 1.32, 0.17, 0.05);
      g.fillStyle = ink('#5b4030'); D.ell(g, x + lean, 1.37, 0.09, 0.07);
    }
    // the staff at the back with the seat's flag: its cut and emblem ride with the crew
    g.fillStyle = ink('#5b4030'); D.rect(g, -0.72, 0.3, 0.06, 1.55);
    g.fillStyle = ink(seat.ink);
    for (const poly of flagPts(seat.pennant, 1.86, -0.68, 0.62, 0.02, 0.4)) D.poly(g, poly);
    g.fillStyle = ink('#efe3c6', 'print'); D.rect(g, -0.75, 0.27, 1.5, 0.04);
  }, { w: 1.9, h: 1.95 });
}

// ---- the railroad office: a small false-front office with the owner's sign band ------------------------------------
export function paintOfficeFront(S, seat, name) {
  return (P) => {
    const { box } = P, c = mix(S.paint, seat.light, 0.28);
    paintBoards(c, { vertical: false, seed: 41 })(P);
    P.layer([[box.x0, box.y1 - 0.2], [box.x1, box.y1 - 0.2], [box.x1, box.y1], [box.x0, box.y1]], seat.ink, { shadow: 0.8, lip: 0.6 });
    const sy = box.h * 0.58;
    P.layer([[box.x0 + 0.1, sy], [box.x1 - 0.1, sy], [box.x1 - 0.1, sy + 0.34], [box.x0 + 0.1, sy + 0.34]], '#efe3c6', { shadow: 0.8, lip: 0.7, rim: 0.4 });
    P.draw((g) => { g.save(); g.translate((box.x0 + box.x1) / 2 + 0.1, sy + 0.1); g.scale(1, -1); g.fillStyle = rgba('#3c2a1e', 0.9); g.font = '600 0.15px Georgia'; g.textAlign = 'center'; g.fillText('R.R. OFFICE', 0, 0); g.restore();
      drawEmblem(g, seat.emblem, box.x0 + 0.26, sy + 0.17, 0.09, seat.ink); });
    windowAt(P, box.x0 + box.w * 0.28, 0.22, 0.38, 0.4, shade(c, -0.4), GLASS);
    doorAt(P, box.x0 + box.w * 0.74, 0.3, 0.62, S.trim);
    P.layer([[box.x0 - 0.1, 0.74], [box.x1 + 0.1, 0.74], [box.x1 + 0.1, 0.84], [box.x0 - 0.1, 0.84]], seat.ink, { shadow: 1, lip: 0.7 });
    if (name) P.draw(() => {});
  };
}

// ---- grain elevator: a tall boarded tower, the owner's band at the top --------------------------------------------
export function paintElevatorFront(S, seat) {
  return (P) => {
    const { box } = P, c = '#b9714f';
    paintBoards(c, { vertical: true, seed: 53 })(P);
    P.layer([[box.x0, box.y1 - 0.26], [box.x1, box.y1 - 0.26], [box.x1, box.y1], [box.x0, box.y1]], seat.ink, { shadow: 0.8, lip: 0.6 });
    P.layer([[box.x0 + 0.12, box.h * 0.7], [box.x1 - 0.12, box.h * 0.7], [box.x1 - 0.12, box.h * 0.7 + 0.32], [box.x0 + 0.12, box.h * 0.7 + 0.32]], '#efe3c6', { shadow: 0.8, lip: 0.7 });
    P.draw((g) => { g.save(); g.translate((box.x0 + box.x1) / 2, box.h * 0.7 + 0.1); g.scale(1, -1); g.fillStyle = rgba('#3c2a1e', 0.9); g.font = '600 0.17px Georgia'; g.textAlign = 'center'; g.fillText('GRAIN', 0, 0); g.restore(); });
    for (const y of [0.45, 0.75]) windowAt(P, (box.x0 + box.x1) / 2, box.h * y - 0.2, 0.22, 0.26, '#5a3626', GLASS);
    doorAt(P, (box.x0 + box.x1) / 2, 0.42, 0.7, '#5a3626');
  };
}
// ---- freight yard: a long low freight house, crates, a derrick ----------------------------------------------------
export function paintFreightFront(S, seat) {
  return (P) => {
    const { box } = P, c = '#c7b089';
    paintBoards(c, { vertical: true, seed: 61 })(P);
    P.layer([[box.x0, box.y1 - 0.16], [box.x1, box.y1 - 0.16], [box.x1, box.y1], [box.x0, box.y1]], seat.ink, { shadow: 0.8, lip: 0.6 });
    for (const k of [0.2, 0.5, 0.8]) {
      const x = box.x0 + box.w * k;
      P.layer([[x - 0.32, 0], [x + 0.32, 0], [x + 0.32, 0.72], [x - 0.32, 0.72]], '#6b4a32', { shadow: 0.8, lip: 0.7 });
      P.draw((g) => { g.strokeStyle = rgba('#efe3c6', 0.55); g.lineWidth = 0.03; g.beginPath(); g.moveTo(x - 0.3, 0.02); g.lineTo(x + 0.3, 0.7); g.moveTo(x + 0.3, 0.02); g.lineTo(x - 0.3, 0.7); g.stroke(); });
    }
    P.draw((g) => { g.save(); g.translate((box.x0 + box.x1) / 2, box.y1 - 0.34); g.scale(1, -1); g.fillStyle = rgba('#3c2a1e', 0.85); g.font = '600 0.16px Georgia'; g.textAlign = 'center'; g.fillText('FREIGHT', 0, 0); g.restore(); });
  };
}
export function cratesPiece(seat) {
  return P2.drawnPiece((g, ink) => {
    const box = (x, y, w, h, c) => { g.fillStyle = ink(c); D.rect(g, x, y, w, h, 0.02); g.fillStyle = ink(shade(c, -0.3), 'print'); D.rect(g, x + 0.04, y + h / 2 - 0.02, w - 0.08, 0.04); };
    box(-0.8, 0, 0.6, 0.5, '#b08a5c'); box(-0.15, 0, 0.55, 0.5, '#a07a50'); box(0.45, 0, 0.5, 0.45, '#b79265'); box(-0.55, 0.5, 0.55, 0.46, '#a98458'); box(0.05, 0.5, 0.5, 0.42, '#9c7650');
    g.fillStyle = ink(seat.ink); D.rect(g, -0.5, 0.58, 0.4, 0.12);
  }, { w: 1.9, h: 1.0 });
}
export function derrickPiece() {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#5b4030'); D.poly(g, [[-0.5, 0], [-0.38, 0], [0.02, 2.4], [-0.08, 2.4]]); D.poly(g, [[0.5, 0], [0.38, 0], [0.0, 2.4], [0.1, 2.4]]);
    g.fillStyle = ink('#6e5644'); D.poly(g, [[0.0, 2.3], [1.3, 1.2], [1.36, 1.28], [0.06, 2.4]]);
    g.fillStyle = ink('#3a2c22'); D.rect(g, 1.26, 0.6, 0.04, 0.62); D.rect(g, 1.12, 0.48, 0.32, 0.16);
    g.fillStyle = ink('#6e5644'); D.rect(g, -0.42, 0.9, 0.84, 0.08);
  }, { w: 2.0, h: 2.5 });
}

// ---- track pieces: telegraph poles, a truss bridge, a tunnel portal, a snow fence --------------------------------
export function polePiece() {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#5e4636'); D.poly(g, [[-0.05, 0], [0.05, 0], [0.035, 2.0], [-0.035, 2.0]]);
    g.fillStyle = ink('#6e5644'); D.rect(g, -0.36, 1.72, 0.72, 0.08);
    g.fillStyle = ink('#c9c2b0'); for (const x of [-0.3, -0.12, 0.12, 0.3]) D.ell(g, x, 1.85, 0.035, 0.05);
  }, { w: 0.9, h: 2.1, res: 120 });
}
/** a Pratt truss side: an outline and its holes (triangles between the members) */
export function trussOutline(len, h, n = 4) {
  const t = 0.1, p = len / n, holes = [];
  for (let i = 0; i < n; i++) {
    const L = -len / 2 + p * i + t, R = -len / 2 + p * (i + 1) - t, B = t + 0.06, T = h - t, d = 0.1;
    if (R - L < 0.3) continue;
    const down = i < n / 2;   // diagonals lean toward the middle
    if (down) { holes.push([[L + d * 2, T], [R, T], [R, B + d * 2]]); holes.push([[L, T - d * 2], [R - d * 2, B], [L, B]]); }
    else { holes.push([[L, T], [R - d * 2, T], [L, B + d * 2]]); holes.push([[R, T - d * 2], [R, B], [L + d * 2, B]]); }
  }
  return { pts: [[-len / 2, 0], [len / 2, 0], [len / 2, h], [-len / 2, h]], holes };
}
export function paintTruss(seat) {
  return (P) => {
    const iron = mix(seat.ink, '#3a3330', 0.45);
    P.fill(iron); P.felt(0.4);
    P.layer([[P.box.x0, P.box.y1 - 0.12], [P.box.x1, P.box.y1 - 0.12], [P.box.x1, P.box.y1], [P.box.x0, P.box.y1]], shade(iron, 0.25), { shadow: 0.6 });
    P.marks('dot', { color: '#d8c8a8', alpha: 0.35, size: 0.02, density: 0.6 });
  };
}
export function portalOutline() {
  return [[-1.1, 0], [-0.42, 0], [-0.42, 0.62], ...Array.from({ length: 9 }, (_, k) => { const a = Math.PI - (k + 1) / 10 * Math.PI; return [Math.cos(a) * 0.42, 0.62 + Math.sin(a) * 0.42]; }), [0.42, 0.62], [0.42, 0], [1.1, 0], [1.0, 1.25], [0.6, 1.5], [0, 1.62], [-0.6, 1.5], [-1.0, 1.25]];
}
export function paintPortal(seat) {
  return (P) => {
    const stone = '#b7a385';
    P.gradient(shade(stone, 0.08), shade(stone, -0.12), 0.5); P.felt(0.5);
    P.marks('brick', { color: shade(stone, -0.35), alpha: 0.5, size: 0.11, units: true, width: 1.1 });
    P.layer([[-0.12, 1.0], [0.12, 1.0], [0.09, 1.22], [-0.09, 1.22]], seat.ink, { shadow: 0.7, lip: 0.6 });
    P.innerShade('#3a2010', { alpha: 0.3, blurPx: 8 });
  };
}
export function snowFencePiece() {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#6e5644'); for (let x = -0.9; x <= 0.91; x += 0.22) D.poly(g, [[x - 0.035, 0], [x + 0.035, 0], [x + 0.03, 0.78], [x, 0.84], [x - 0.03, 0.78]]);
    g.fillStyle = ink('#5b4030'); D.rect(g, -1.0, 0.5, 2.0, 0.07); D.rect(g, -1.0, 0.2, 2.0, 0.07);
    g.fillStyle = ink('#f4f4f2'); g.beginPath(); g.moveTo(-1.15, 0); g.bezierCurveTo(-0.8, 0.5, 0.3, 0.62, 1.15, 0.18); g.lineTo(1.15, 0); g.closePath(); g.fill();
    g.fillStyle = ink('#d4dbe8', 'print'); g.beginPath(); g.moveTo(-1.1, 0); g.bezierCurveTo(-0.6, 0.22, 0.4, 0.3, 1.1, 0.06); g.lineTo(1.1, 0); g.closePath(); g.fill();
  }, { w: 2.4, h: 0.9 });
}

// ---- ledger tag: a small hinged paper tag printed in the seat's ink (in-scene feedback, no HUD) ------------------
export function tagOutline(w, h) {
  return [[-w / 2 + 0.22, 0], [w / 2, 0], [w / 2, h], [-w / 2 + 0.22, h], [-w / 2, h - 0.22], [-w / 2, 0.22]];
}
export function paintTag(seat, lines) {
  return (P) => {
    const { box } = P;
    P.fill('#f1e7cf'); P.felt(0.5);
    P.draw((g) => {
      g.strokeStyle = rgba('#8aa0b8', 0.45); g.lineWidth = 0.02;
      for (let y = 0.28; y < box.h - 0.1; y += 0.3) { g.beginPath(); g.moveTo(box.x0 + 0.1, y); g.lineTo(box.x1 - 0.08, y); g.stroke(); }
      g.strokeStyle = rgba('#b0503a', 0.5); g.beginPath(); g.moveTo(box.x1 - 0.62, 0.05); g.lineTo(box.x1 - 0.62, box.h - 0.05); g.stroke();
      g.fillStyle = rgba('#3c2a1e', 0.55); g.beginPath(); g.arc(box.x0 + 0.22, box.h / 2, 0.07, 0, Math.PI * 2); g.fill();
      drawEmblem(g, seat.emblem, box.x0 + 0.5, box.h - 0.26, 0.12, seat.ink);
      lines.forEach(([text, amount], i) => {
        const y = box.h - 0.34 - i * 0.3;
        g.save(); g.translate(box.x0 + 0.72, y); g.scale(1, -1); g.fillStyle = rgba('#3c2a1e', 0.9); g.font = 'italic 0.19px Georgia'; g.textAlign = 'left'; g.fillText(text, 0, 0); g.restore();
        g.save(); g.translate(box.x1 - 0.1, y); g.scale(1, -1); g.fillStyle = amount.startsWith('-') ? '#8e2f22' : rgba(seat.ink, 1); g.font = 'italic 600 0.21px Georgia'; g.textAlign = 'right'; g.fillText(amount.replace('-', '−'), 0, 0); g.restore();
      });
    });
    P.layer([[box.x0 + 0.18, box.y1 - 0.08], [box.x1, box.y1 - 0.08], [box.x1, box.y1], [box.x0 + 0.18, box.y1]], seat.ink, { shadow: 0.4 });
  };
}

// ---- a freight train: an engine and a boxcar in the shipper's ink ---------------------------------------------------
export function trainPiece(seat) {
  return P2.drawnPiece((g, ink) => {
    // boxcar (left), engine (right)
    g.fillStyle = ink(mix(seat.ink, '#5b4030', 0.35)); D.rect(g, -1.5, 0.22, 1.05, 0.62, 0.03);
    g.fillStyle = ink(shade(seat.ink, -0.25), 'print'); D.rect(g, -1.15, 0.3, 0.36, 0.46);
    g.fillStyle = ink('#2e241e'); D.rect(g, -0.45, 0.32, 0.1, 0.05);
    g.fillStyle = ink('#3a3330'); D.rect(g, -0.32, 0.26, 0.9, 0.42, 0.18);
    g.fillStyle = ink(seat.ink); D.rect(g, 0.46, 0.22, 0.52, 0.78, 0.03);
    g.fillStyle = ink('#3a3330'); D.rect(g, 0.4, 0.98, 0.64, 0.1);
    g.fillStyle = ink('#f2c56b', 'print'); D.rect(g, 0.6, 0.62, 0.24, 0.2);
    g.fillStyle = ink('#3a3330'); D.poly(g, [[-0.22, 0.66], [-0.06, 0.66], [0.0, 1.1], [-0.28, 1.1]]);
    g.fillStyle = ink('#3a3330'); D.poly(g, [[-0.46, 0.22], [-0.32, 0.22], [-0.32, 0.5], [-0.62, 0.22]]);
    g.fillStyle = ink('#c9a24a'); D.ell(g, 0.14, 0.7, 0.07, 0.07);
    for (const x of [-1.32, -0.68, -0.1, 0.3, 0.78]) { g.fillStyle = ink('#2e241e'); D.ell(g, x, 0.16, 0.15, 0.15); g.fillStyle = ink('#a5947c', 'print'); D.ell(g, x, 0.16, 0.05, 0.05); }
  }, { w: 2.8, h: 1.2 });
}

// ---- desert and plains extras: saguaro, joshua tree, windmill, a mine headframe, a church steeple front ---------------
export function saguaroOutline(h) {
  const t = h * 0.09;
  return P2.shape.fromDrawing((g) => {
    D.rect(g, -t, 0, 2 * t, h, t);
    g.beginPath(); g.moveTo(-t, h * 0.42); g.lineTo(-h * 0.3, h * 0.42); g.lineTo(-h * 0.3, h * 0.74); g.lineTo(-h * 0.3 + 2 * t * 0.9, h * 0.74); g.lineTo(-h * 0.3 + 2 * t * 0.9, h * 0.52); g.lineTo(-t, h * 0.52); g.fill();
    g.beginPath(); g.moveTo(t, h * 0.55); g.lineTo(h * 0.28, h * 0.55); g.lineTo(h * 0.28, h * 0.84); g.lineTo(h * 0.28 - 2 * t * 0.9, h * 0.84); g.lineTo(h * 0.28 - 2 * t * 0.9, h * 0.64); g.lineTo(t, h * 0.64); g.fill();
  }, { w: h * 0.8, h: h * 1.02 });
}
export function paintSaguaro(S, seed) {
  return (P) => {
    P.gradient(shade(S.cactus, 0.12), shade(S.cactus, -0.1), 0.5); P.felt(0.5);
    P.draw((g) => { g.strokeStyle = rgba(shade(S.cactus, -0.4), 0.55); g.lineWidth = 0.03; for (let x = P.box.x0; x < P.box.x1; x += 0.09) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, P.box.y1); g.stroke(); } });
    if (S.label === 'Spring') P.layer((g) => { for (const [x, y] of [[0, P.box.y1 - 0.05], [-0.42, P.box.y1 * 0.74], [0.4, P.box.y1 * 0.84]]) D.ell(g, x, y, 0.08, 0.06); }, '#efe6d6', { shadow: 0.5 });
    P.innerShade(S.ink, { alpha: 0.25, blurPx: 7 });
    P2.rng(seed)();
  };
}
export function windmillPiece(S) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#6e5644'); D.poly(g, [[-0.42, 0], [-0.32, 0], [-0.04, 2.3], [-0.1, 2.3]]); D.poly(g, [[0.42, 0], [0.32, 0], [0.04, 2.3], [0.1, 2.3]]);
    D.rect(g, -0.3, 0.7, 0.6, 0.06); D.rect(g, -0.2, 1.5, 0.4, 0.06);
    g.fillStyle = ink('#d8ccb0'); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; D.poly(g, [[Math.cos(a) * 0.12, 2.4 + Math.sin(a) * 0.12], [Math.cos(a - 0.12) * 0.62, 2.4 + Math.sin(a - 0.12) * 0.62], [Math.cos(a + 0.12) * 0.62, 2.4 + Math.sin(a + 0.12) * 0.62]]); }
    g.fillStyle = ink('#5b4030'); D.ell(g, 0, 2.4, 0.1, 0.1); D.poly(g, [[0.08, 2.36], [0.86, 2.3], [0.86, 2.5], [0.08, 2.44]]);
    g.fillStyle = ink(S.red); D.poly(g, [[0.7, 2.2], [0.98, 2.24], [0.98, 2.56], [0.7, 2.6]]);
  }, { w: 2.1, h: 3.1 });
}
export function headframePiece(S) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#6a5040'); D.poly(g, [[-0.6, 0], [-0.46, 0], [-0.06, 2.1], [-0.16, 2.1]]); D.poly(g, [[0.6, 0], [0.46, 0], [0.06, 2.1], [0.16, 2.1]]);
    D.rect(g, -0.42, 0.8, 0.84, 0.07); D.rect(g, -0.28, 1.45, 0.56, 0.07);
    g.fillStyle = ink('#3a2c22'); D.ell(g, 0, 2.15, 0.26, 0.26); g.fillStyle = ink('#a5947c', 'print'); D.ell(g, 0, 2.15, 0.12, 0.12);
    g.fillStyle = ink(S.board); D.rect(g, 0.5, 0, 0.9, 0.62, 0.02); g.fillStyle = ink(S.roof); D.poly(g, [[0.44, 0.6], [1.46, 0.6], [0.95, 0.9]]);
    g.fillStyle = ink('#8a7a62'); g.beginPath(); g.moveTo(-1.4, 0); g.bezierCurveTo(-1.2, 0.5, -0.8, 0.5, -0.6, 0); g.closePath(); g.fill();
  }, { w: 2.9, h: 2.5 });
}
export function steepleOutline(w, h) {
  return [[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.68], [w * 0.2, h * 0.68], [w * 0.2, h * 0.92], [0, h * 1.3], [-w * 0.2, h * 0.92], [-w * 0.2, h * 0.68], [-w / 2, h * 0.68]];
}
export function paintChurchFront(S, seed) {
  return (P) => {
    const { box } = P, c = '#ece2cc';
    paintBoards(c, { vertical: false, seed })(P);
    P.layer([[-0.2, box.h * 0.68], [0.2, box.h * 0.68], [0.2, box.h * 0.92], [0, box.y1], [-0.2, box.h * 0.92]], shade(c, -0.06), { shadow: 0.7, lip: 0.5 });
    P.layer((g) => { g.beginPath(); g.arc(0, box.h * 0.5, 0.17, 0, Math.PI * 2); g.fill(); }, '#8a6a48', { shadow: 0.8, lip: 0.6 });
    P.glow((g) => { g.globalAlpha = 0.7; g.beginPath(); g.arc(0, box.h * 0.5, 0.12, 0, Math.PI * 2); g.fill(); });
    doorAt(P, 0, 0.34, 0.66, '#7a5236');
    P.draw((g) => { g.fillStyle = rgba('#5b4030', 0.8); g.fillRect(-0.015, box.h * 1.02, 0.03, 0.2); g.fillRect(-0.07, box.h * 1.09, 0.14, 0.03); });
  };
}
