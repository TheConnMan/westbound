// Westbound board demo (board.html): the board module with a fixture replay and a minimal paper overlay.
// Query flags: season=spring|summer|autumn|fall|winter, phone, noreplay, sketch, reduced, capture (no autoplay; the
// test drives the clock through window.__demo), noui.
import { createBoard } from './board.js';
import { perfRequested } from './perf-flag.js';
import { seatStyle } from './palette.js';
import { MAP } from './map.js';
import { formatMoney } from '../../../packages/engine/src/money.ts';
import fixture from './fixtures/replay.json';

const Q = new URLSearchParams(location.search);
const flag = (k) => Q.has(k) && Q.get(k) !== '0';
const CAPTURE = flag('capture'), NOUI = flag('noui');

const state = { ...fixture.state, ...(Q.get('season') ? { season: Q.get('season') } : {}) };
// a winter board shows the H segments closed
if (state.season === 'winter' && !state.closedEdgeIds?.length) state.closedEdgeIds = [...MAP.edges.values()].filter((e) => e.winter).map((e) => e.id);
const seatsBy = new Map(fixture.seats.map((s) => [s.seat, s]));
const SEASON_NAMES = { spring: 'Spring', summer: 'Summer', autumn: 'Fall', fall: 'Fall', winter: 'Winter' };

