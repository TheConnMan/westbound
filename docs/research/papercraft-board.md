# Research: papercraft for the strategy board

Kit: https://github.com/xikhar/papercraft, MIT. Code to vendor from `skills/papercraft/assets/lib`: paperkit-3d.js (cards, hinges, crossCard, boxFold, prismFold, layeredCard, platform, enableSoftShadows PCSS, paperLights, fitShadow, PaperPost lens), paperkit-2d.js (seeded rng, shape, roughen, paperSheet, printCard, drawnPiece, layered print), paper-motion.js (FlapSpring, FixedClock, glideSchedule), paper-life.js (smoke, dust, birds), paper-sound.js (synth flaps, collector, limiter), paper-music.js (felt piano, harp, bell, score player). The popup-3d `harness.js` assumes three r187. Everything else is method (material laws, palettes, light presets, density rules, ban list). The kit knows nothing about strategy maps; pieces and prints are ours to design. Gallery images are a quality bar, never content to ship.

## Board

Closest references: gallery/range/night-country.jpg (a whole map from a high camera, rail on a printed bed, viaduct, layered hills, lit towns) and railway-rising.jpg (unbuilt land as pencil sketch, cards half risen).

The rules run on a node and segment graph (see AGENTS.md). Draw named regions as torn paper patches with pale fibrous edges; never print a visible tile grid (the skill flags it as reading like a game, not paper). A faint pencil graticule (ink alpha about 0.075) may ink in during route planning.

Terrain from the kit's vocabulary on a flat ground: ranges (Rockies, Sierra Nevada, Cascades) as 3 to 5 stepped sails per range with outcrop clusters at passes; deserts and plains as printed washes plus crosses for cactus and juniper; rivers printed; towns as box folds with false fronts. Track is printed into the page as a ribbon of ties along a polyline; only trestles, bridges and tunnel portals are built pieces.

Build lifecycle: a segment inks from pencil to colour over about 0.45 s, then its pieces rise on hinges with 8 to 15 percent overshoot, settled by about 1 s, staggered 0.05 to 0.1 s. Towns grow by adding cards beside the old ones, never by scaling. Each player's track needs a printed shape as well as a colour (pennant or tie pattern); colour alone is banned.

Camera: FOV 26 to 27 degrees, pitch about 45, small fixed yaw. The harness drag only tilts, so write our own pan and pinch through `H.setCameraController`, use `autoOpen: false` and raise builds with `H.fold`, call `fitShadow` on camera move, point the lens focus at `H.groundAt` of the view centre, extend the printed ground past the playable area (Pacific, plains east) and clamp the pan. At the widest zoom swap to a flat 2D atlas sheet.

## Mobile performance

Load cost is prints (pixels times layers, 2 to 8 ms each, up to 100 ms for big ones; the desktop template builds 400 pieces and 1000 prints in about 4.5 s). Frame cost is the DOF pass (40 taps full res), PCSS (16/24 samples on 4096), and draw calls (each card drawn three times in the main pass plus shadow; about 3000 calls for 600 cards).

Unmeasured starting budget at 390x844: DPR 1 to 1.25, under about 150 draw calls, 1024 to 2048 shadow map at PCSS 6/8, ground canvas at most 4096. Knobs: one print atlas and one shared material with merged static cards (the source game went from 400 to 660 calls to about 40); `H.printed` to stamp one print on many cards; print `res` 0.6 to 0.75 and `effects: 0` for always-blurred pieces; lens `taps: 24` or half-res DOF (needs a PaperPost patch), `ao` 0, `sharpen` 0, `chroma` 0; the kit's quality tiers (high DPR 2, 4096 shadows, MSAA 4; low DPR 1, 1024, no AO, no chroma). Turn based, so render only when something moves, update shadows only when the board changes, and cache built prints between sessions. A strategy board needs a wider sharp band (focus band about 0.45, max blur 8 to 10 px) and keeps dense dressing off the nodes players act on.

## Paper UI

No chrome: feedback lives in the scene (an inked dashed ring for selection, a pale glue tab under small pieces, the camera moving to what must be seen). Unavoidable screens are cardstock sheets with an atlas-plate neatline that slide up over 0.7 s from a 4 degree tilt and cast a shadow ahead. HTML recipes in paper-ui.md section 6: panels with cut-edge, contact and cast shadows; torn edges via clip-path from `roughen`; `.fold` hinges for accordions; `.pop` for icons; buttons that press flat by their thickness; Georgia small caps and italic numbers; 2 to 3 layer cut-paper icons; ink on cream, never black or white, body ink alpha at least 0.8, smallest label 9 px. Order cards are raised panels in a fanned row in the bottom safe area (`env(safe-area-inset-*)`, `100dvh`). Turn summary, ledger and order review are sheets. Rejected by the skill: HUD bars, floating "+1", glows, pill buttons.

## Sound

Build: one flap per gesture sized to the piece, seeded by id, through `createFlapCollector` (nearest and largest wins, at least about 0.55 s apart). Track laying: a new slide sound (untested in the kit). Turn reveal: one large flap as the results sheet slides in, then one seat per beat. Rewards: a felt-piano chord tone (high for small gains, low for a town or connection) or `player.chime`; the warm bell only for rare moments such as reaching the Pacific. Music: FeltPianoPlayer on a 16-bar score at 60 to 66 bpm, off by default, flaps 16 to 20 dB below.

## Aesthetic directions

1. Survey Atlas: golden-hour light over pale buff kraft printed like a surveyor's plat, unbuilt land as pencil; ochre, sage, rust, slate-blue stepped ranges; false-front depots, water-tower crosses, a stone viaduct.
2. High Desert Noon: hard-noon light (rose-violet fill, umber shadows) over sand with ripple marks and dry washes; sandstone red, sage, turquoise and cream; saguaro crosses, red-rock outcrops, adobe box folds, canyon trestles, dust gusts.
3. Winter Line: snow-bright light, lilac-blue shadows on blue-white ground; evergreen, barn red, brass player pieces; snow sheds over Sierra track, pine crosses, plow engines, chimney smoke; `H.mixMood` to lamp-lit night at round end. Low saturation makes six player colours harder, so shapes matter more.

Proposed (pending the owner): Survey Atlas as the base, with seasons borrowing High Desert light in summer and Winter Line in winter.

Standing check: capture a 390x844 full-board frame on every build and gate on draw calls, frame time and the kit's `measure.py` focus height.
