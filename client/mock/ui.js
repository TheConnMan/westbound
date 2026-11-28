// Westbound mock: the paper UI over the board (paper-ui.md sections 3, 5, 6). Cardstock panels with a cut edge, a
// contact and a cast shadow; a torn top strip; Georgia small caps and italic numerals; ink on cream, never black or
// white; cut-paper icons of 2-3 layers. Text stays real DOM text. Nothing floats over the map but these sheets.
import { paperSheet } from 'papercraft/lib/paperkit-2d.js';
import * as P2 from 'papercraft/lib/paperkit-2d.js';

const CSS = `
:root { --ink: #4a3122; --page: #eddcbb; --page2: #e6d2ad; --core: #f7eedb; --edge: #cdb48a; --accent: #a63b2b; --accent2: #2f4d79;
  --cut: inset 1px 1px 0 rgb(247 238 219 / .8), 0 0 0 1px rgb(74 49 34 / .78), 1px 1px 0 1px rgb(74 49 34 / .78);
  --contact: 1px 2px 1.5px rgb(74 44 30 / .45); --cast: 8px 12px 18px rgb(74 44 30 / .26); }
#wb-ui { position: fixed; inset: 0; pointer-events: none; font: 15px/1.35 Georgia, 'Times New Roman', serif; color: var(--ink); z-index: 10; }
#wb-ui * { box-sizing: border-box; }
.wb-paper { background: var(--paper, none), var(--page); }
.wb-top { position: absolute; left: 0; right: 0; top: 0; padding: calc(env(safe-area-inset-top) + 8px) 14px 14px; pointer-events: auto;
  filter: drop-shadow(0 2px 1.2px rgb(74 44 30 / .45)) drop-shadow(0 8px 12px rgb(74 44 30 / .25)); }
.wb-top .strip { position: absolute; inset: 0; }
.wb-top .row { position: relative; display: flex; align-items: center; gap: 10px; }
.wb-season { display: flex; align-items: center; gap: 8px; }
.wb-season .name { font-weight: 600; text-transform: uppercase; letter-spacing: .16em; font-size: 13px; }
.wb-season .year { font-style: italic; font-size: 18px; opacity: .9; }
.wb-turn { margin-left: auto; display: flex; align-items: center; gap: 7px; text-align: right; }
.wb-turn .who { font-weight: 600; text-transform: uppercase; letter-spacing: .12em; font-size: 11.5px; line-height: 1.2; }
.wb-turn .what { font-style: italic; font-size: 12.5px; opacity: .86; }
.wb-seats { position: relative; display: flex; gap: 14px; margin-top: 7px; padding-top: 6px; border-top: 1px solid rgb(74 49 34 / .28); font-size: 11.5px; }
.wb-seat { display: flex; align-items: center; gap: 5px; opacity: .9; }
.wb-seat .cash { font-style: italic; }
.wb-seat.now { font-weight: 600; }
.wb-seat .lbl { text-transform: uppercase; letter-spacing: .12em; font-size: 10.5px; }
.wb-since { position: absolute; left: 10px; top: calc(env(safe-area-inset-top) + 98px); width: 218px; padding: 12px 13px 11px; pointer-events: auto;
  border-radius: 3px 5px 4px 6px; box-shadow: var(--cut), 1px 2px 0 var(--edge), var(--contact), var(--cast);
  transform: rotate(-1.2deg); transform-origin: 0 0; animation: wb-sheet .7s cubic-bezier(.65,0,.35,1) both; }
.wb-since::before { content: ''; position: absolute; inset: 4px; border: 1.4px solid rgb(74 49 34 / .7); outline: .6px solid rgb(74 49 34 / .45); outline-offset: -4px; pointer-events: none; }
.wb-since h2 { margin: 1px 2px 7px; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .16em; }
.wb-since ol { margin: 0; padding: 0; list-style: none; counter-reset: e; }
.wb-since li { position: relative; display: grid; grid-template-columns: 17px 1fr; gap: 4px; padding: 4px 2px; font-size: 12.5px; line-height: 1.3;
  border-top: 1px solid rgb(74 49 34 / .2); transition: opacity .35s; }
.wb-since li.blind { opacity: .3; }
.wb-since li .n { font-style: italic; opacity: .85; }
.wb-since .foot { margin: 6px 2px 0; font-size: 11px; font-style: italic; opacity: .82; }
.wb-since ol, .wb-since .foot { transform-origin: 50% 0; transition: transform .6s cubic-bezier(.34,1.3,.5,1), max-height .6s, opacity .3s; max-height: 260px; overflow: hidden; }
.wb-since.folded ol, .wb-since.folded .foot { transform: perspective(600px) rotateX(-90deg); max-height: 0; opacity: 0; margin: 0; }
.wb-since.folded h2 { margin-bottom: 0; }
.wb-since.folded h2::after { content: ' (3)'; font-style: italic; letter-spacing: .04em; text-transform: none; font-weight: 400; }
@keyframes wb-sheet { from { transform: translateY(-120%) rotate(-5deg); } }
.wb-cards { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: center; align-items: flex-end; gap: 6px;
  padding: 0 8px calc(env(safe-area-inset-bottom) + 12px); pointer-events: none; }
.wb-card { pointer-events: auto; width: 88px; padding: 8px 6px 9px; text-align: center; border-radius: 4px 5px 4px 6px; border: 0; color: var(--ink); font: inherit;
  box-shadow: var(--cut), 1px 2px 0 var(--edge), var(--contact), var(--cast); transform: translateY(calc(100% + 40px)) rotate(var(--r, 0deg));
  transition: transform .7s cubic-bezier(.34,1.32,.5,1); cursor: pointer; }
.wb-card .ico { display: block; width: 52px; height: 44px; margin: 0 auto 5px; overflow: visible; }
.wb-card .lbl { display: block; font-weight: 600; text-transform: uppercase; letter-spacing: .12em; font-size: 10.5px; line-height: 1.2; }
.wb-card .cost { display: block; margin-top: 3px; font-style: italic; font-size: 11.5px; opacity: .85; }
.wb-cards.up .wb-card { transform: translateY(var(--y, 0)) rotate(var(--r, 0deg)); }
.wb-card:active { transform: translate(1px, 2px) rotate(var(--r, 0deg)); box-shadow: var(--cut), 0 0 0 var(--edge), 1px 1px 1px rgb(74 44 30 / .45); }
.wb-card:focus-visible { outline: 2px dashed var(--ink); outline-offset: 3px; }
.wb-card.primary { background: var(--paper, none), #f0e2c2; }
@media (min-width: 700px) {
  #wb-ui { font-size: 16px; }
  .wb-top { left: 50%; right: auto; width: 640px; transform: translateX(-50%); padding: 12px 22px 16px; }
  .wb-season .name { font-size: 15px; } .wb-season .year { font-size: 21px; }
  .wb-turn .who { font-size: 13px; } .wb-turn .what { font-size: 14px; }
  .wb-seats { font-size: 13px; } .wb-seat .lbl { font-size: 11.5px; }
  .wb-since { left: 28px; top: 132px; width: 290px; padding: 16px 18px 14px; }
  .wb-since h2 { font-size: 12px; } .wb-since li { font-size: 14px; } .wb-since .foot { font-size: 12.5px; }
  .wb-cards { gap: 14px; padding-bottom: 22px; }
  .wb-card { width: 150px; padding: 12px 10px 13px; }
  .wb-card .ico { width: 78px; height: 62px; }
  .wb-card .lbl { font-size: 12.5px; } .wb-card .cost { font-size: 13.5px; }
}
@media (prefers-reduced-motion: reduce) { .wb-card, .wb-since { transition: none; animation: none; } }
`;

