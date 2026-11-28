# Westbound client: look mock

`mock/` is a static three.js scene that fixes the look of the game before the real client exists: a slice of the campaign map from Denver and Cheyenne west over the Rockies to Ogden and Salt Lake City, in pop-up papercraft, with a six second replay of a rival's turn and the paper UI overlay for your own turn. It is built on the papercraft kit (MIT), vendored under `vendor/papercraft/` with its license, and three.js r187 from npm.

## Serve

```sh
cd client
npm install
npm run serve            # static server for client/ on PORT, default 8890
```

Open `http://localhost:8890/mock/`. Query flags combine:

1. `season=autumn|winter|summer` picks the palette and light. Autumn is the base "Survey Atlas" look.
2. `phone` forces the phone budget (DPR cap 1.5, 2048 shadow map, fewer PCSS and lens taps). A viewport whose short side is under 600 px gets it anyway.
3. `noreplay` opens on the settled board, skipping the rival's turn.
4. `t0=<seconds>` delays the replay start.
5. `noui` hides the paper overlay.
6. `nobake` keeps every card as its own mesh, for comparing draw calls.
7. `top` looks straight down, for checking the layout of the map.

The page exposes `window.__papercraft` (`restart()`, `step(seconds)`, `look(x, z, dist, y)`, `stats`) and `window.__westbound` (bake stats, piece counts, the replay timeline).

## Capture

With the server running:

```sh
node mock/capture.mjs <outDir> [stills|metrics|video|all] \
  [--base=http://localhost:8890/mock/] [--chrome=/usr/bin/google-chrome] [--ffmpeg=ffmpeg] [--convert=convert]
```

1. `stills` writes phone and desktop autumn, phone winter and summer, two phone frames mid-replay (track inking over the pass, then the depot rising), and a close-up of Laramie and Sherman Pass.
2. `metrics` writes `metrics.json` and `metrics-nobake.json`: draw calls and triangles on the settled board and mid-replay, live frame time during the replay, CPU submit time, frames rendered while idle, canvas size and build time.
3. `video` renders the replay at 30 fps on the phone layout into `replay-frames/`, then `replay-phone.webm` (VP9 through ffmpeg; frames are piped as JPEG so the minimal ffmpeg build that ships with Playwright works) and `replay-phone.gif` (ImageMagick).

Headless Chrome without a GPU renders through SwiftShader, so build and frame times from these captures are software GL numbers. Draw calls and triangle counts are the same on a device.

## How it stays inside the phone budget

1. Render on demand. The harness renders only while a hinge moves, a cue is pending, or the camera eases. After the replay the page draws nothing until something changes.
2. Bake. Once the board has settled, `mock/bake.js` packs every static card's print into one atlas page, rewrites UVs, moves per-card tint into vertex colours and merges the board into one mesh with one paper material. About 560 cards become two draw calls per pass. When the replay ends, its pieces are baked the same way into a second small page.
3. Phone settings. DPR capped at 1.5, a 2048 shadow map with fewer soft-shadow samples, a cheaper lens pass (no AO, no chromatic fringe, 24 blur taps).

## Files

1. `mock/world.js` holds the map data and the three season palettes; pure data.
2. `mock/pieces.js` holds the painters and cut outlines for every card (ranges, pines, buildings, the viaduct, pennants, crews).
3. `mock/scene.js` builds the printed ground, places the pieces, runs the replay timeline, and carries the paper spec at its top.
4. `mock/ui.js` is the paper overlay: season and turn line, the "since your last turn" sheet, the action cards.
5. `mock/harness.js` is the kit's popup-3d harness with a DPR cap, render on demand and draw call stats added.
6. `mock/bake.js` is the static board baker.

# Westbound client: the board

`src/board/` is the real game board, built with Vite and three.js r187 (no framework) on the same papercraft kit and the
look the mock fixed. It covers the whole map from the engine's map data, takes a view model from the client, replays
engine events and draws drafts.

## Run

```sh
cd client
npm install
npm run dev              # Vite dev server; open /board.html
npm run build            # builds the demo into dist/
npm run test:board <outDir> [--chrome=/usr/bin/google-chrome] [--budget=150] [--only=phone-autumn,metrics]
```

`board.html` is the demo. It loads `src/board/fixtures/replay.json` (fall and winter 1867 for three seats, every replay
event type) and takes query flags: `season=spring|summer|autumn|fall|winter`, `phone`, `noreplay`, `sketch` (a draft
with pencil and printed costs), `reduced` (reduced motion), `capture` (no autoplay; tests drive the clock through
`window.__demo`) and `noui`.

`test:board` serves `dist/` (building it when missing), captures phone (390x844) and desktop (1440x900) stills with
playwright-core and a system Chrome (`--chrome`, then `$CHROME`, then `/usr/bin/google-chrome`), and writes
`metrics.json`: draw calls for every still, the maximum over every sampled frame of the fixture replay, the settled
board after it, live frame time and idle frames. It exits non-zero when any of those exceeds the budget (150 draw
calls). Headless Chrome renders through SwiftShader, so frame times are indicative only; draw calls are exact.

## API

```js
import { createBoard } from './src/board/board.js';
const board = await createBoard(container, { phone, state, reducedMotion, onEvent(ev, vm), onTap(hit, x, y) });
board.setState({ season, closedEdgeIds, seats: [{ seat, name }], track: [{ edgeId, owner }],
                 towns: [{ townId, owner, improvement }], crews: [{ owner, crewId, nodeId }] });
await board.play(events);      // replay events; resolves { timeline, vm } when settled
board.skip();                  // jump the running replay to its settled end
board.sketch([{ type: 'Build', crewId, edgeId, cost }, { type: 'Move', crewId, edgePath, cost },
              { type: 'Develop', townId, improvement, cost }, { type: 'Ship', contractId, edgeIds, payout }], { seat });
board.clearSketch(); await board.commitSketch();
board.pick(x, y);              // { kind: 'crew', owner, crewId, nodeId } | { kind: 'node', nodeId, name } | { kind: 'edge', edgeId, owner, closed } | null
board.onTap(fn);               // returns an unsubscribe function
board.highlight({ nodeIds, edgeIds }); board.highlight(null);
board.flyTo(nodeIdOrXZ, dist); board.focusSeat(seat); board.overview();
board.reducedMotion = true;    // camera cuts, pieces stand without springing
board.stats(); board.dispose();
```

