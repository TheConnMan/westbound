// Cut-paper icons for the action cards, from the approved mock.
const LAYER = 'filter="url(#wb-cut)"';
const ICONS = {
  track: `<g ${LAYER}><rect x="6" y="6" width="40" height="34" rx="5" fill="#d9c49a"/></g>
    <g ${LAYER}>${[11, 19, 27, 35].map((x) => `<rect x="${x}" y="9" width="5" height="28" rx="1.5" fill="#7a5a40"/>`).join('')}</g>
    <g ${LAYER}><rect x="4" y="14" width="44" height="3.6" rx="1.5" fill="#a63b2b"/><rect x="4" y="28" width="44" height="3.6" rx="1.5" fill="#a63b2b"/></g>`,
  develop: `<g ${LAYER}><rect x="8" y="18" width="36" height="22" fill="#d4b47c"/><path d="M5 19 L26 7 L47 19 Z" fill="#8f5a3f"/></g>
    <g ${LAYER}><rect x="22" y="27" width="8" height="13" fill="#6b4a32"/><rect x="11" y="24" width="7" height="7" fill="#f2c56b"/><rect x="34" y="24" width="7" height="7" fill="#f2c56b"/></g>
    <g ${LAYER}><rect x="16" y="12.5" width="20" height="5" fill="#efe3c6"/></g>`,
  crew: `<g ${LAYER}><rect x="6" y="28" width="40" height="5" rx="2" fill="#4b3a2c"/><circle cx="14" cy="36" r="5" fill="#3a2c22"/><circle cx="38" cy="36" r="5" fill="#3a2c22"/></g>
    <g ${LAYER}><rect x="12" y="15" width="9" height="13" rx="2" fill="#a63b2b"/><rect x="31" y="15" width="9" height="13" rx="2" fill="#a63b2b"/><path d="M10 13 L42 9 L42 11.5 L10 15.5 Z" fill="#6e5644"/></g>
    <g ${LAYER}><circle cx="16.5" cy="10.5" r="3.6" fill="#e2bf98"/><circle cx="35.5" cy="7.5" r="3.6" fill="#e2bf98"/></g>`,
  ship: `<g ${LAYER}><rect x="4" y="16" width="20" height="16" rx="1.5" fill="#8f5a3f"/><rect x="27" y="12" width="21" height="20" rx="1.5" fill="#b89c74"/></g>
    <g ${LAYER}><rect x="2" y="31" width="48" height="3.4" rx="1.4" fill="#4b3a2c"/><circle cx="11" cy="37" r="4" fill="#3a2c22"/><circle cx="20" cy="37" r="4" fill="#3a2c22"/><circle cx="33" cy="37" r="4" fill="#3a2c22"/><circle cx="42" cy="37" r="4" fill="#3a2c22"/></g>
    <g ${LAYER}><path d="M30 17 H45 M30 22 H45 M30 27 H40" stroke="#efe3c6" stroke-width="2"/><rect x="8" y="19" width="12" height="6" fill="#d9c49a"/></g>`,
};
const FILTER = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="wb-cut" x="-20%" y="-20%" width="140%" height="140%">
  <feMorphology in="SourceAlpha" operator="dilate" radius=".55" result="d"/><feFlood flood-color="#4a3122" flood-opacity=".8"/><feComposite in2="d" operator="in" result="line"/>
  <feGaussianBlur in="SourceAlpha" stdDeviation=".9" result="b"/><feOffset in="b" dx=".9" dy="1.3" result="o"/><feFlood flood-color="#3a1e0a" flood-opacity=".38"/><feComposite in2="o" operator="in" result="sh"/>
  <feMerge><feMergeNode in="sh"/><feMergeNode in="line"/><feMergeNode in="SourceGraphic"/></feMerge></filter></svg>`;
let filterAdded = false;
export function cardIcon(key) {
  if (!filterAdded && typeof document !== 'undefined') { filterAdded = true; const d = document.createElement('div'); d.innerHTML = FILTER; document.body.append(d.firstChild); }
  const span = document.createElement('span');
  span.className = 'ico';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 52 46">${ICONS[key]}</svg>`;
  return span;
}