// ---- the paper overlay: a season strip, the turn, a ledger slip, three paper buttons ----
const CSS = `
#wb { position: fixed; inset: 0; pointer-events: none; font: 15px/1.35 Georgia, 'Times New Roman', serif; color: #4a3122; z-index: 5; }
#wb * { box-sizing: border-box; }
.wb-strip { position: absolute; left: 0; right: 0; top: 0; padding: calc(env(safe-area-inset-top) + 9px) 14px 12px; display: flex; align-items: center; gap: 10px;
  background: #eddcbb; clip-path: polygon(0 0, 100% 0, 100% 86%, 96% 92%, 91% 87%, 84% 93%, 76% 88%, 69% 94%, 61% 88%, 52% 93%, 44% 87%, 36% 93%, 27% 88%, 19% 94%, 11% 88%, 4% 93%, 0 88%);
  filter: drop-shadow(0 2px 1.2px rgb(74 44 30 / .45)); }
.wb-season { font-weight: 600; text-transform: uppercase; letter-spacing: .16em; font-size: 13px; }
.wb-year { font-style: italic; font-size: 18px; opacity: .9; }
.wb-turn { margin-left: auto; display: flex; align-items: center; gap: 7px; font-size: 12.5px; }
.wb-turn b { text-transform: uppercase; letter-spacing: .1em; font-size: 11.5px; }
.wb-ledger { position: absolute; left: 10px; bottom: calc(env(safe-area-inset-bottom) + 64px); width: 212px; padding: 9px 12px 8px; background: #f1e7cf;
  border-radius: 3px 5px 4px 6px; box-shadow: 0 0 0 1px rgb(74 49 34 / .7), 1px 2px 1.5px rgb(74 44 30 / .45), 6px 10px 16px rgb(74 44 30 / .22); transform: rotate(-1deg);
  background-image: repeating-linear-gradient(transparent 0 21px, rgb(138 160 184 / .35) 21px 22px); }
.wb-ledger h2 { margin: 0 0 3px; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .16em; }
.wb-ledger ol { margin: 0; padding: 0; list-style: none; }
.wb-ledger li { display: flex; gap: 6px; align-items: center; font-size: 12.5px; line-height: 22px; }
.wb-ledger li .amt { margin-left: auto; font-style: italic; font-weight: 600; }
.wb-ledger li .amt.neg { color: #8e2f22; }
.wb-ledger:empty { display: none; }
.wb-btns { position: absolute; right: 10px; bottom: calc(env(safe-area-inset-bottom) + 12px); display: flex; gap: 8px; pointer-events: auto; }
.wb-btns button { font: 600 11.5px Georgia, serif; text-transform: uppercase; letter-spacing: .12em; color: #4a3122; background: #eddcbb; border: 0; padding: 10px 13px; border-radius: 3px 5px 4px 6px;
  box-shadow: inset 1px 1px 0 rgb(247 238 219 / .8), 0 0 0 1px rgb(74 49 34 / .78), 1px 2px 0 1px #cdb48a, 1px 3px 2px rgb(74 44 30 / .4); cursor: pointer; }
.wb-btns button:active { transform: translateY(1px); }
.wb-tip { position: absolute; left: 50%; top: calc(env(safe-area-inset-top) + 62px); transform: translateX(-50%) rotate(.6deg); padding: 5px 11px; background: #f1e7cf; font-style: italic; font-size: 13px;
  box-shadow: 0 0 0 1px rgb(74 49 34 / .6), 1px 2px 1.5px rgb(74 44 30 / .4); opacity: 0; transition: opacity .3s; white-space: nowrap; }
.wb-tip.on { opacity: 1; }
`;
const flagSvg = (seat) => {
  const s = seatStyle(seat), P = { triangle: '0,0 18,6 0,12', swallowtail: '0,0 18,0 12,6 18,12 0,12', square: '0,0 16,0 16,12 0,12', tongue: '0,0 12,0 Q19,6 12,12 L0,12', twin: '0,0 16,3 0,6 16,9 0,12', diamond: '0,6 9,0 18,6 9,12' }[s.pennant];
  const shape = P.includes('Q') ? `<path d="M${P}Z" fill="${s.ink}"/>` : `<polygon points="${P}" fill="${s.ink}"/>`;
  return `<svg width="20" height="14" viewBox="-1 -1 20 14" aria-hidden="true">${shape}</svg>`;
};
let ui = null;
function mountUI() {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'wb';
  el.innerHTML = `<div class="wb-strip"><span class="wb-season"></span><span class="wb-year"></span><span class="wb-turn"></span></div>
    <div class="wb-tip"></div><div class="wb-ledger"></div>
    <div class="wb-btns"><button data-a="replay">Replay</button><button data-a="skip">Skip</button><button data-a="sketch">Sketch</button></div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const lines = [];
  return {
    el,
    season(season, year) { $('.wb-season').textContent = SEASON_NAMES[season] || season; $('.wb-year').textContent = year ?? ''; },
    turn(seat) { const s = seatsBy.get(seat); $('.wb-turn').innerHTML = s ? `${flagSvg(seat)}<span><b>${s.name}</b> to play</span>` : ''; },
    ledger(ev) {
      const s = seatsBy.get(ev.owner), amt = ev.cashDelta || 0;
      lines.unshift(`<li>${flagSvg(ev.owner)}<span>${s?.name.split(' ')[0] ?? 'Seat ' + ev.owner} · ${ev.reason}</span><span class="amt ${amt < 0 ? 'neg' : ''}">${amt < 0 ? '−' : '+'}${formatMoney(Math.abs(amt))}</span></li>`);
      lines.length = Math.min(lines.length, 5);
      $('.wb-ledger').innerHTML = `<h2>Ledger</h2><ol>${lines.join('')}</ol>`;
    },
    clearLedger() { lines.length = 0; $('.wb-ledger').innerHTML = ''; },
    tip(text) { const t = $('.wb-tip'); t.textContent = text || ''; t.classList.toggle('on', !!text); },
    on(fn) { el.querySelector('.wb-btns').addEventListener('click', (e) => { const a = e.target.closest('button')?.dataset.a; if (a) fn(a); }); },
  };
}

// ---- the demo's draft for seat 0: build over Sherman Summit, make North Platte a depot ----
const DRAFT = [{ type: 'Build', crewId: 0, edgeId: 'cheyenne~sherman_summit#1', cost: 6 }, { type: 'Develop', townId: 'north_platte', improvement: 'depot', cost: 3 }];
const legalFor = (nodeId) => {
  const edgeIds = (MAP.adj.get(nodeId) || []).map((x) => x.id ?? x).filter((id) => MAP.edges.has(id));
  const nodeIds = [...new Set(edgeIds.flatMap((id) => { const e = MAP.edges.get(id); return [e.a, e.b]; }))].filter((n) => n !== nodeId);
  return { edgeIds, nodeIds };
};

const board = await createBoard(document.getElementById('board'), {
  phone: flag('phone') ? true : undefined,
  state,
  reducedMotion: flag('reduced') ? true : undefined,
  onEvent(ev) {
    if (!ui) return;
    if (ev.type === 'roundOpened') ui.season(ev.season, ev.year);
    if (ev.type === 'turnOpened') ui.turn(ev.nextSeat);
    if (ev.type === 'ledgerChanged') ui.ledger(ev);
    if (ev.type === 'gameEnded') { const w = ev.standings?.[0]; ui.tip(w ? `${seatsBy.get(w.seat)?.name} leads the standings` : 'Game over'); }
  },
});

if (!NOUI) { ui = mountUI(); ui.season(state.season, 1867); ui.turn(0); }
board.onTap((hit) => {
  if (!ui) return;
  if (!hit) { ui.tip(''); board.highlight(null); return; }
  if (hit.kind === 'crew') { ui.tip(`${seatsBy.get(hit.owner)?.name ?? 'Seat ' + hit.owner}, crew ${hit.crewId + 1} at ${MAP.nodes.get(hit.nodeId)?.name}`); board.highlight(legalFor(hit.nodeId)); }
  else if (hit.kind === 'node') { ui.tip(hit.name); board.highlight({ nodeIds: [hit.nodeId] }); }
  else { const e = MAP.edges.get(hit.edgeId); ui.tip(`${MAP.nodes.get(e.a).name} to ${MAP.nodes.get(e.b).name}${hit.owner != null ? `, ${seatsBy.get(hit.owner)?.name}` : ''}${hit.closed ? ', closed' : ''}`); board.highlight({ edgeIds: [hit.edgeId] }); }
});

let sketched = false;
async function replay() {
  board.clearSketch(); board.highlight(null); sketched = false;
  board.setState(state); board.focusSeat(0); ui?.clearLedger(); ui?.season(state.season, 1867); ui?.turn(0);
  return board.play(fixture.events);
}
function sketch() {
  if (sketched) { board.commitSketch(); sketched = false; return; }
  board.skip(); board.setState(state);
  board.sketch(DRAFT, { seat: 0 });
  board.highlight(legalFor('north_platte'));
  const a = MAP.nodes.get('sherman_summit'), b = MAP.nodes.get('north_platte');
  board.flyTo({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 + 4 }, board.phone ? 122 : 104);
  sketched = true;
}
ui?.on((a) => { if (a === 'replay') replay(); else if (a === 'skip') board.skip(); else if (a === 'sketch') sketch(); });

if (perfRequested()) import('./perf.js').then((m) => m.mountPerf(board));

window.__board = board;
window.__demo = {
  fixture, state, replay, sketch,
  /** advance the board clock by sec in fixed steps (stops the real-time loop); renders once at the end */
  step: (sec, fps = 60) => board.stage.stepFixed(sec, fps),
  /** step until the n-th beat of a type has run frac of its length */
  stepToBeat(type, n = 0, frac = 0.5, { fps = 60, max = 120, fromEnd = null, mark = null } = {}) {
    const st = board.stage, rp = board.replayer;
    let guard = 0;
    const found = () => rp.run?.timeline.filter((b) => b.type === type)[n];
    while (!found() && rp.playing && guard++ < max * fps) st.stepFixed(1 / fps, fps, { render: false });
    const b = found(); if (!b) return null;
    const span = mark && b.marks?.[mark] ? b.marks[mark] : [b.t0, b.t0 + b.dur];
    const target = fromEnd != null ? span[1] - fromEnd : span[0] + (span[1] - span[0]) * frac;
    if (target > st.time) st.stepFixed(target - st.time, fps);
    return { ...b, time: st.time };
  },
  ready: true,
};

if (flag('sketch')) sketch();
else if (!flag('noreplay') && !CAPTURE) setTimeout(() => replay(), 700);