// cut-paper icons: 2-3 layers, each with a dark cut line and a short shadow (an SVG filter), ink never black
const LAYER = 'filter="url(#wb-cut)"';
const ICONS = {
  track: `<g ${LAYER}><rect x="6" y="6" width="40" height="34" rx="5" fill="#d9c49a"/></g>
    <g ${LAYER}>${[11, 19, 27, 35].map((x) => `<rect x="${x}" y="9" width="5" height="28" rx="1.5" fill="#7a5a40"/>`).join('')}</g>
    <g ${LAYER}><rect x="4" y="14" width="44" height="3.6" rx="1.5" fill="#a63b2b"/><rect x="4" y="28" width="44" height="3.6" rx="1.5" fill="#a63b2b"/></g>`,
  depot: `<g ${LAYER}><rect x="8" y="18" width="36" height="22" fill="#d4b47c"/><path d="M5 19 L26 7 L47 19 Z" fill="#8f5a3f"/></g>
    <g ${LAYER}><rect x="22" y="27" width="8" height="13" fill="#6b4a32"/><rect x="11" y="24" width="7" height="7" fill="#f2c56b"/><rect x="34" y="24" width="7" height="7" fill="#f2c56b"/></g>
    <g ${LAYER}><rect x="16" y="12.5" width="20" height="5" fill="#efe3c6"/></g>`,
  crew: `<g ${LAYER}><rect x="6" y="28" width="40" height="5" rx="2" fill="#4b3a2c"/><circle cx="14" cy="36" r="5" fill="#3a2c22"/><circle cx="38" cy="36" r="5" fill="#3a2c22"/></g>
    <g ${LAYER}><rect x="12" y="15" width="9" height="13" rx="2" fill="#a63b2b"/><rect x="31" y="15" width="9" height="13" rx="2" fill="#a63b2b"/><path d="M10 13 L42 9 L42 11.5 L10 15.5 Z" fill="#6e5644"/></g>
    <g ${LAYER}><circle cx="16.5" cy="10.5" r="3.6" fill="#e2bf98"/><circle cx="35.5" cy="7.5" r="3.6" fill="#e2bf98"/></g>`,
  deal: `<g ${LAYER}><path d="M6 12 H46 V38 H6 Z" fill="#efe3c6"/><path d="M6 12 L26 27 L46 12" fill="#e2d1ad"/></g>
    <g ${LAYER}><path d="M6 38 L21 25 M46 38 L31 25" stroke="#b89c74" stroke-width="1.6" fill="none"/></g>
    <g ${LAYER}><circle cx="26" cy="28" r="6.5" fill="#a63b2b"/><circle cx="26" cy="28" r="3" fill="#8a2e22"/></g>`,
};
const pennantSVG = (seat, s = 18) => {
  const flag = seat.pennant === 'triangle' ? 'M3 2 L17 6 L3 10 Z' : 'M3 2 L17 2 L13 6 L17 10 L3 10 Z';
  return `<svg width="${s}" height="${s}" viewBox="0 0 18 18" aria-hidden="true"><rect x="1.6" y="1" width="1.8" height="16" rx=".8" fill="#5b4030"/><path d="${flag}" fill="${seat.ink}" stroke="rgb(58 36 24 / .8)" stroke-width=".8"/></svg>`;
};
const SEASON_ICON = {
  autumn: `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><g filter="url(#wb-cut)"><path d="M13 2 C20 6 22 14 13 24 C4 14 6 6 13 2 Z" fill="#d99b37"/></g><g filter="url(#wb-cut)"><path d="M13 5 V22" stroke="#9b4631" stroke-width="1.8"/><path d="M13 11 L8 8 M13 15 L18 12" stroke="#9b4631" stroke-width="1.4"/></g></svg>`,
  winter: `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><g filter="url(#wb-cut)">${[0, 60, 120].map((a) => `<rect x="11.6" y="2" width="2.8" height="22" rx="1.2" fill="#8ea6b8" transform="rotate(${a} 13 13)"/>`).join('')}</g><g filter="url(#wb-cut)"><circle cx="13" cy="13" r="3.4" fill="#f4f4f2"/></g></svg>`,
  summer: `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><g filter="url(#wb-cut)">${[0, 45, 90, 135].map((a) => `<rect x="11.5" y="1.5" width="3" height="23" rx="1.4" fill="#d9a441" transform="rotate(${a} 13 13)"/>`).join('')}</g><g filter="url(#wb-cut)"><circle cx="13" cy="13" r="6" fill="#e9c46a"/></g></svg>`,
};

