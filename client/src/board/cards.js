// Westbound board: putting cards on the page. Every piece stands on a hinge (a yaw group, a pivot turning about the
// fold line, the card); static scenery is placed standing and baked, state pieces rise on the kit's FlapSpring.
import * as THREE from 'three';
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { makeCard, crossCard, hinge } from 'papercraft/lib/paperkit-3d.js';

const CROSS = { full: {}, half: { halves: 'back', second: { scale: 0.8 } }, quarter: { main: 'right', halves: 'front' } };

export function cardMaker(paper, { res = 1 } = {}) {
  let seedN = 1;
  const opts = (scale = 1, r = 1, effects = 1) => ({ paper, seed: seedN++, thickness: 0.08, edgeWidth: 0.08 / scale, pxPerUnit: 40 * res * r / scale, effects });
  return {
    opts,
    /** a print made once and stamped on many cards (same pts) */
    printed(pts, paint, { r = 1, cross = false, holes = null } = {}) {
      return makeCard(pts, { paint, paper, seed: seedN++, thickness: 0.08, edgeWidth: 0.08, pxPerUnit: 40 * res * r, effects: 1, back: cross ? 'mirror' : 'kraft', holes }).material;
    },
    /** a card (or a cross of slotted planes) from pts and a paint, or from stamped materials */
    card(pts, paint, { scale = 1, r = 1, cross = false, materials = null, holes = null, folds = null, back = undefined } = {}) {
      const o = { ...opts(scale, r), materials, holes, ...(folds ? { folds } : {}), ...(back !== undefined ? { back } : {}) };
      o.paint = paint;
      const kind = cross === true ? 'full' : cross || null;
      return kind ? crossCard(pts, { ...o, ...CROSS[kind], angle: kind === 'quarter' ? 125 : 90 }) : makeCard(pts, o);
    },
    rnd: P2.rng(1),
  };
}

/** stand a card on the page, standing (scenery that is baked): returns the root group */
export function stand(obj, { x = 0, z = 0, yaw = 0, scale = 1, lean = 0, y = 0.02 } = {}) {
  const root = new THREE.Group(), pivot = new THREE.Group();
  root.position.set(x, y, z); root.rotation.y = yaw;
  obj.scale.multiplyScalar(scale);
  pivot.rotation.x = lean; pivot.add(obj); root.add(pivot);
  obj.userData.follow?.(1);
  root.userData.at = [x, z];
  return root;
}

/** put a card on a hinge (a state piece that can rise): h.group is the root; open 0 lies flat, 1 stands */
export function hinged(obj, { x = 0, z = 0, yaw = 0, scale = 1, open = 1, size = null, lean = 0 } = {}) {
  obj.scale.multiplyScalar(scale);
  const bb = new THREE.Box3().setFromObject(obj), h = bb.max.y - bb.min.y;
  const hh = hinge(obj, { at: new THREE.Vector3(x, 0.02 + (z + 200) * 0.00005, z), yaw, open, size: size ?? Math.min(1, h / 12), rest: lean });
  hh.size = size ?? Math.min(1, h / 12);
  hh.group.userData.at = [x, z];
  hh.reset(open);
  return hh;
}