Improvements are `office`, `depot`, `grain_elevator` and `freight_yard`; a town adds cards as it grows. Seasons are
`spring`, `summer`, `autumn` (or `fall`) and `winter`. Every seat has a colour and a printed shape (pennant cut,
emblem, tie pattern), see `palette.js`.

## Files

1. The map (nodes, segments, regions, contract terminals) is the engine's map data, imported from
   `packages/engine/src/map-data.ts` by relative path; Vite compiles the TypeScript. Money on the board (sketch cost
   slips, ledger slips) goes through the engine's `formatMoney`, so every amount is a round multiple of $10,000.
2. `layout.js` holds the presentation coordinates for every node and the geography (rivers, lakes, ranges, patches,
   labels, the Lakota and Eastern Shoshone overlays). `map.js` turns the engine's map and the layout into lanes and
   bridges; a city prints at a size from its score value.
3. `palette.js` holds the four season palettes and lights and the six seat styles. `pieces.js` holds every card's
   outline and painter.
4. `ground.js` prints the plat; `scenery.js` places the season's standing cards; `bake.js` merges cards into atlas
   pages and chunked meshes.
5. `stage.js` is the renderer, light, lens, camera controller, clock and sound. `state.js` keeps the pieces that
   follow the view model; `overlay.js` prints track, closures, highlights and sketches as ribbons; `replay.js` turns
   events into beats; `board.js` is the public module; `demo.js` drives `board.html`.

## Performance readout (`?perf`)

Add `?perf` to any game URL, or to `board.html`, to pin a small paper slip to the top left (under the top line, clear of the
action cards at the bottom). `?perf` is remembered for the browser session, so it survives the app's client-side navigation;
`?perf=0` turns it off. Without it nothing is loaded and nothing runs per frame.

It shows the device pixel ratio the page reports and the one the renderer draws at, the canvas size, the quality tier,
draw calls and triangles of the last rendered frame, the GPU renderer string (when WebGL exposes it) and a short user agent.
Frame times are measured only while the board animates: the board renders on demand, so an idle tick breaks the chain and
the pause before a gesture is never counted. Median, 95th percentile and worst are shown over the last 120 frames and over
the whole session, with the number of frames measured.

**Bench** runs one fixed 8 second path (a slow pan over the whole map, then a zoom into Cheyenne) and shows its own
frames, median, 95th, worst and most draw calls, with the package 7 gate (150 draws or fewer, median under 33 ms; a run
under 10 frames reads "too few frames"). The camera returns to where it was. To compare two phones: open the game or
`board.html?perf&phone`, wait for the board to settle, press Bench once and screenshot. The fold button on the slip
hides everything but the Bench button. Headless Chrome on software GL manages about one frame a second, so its numbers
only prove the readout works.

# Westbound client: the game

`index.html` is the game client (`src/app/`): sign in, the inbox of your games, lobbies, and the game screen with the
board. `main.js` is its composition root; the Api and Live ports are in `ports.js`, their adapters in `adapters/`.

## The game screen

1. Opening a game replays every turn since your last look: from the later of your last submitted turn and your
   acknowledged replay cursor, starting from the server's snapshot at that turn. The camera flies to each action; Skip
   is always on screen, and List opens the plain list of the turns' events. The replay is acknowledged
   (`POST /api/games/:id/replay-ack`) when it completes or is skipped, and "Since your last turn" then sums up who
   built, shipped and earned what.
2. On your turn the client runs the engine itself on the server's snapshot: `previewTurn` gives the legal next
   actions and each action's events and cost. Tap a crew to see its moves (ringed places) and builds (dashed
   segments); tap one for a pencil sketch with its cost and an action card; Confirm inks it in. The cards start the
   same flows (Lay Track, Move Crew, Develop, Ship Freight with the contracts tray and its route previews); bonds are
   in the ledger behind your cash in the top line. Two actions make a turn; End Turn (or Pass) sends it with
   `expectedTurn`, `requestId` and `rulesVersion`.
3. The draft is kept in local storage until the turn changes, so a reload keeps it. If the game moved under a draft
   (another tab, a deadline), the client refreshes, replays what happened, and keeps the draft only if it is still
   your turn and the engine still accepts it.
4. While others play, their turns replay live as the WebSocket reports them. Standings (from `score`) are a button
   in the top line; the final standings open when the game ends. Every amount on screen goes through the engine's
   `formatMoney`.

`src/app/play/model.js` is the pure part (engine state to board view model, replay window, event sentences, drafts,
standings) with unit tests in `test/unit/model.test.js`; `src/app/ui/play.js` drives the board and the paper overlay.

## Tests

```sh
npm run test:client <outDir>            # unit tests, then the browser end to end run with captures
npm run test:client -- --no-captures    # the same without screenshots, for a fast check
```

The end to end run starts `wrangler dev` of `server/` and the Vite dev server, then drives accounts through sign in,
invite, chat, a turn with a build and a shipment, the other account's replay and turn summary, a reload that keeps a
draft, a stale draft refused after another tab sent the turn, and the standings. It captures each step at 390x844
and 1440x900. Set `WB_CHROME` to pick the Chrome binary.
