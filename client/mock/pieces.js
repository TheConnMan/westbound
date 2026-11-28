// Westbound mock: the pieces of this world, each a chunky cut outline and a layered print (procedural-art.md section
// 3), designed for the US West of 1865-1895: stepped ranges with hachured facets and snow caps, mesas with strata,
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

// ---- seat pennant on a pole --------------------------------------------------------------------------------------
export function pennantPiece(seat, h = 2.2) {
  return P2.drawnPiece((g, ink) => {
    g.fillStyle = ink('#5b4030'); D.rect(g, -0.05, 0, 0.1, h);
    g.fillStyle = ink('#d9b45a'); D.ell(g, 0, h + 0.04, 0.11, 0.11);
    g.fillStyle = ink(seat.ink);
    if (seat.pennant === 'triangle') D.poly(g, [[0.03, h - 0.05], [1.05, h - 0.33], [0.03, h - 0.62]]);
    else D.poly(g, [[0.03, h - 0.05], [1.05, h - 0.05], [0.72, h - 0.33], [1.05, h - 0.62], [0.03, h - 0.62]]);
    g.fillStyle = ink('#efe3c6', 'print');
    if (seat.emblem === 'star') { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 0.06 : 0.14; g.lineTo(0.33 + Math.cos(a) * rr, h - 0.33 - Math.sin(a) * rr); } g.closePath(); g.fill(); }
    else { g.beginPath(); g.arc(0.36, h - 0.33, 0.13, 0, Math.PI * 2); g.arc(0.36, h - 0.33, 0.065, 0, Math.PI * 2, true); g.fill('evenodd'); }
    g.fillStyle = ink(shade('#5b4030', 0.1)); D.ell(g, 0, 0.09, 0.22, 0.08);
  }, { w: 2.3, h: h + 0.25 });
}

// ---- crew token: a handcar with two crew in the seat's ink ----------------------------------------------------------
export function crewPiece(seat) {  // two crew on a handcar, flipped to face the way it rolls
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
    g.fillStyle = ink('#efe3c6', 'print'); D.rect(g, -0.75, 0.27, 1.5, 0.04);
  }, { w: 1.7, h: 1.5 });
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
