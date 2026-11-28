// Tiny DOM helpers. Text is always set as text content; nothing user-supplied reaches innerHTML.
import { SEAT_STYLES } from '../../board/palette.js';

/** @param {string} tag @param {Record<string, any>} [props] @param {...any} kids */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') el.textContent = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return el;
}
export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

// Seat marks: colour plus shape, so seats read without colour. The board's seat styles (ink and pennant cut), drawn
// as a static SVG built from a seat number only.
const PENNANTS = {
  triangle: 'M3 2 L17 6 L3 10 Z', swallowtail: 'M3 2 L17 2 L13 6 L17 10 L3 10 Z', square: 'M3 2 H16 V10 H3 Z',
  tongue: 'M3 2 H12 A4 4 0 0 1 12 10 H3 Z', twin: 'M3 1.5 L16 3.8 L3 6 Z M3 7 L16 9.3 L3 11.5 Z', diamond: 'M3 6 L10 2 L17 6 L10 10 Z',
};
export const seatInk = (seat) => SEAT_STYLES[((seat % 6) + 6) % 6].ink;
export function seatMark(seat, size = 20) {
  const st = SEAT_STYLES[((seat % 6) + 6) % 6];
  const span = document.createElement('span');
  span.className = 'mark';
  span.style.display = 'inline-flex';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 18 18"><rect x="1.6" y="1" width="1.8" height="16" rx=".8" fill="#5b4030"/><path d="${PENNANTS[st.pennant]}" fill="${st.ink}" stroke="rgb(58 36 24 / .8)" stroke-width=".8"/></svg>`;
  return span;
}

/** A torn lower edge for the top strip, as a deterministic clip-path. */
export function tearPath(steps = 48) {
  let s = 11;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const pts = Array.from({ length: steps }, (_, i) => `${(100 - (i * 100) / (steps - 1)).toFixed(2)}% ${(100 - (rnd() * 7 + (i % 3) * 1.5)).toFixed(2)}%`);
  return `polygon(0 0,100% 0,${pts.join(',')})`;
}

export const countPoints = (s) => [...s].length;

/** "3 min ago" style label, rounded and plain. */
export function ago(ms, now = Date.now()) {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  if (hr < 48) return `${hr} hr ago`;
  return `${Math.round(hr / 24)} days ago`;
}