export function mountUI({ S, SEATS, season, phone, replay }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  try { document.documentElement.style.setProperty('--paper', `url(${paperSheet({ size: 320, color: '#eddcbb', seed: 9, fibres: 1.2, mottle: 0.05 }).toDataURL()})`); } catch { /* fibre is optional */ }
  const root = document.createElement('div'); root.id = 'wb-ui';
  const you = SEATS.you, rival = SEATS.rival, label = S.label, year = S.year;
  root.innerHTML = `
  <svg width="0" height="0" style="position:absolute"><filter id="wb-cut" x="-20%" y="-20%" width="140%" height="140%">
    <feMorphology in="SourceAlpha" operator="dilate" radius=".55" result="d"/><feFlood flood-color="#4a3122" flood-opacity=".8"/><feComposite in2="d" operator="in" result="line"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation=".9" result="b"/><feOffset in="b" dx=".9" dy="1.3" result="o"/><feFlood flood-color="#3a1e0a" flood-opacity=".38"/><feComposite in2="o" operator="in" result="sh"/>
    <feMerge><feMergeNode in="sh"/><feMergeNode in="line"/><feMergeNode in="SourceGraphic"/></feMerge></filter></svg>
  <header class="wb-top"><div class="strip wb-paper"></div>
    <div class="row">
      <div class="wb-season">${SEASON_ICON[season]}<span class="name">${label}</span><span class="year">${year}</span></div>
      <div class="wb-turn"><span class="flag">${pennantSVG(rival, 20)}</span><span><span class="who">${rival.name}</span><br><span class="what">is building</span></span></div>
    </div>
    <div class="wb-seats">
      <span class="wb-seat you">${pennantSVG(you)}<span class="lbl">${you.short}</span><span class="cash">$148k</span><span class="lbl">(you)</span></span>
      <span class="wb-seat rival now">${pennantSVG(rival)}<span class="lbl">${rival.short}</span><span class="cash">$96k</span></span>
    </div>
  </header>
  <aside class="wb-since wb-paper" aria-live="polite"><h2>Since your last turn</h2><ol>
    <li class="blind"><span>${pennantSVG(rival, 15)}</span><span>Prussian laid <i>3</i> segments over Sherman Pass</span></li>
    <li class="blind"><span>${pennantSVG(rival, 15)}</span><span>Opened a depot at Laramie</span></li>
    <li class="blind"><span>${pennantSVG(rival, 15)}</span><span>Moved a crew to the railhead</span></li>
  </ol><p class="foot">Laramie is theirs. Rawlins is still open.</p></aside>
  <nav class="wb-cards" aria-label="Your turn">
    <button class="wb-card wb-paper primary" style="--r:-4deg;--y:6px"><svg class="ico" viewBox="0 0 52 46">${ICONS.track}</svg><span class="lbl">Lay Track</span><span class="cost">$20k a segment</span></button>
    <button class="wb-card wb-paper" style="--r:-1.3deg;--y:0px"><svg class="ico" viewBox="0 0 52 46">${ICONS.depot}</svg><span class="lbl">Build Depot</span><span class="cost">$30k</span></button>
    <button class="wb-card wb-paper" style="--r:1.3deg;--y:0px"><svg class="ico" viewBox="0 0 52 46">${ICONS.crew}</svg><span class="lbl">Move Crew</span><span class="cost">2 moves</span></button>
    <button class="wb-card wb-paper" style="--r:4deg;--y:6px"><svg class="ico" viewBox="0 0 52 46">${ICONS.deal}</svg><span class="lbl">Offer Deal</span><span class="cost">to Prussian</span></button>
  </nav>`;
  document.body.appendChild(root);
  // tear the top strip's lower edge
  const strip = root.querySelector('.wb-top .strip');
  const tear = () => {
    strip.style.clipPath = 'polygon(0 0,100% 0,' + Array.from({ length: 48 }, (_, i) => { const r = P2.rng(11 + i)(); return `${(100 - i * 100 / 47).toFixed(2)}% ${(100 - (r * 7 + (i % 3) * 1.5)).toFixed(2)}%`; }).join(',') + ')';
  };
  tear(); new ResizeObserver(tear).observe(strip);
  const items = [...root.querySelectorAll('.wb-since li')], cards = root.querySelector('.wb-cards'), since = root.querySelector('.wb-since');
  const who = root.querySelector('.wb-turn .who'), what = root.querySelector('.wb-turn .what'), flag = root.querySelector('.wb-turn .flag');
  const seatYou = root.querySelector('.wb-seat.you'), seatRival = root.querySelector('.wb-seat.rival');
  let phase = null;
  return {
    at(t, TL) {
      items[0].classList.toggle('blind', t < TL.ink[0] + 0.2);
      items[1].classList.toggle('blind', t < TL.depot);
      items[2].classList.toggle('blind', t < TL.crew[0]);
      const mine = t >= TL.end;
      if (mine === phase) return;
      phase = mine;
      cards.classList.toggle('up', mine); since.classList.toggle('folded', mine && phone);
      who.textContent = mine ? 'Your turn' : rival.name; what.textContent = mine ? `${you.name}` : 'is building';
      flag.innerHTML = pennantSVG(mine ? you : rival, 20);
      seatYou.classList.toggle('now', mine); seatRival.classList.toggle('now', !mine);
    },
  };
}
