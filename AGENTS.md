# Westbound

A turn-based railroad building game set in the US West, 1865 to 1895, for 2 to 6 seats in any mix of humans and AIs, on phones and desktops in the browser. It plays like a turn-by-turn campaign map: one seat takes its turn at a time, asynchronous like a word game with friends (your move, a notification, you open it, you watch what everyone did since your last look, you move). Each round is one season; every seat takes one turn per season. The feel to aim for is a Total War style campaign map (territory, towns you develop, crews moving across the map, rivals, deals) in a casual, short-turn form. Hosted on Cloudflare.

The game is an original work in the rail-building and campaign-strategy genres. Borrow mechanics freely; never copy names, maps, rules text, art or wording from any existing game.

## Sources of truth

1. `docs/research/` holds the research reports that started the project (sync engine, papercraft board, game design). They are input, not spec; game-design.md was written for simultaneous orders and is superseded on turn structure.
2. `docs/PLAN.md` is the build plan: packages, dependency order, risks.
3. `docs/RULES.md` is the rules spec the engine implements. Rule changes update RULES.md and the tests in the same commit.

## Decisions so far

1. Turns are sequential: one seat acts at a time, in seat order, the starting seat rotating each season. AI seats take their turn immediately on the server. Watching other seats' turns replay as papercraft animation is the core moment of the game.
2. Rules run on a node and segment graph: cities plus pass and junction nodes, joined by segments with a terrain tier. Regions are drawn as terrain dressing and may carry scoring; hexes carry no rules.
3. Server: one Durable Object per game (seats, turn log, snapshots, alarm for turn deadlines and reminders, WebSocket Hibernation) plus one directory Durable Object for accounts, sessions, lobby tokens and the per-user game index. Auth and invites are adapted from the fourward repo (`worker/fourward-data.ts`), generalized to N seats with one reusable lobby link per game. Seats can be human or AI and swap when a human drops.
4. Client: plain Vite plus three.js (no React, no shadcn), papercraft kit from https://github.com/xikhar/papercraft (MIT) vendored under `client/vendor/papercraft/`, a thin DOM overlay in the kit's paper UI style. Render on demand.
5. The engine is pure: `applyTurn(state, seat, actions, seed) -> { state, events }`. The events are what the client animates; server, client replay and bots share it.
6. Versioned schema migrations in every Durable Object from the first commit.

## Architecture

Hexagonal. `packages/engine/` is the domain: map data, state, action validation, turn application, scoring, bots. It imports no framework, network, storage or Cloudflare code. `server/` holds the Worker and Durable Object adapters; it depends on the engine only through a `GameRules` port so the sync layer can be tested with a fake game. `client/` holds the three.js and DOM adapters. Each composition root (Worker entry, client main) is the only place that wires ports to adapters. Every driven port has a fake adapter for tests.

## Scope

Start simple, playtest, then add depth. v1 is the map graph, crews that move and lay track, towns you develop with a small build tree, contracts and income, seasons with one or two simple effects each, debt, a fixed end with scoring, and basic free-text chat between human seats. Agents, injunctions, charters, rate wars, and structured deals are later work, added only after playtests show they are needed. LLM chat for AI seats is a stretch for v1: build it right after human chat if it stays small (an LLM behind the server's `ChatResponder` port, replies grounded in public game state and the bot's real next actions, with a spend cap and the key as a Worker secret); otherwise it waits.

## Git

Public repo at github.com/TheConnMan/westbound. Local merge mode: feature work happens on branches in worktrees (`git worktree add -b <feature> ../westbound-<feature> main`), the main thread reviews and merges them on the host, and pushes `main` after the full suite passes. Because the repo is public, never write home directory paths, hostnames, usernames, tailnet addresses or host-only tool names into any file; scratch output goes outside the repo.

## Tests

1. Engine: `node --test` unit tests, plus a bot-versus-bot simulation harness that plays thousands of seeded games and reports seat win rates, contest rate and economy blowups.
2. Server: Miniflare tests for lobby claim, turn submission and order, stale-turn rejection, deadline alarm, AI turns, and seat swap to AI.
3. Client: headless captures at 390x844 and 1440x900 with playwright-core and the system Chrome on every visual change; look at them before calling a visual change done.
