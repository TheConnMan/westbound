# Research: reusing the fourward sync engine

Source repo: the fourward repo (github.com/TheConnMan/fourward). Line numbers refer to `worker/fourward-data.ts` unless another file is named.

## 1. How fourward works

The Worker routes every `/api/*` request to one Durable Object named "global" (worker/index.ts:33-36) and everything else to the Vinext app. `FourwardData` routes by regex (109-135) and creates its schema with `CREATE TABLE IF NOT EXISTS` in the constructor (54-106). No migrations.

Accounts: register with username, display name, password (137-158), rate limited to 10 per IP per hour (143). Passwords use six chained 100k-iteration PBKDF2-SHA-256 rounds because Workers caps one call at 100k (490-506). Login does a dummy-salt hash for missing users so timing does not leak (170) and locks out after 8 failures per username and IP (414-425). Sessions are 32 random bytes stored as SHA-256, sent as HttpOnly Secure SameSite=Lax, 30 days (355-365). Bearer accepted (345). Mutations check Origin and Sec-Fetch-Site (389-395).

Invites: game creation stores the hash of a 32-byte token and returns `/join/<token>` on PUBLIC_ORIGIN (212-227). Lookup needs no auth (229-238). Claim (240-256) runs in `transactionSync`, checks `waiting` and not-own-game, sets player2, activates, nulls the hash (single use). The join page lets the invitee sign in or register first (components/join-game.tsx:20-42).

Moves: POST `{x, y, expectedVersion}` (265-297); in one sync transaction it checks active, version (optimistic concurrency, stale write becomes 409), seat, legality via replay; then win check, insert, version bump. The DO's single-threaded execution plus `transactionSync` serializes writers.

Clients poll: game page every 5 s and on focus (components/multiplayer-game.tsx:31-36), dashboard every 15 s (app/games/page.tsx:37-43). No websockets, push or email. AI is client-only minimax for solo play (app/page.tsx:93-150) and duplicates the rules.

## 2. What is reusable

Lift almost verbatim: password derivation (490-514), token and hash helpers (468-488), sessions and cookies (332-365), register, login, logout and the rate limiter (137-186, 409-440), validation, CSRF check, `readJson` with its 16 KB cap, ApiError and JSON helpers (371-407, 442-452), the client `api()` wrapper (lib/api-types.ts:35-47).

Two-player bound: `player1_id`/`player2_id`, `current_player IN (1,2)` (78-94), single `invite_hash`, `authorizedGame` (305), `publicGame` opponent and outcome (309-330), `listGames` join, the claim-activates flow, the `expectedVersion` turn guard.

Four-in-a-row only: lib/game-rules.ts, the moves table, boardFromMoves, the board UI and AI.

## 3. Generalizing to N seats and simultaneous orders

One DO per game plus a directory DO for accounts, sessions and the per-user game index. Reasons: one alarm per DO fits per-game deadlines; WebSocket Hibernation is per room; resolution and AI order generation get their own CPU budget and do not stall on PBKDF2 logins; a hot or broken game is isolated. The game DO pushes a summary row (status, phase, orders due, deadline) to the directory after each change. The Worker validates the session at the directory and forwards to the game DO with a trusted user id and seat.

Game DO schema: `seats(seat, kind human|ai, user_id, ai_profile, status active|dropped, missed_phases)`, `phases(no, status open|resolved, opened_at, deadline_at, rng_seed, result_json)`, `orders(phase_no, seat, payload_json, submitted_at)` keyed on `(phase_no, seat)`, and a state snapshot per phase.

Phase flow: on open, AI seats write orders immediately with a seeded RNG and the alarm is set to the earliest of reminder and deadline. Humans upsert orders until lock, carrying `phaseNo`. Resolve when every active human seat has submitted or the alarm fires; a missing seat holds and its `missed_phases` increments. Resolution is the pure engine function inside one transaction. Reads expose other seats' orders only for resolved phases; for the open phase, only a submitted flag per seat.

Invites: one reusable lobby token per game until all open seats fill, rotatable and closable by the host; optional reserved-seat links. Keep hash-only storage and the transactional claim (open human seat exists, user holds no seat yet).

Seat swap: the seat is the identity and the user its occupant. After K missed phases, or by host or player choice, a seat becomes AI; the original user can reclaim it at the next phase boundary. The host can fill open seats with AIs before start.

Notifications: WebSocket Hibernation for live updates with a 30 s poll fallback; Web Push with VAPID keys as a Worker secret for "phase open" and "deadline in 1 h". iOS push needs the site installed as a PWA. Email would need a new field and a provider.

## 4. Frontend stack

Fourward is Vinext 0.0.50 (pre-1.0), React 19, RSC, Tailwind 4 and 61 vendored shadcn components, all pages client-only; about 144 KB gzipped JS before game code. Recommendation: plain Vite with `@cloudflare/vite-plugin`, static assets served by the same Worker that handles `/api` and `/ws`; three.js directly, not react-three-fiber; a thin DOM overlay (Preact or none). Mobile defaults: DPR cap 2, render on demand, instanced or merged geometry, baked light where possible, KTX2 textures.

## 5. Risks and gotchas

1. PBKDF2 (7d20495): a login burns several hundred ms CPU. Keep auth off game DOs.
2. CloudFront in front (757b7ac, 13b692e): `CF-Connecting-IP` is probably the CloudFront edge, so rate limits may be shared across users; WebSockets through CloudFront need behavior config or a direct Cloudflare hostname.
3. No migrations: add a versioned migration table before first deploy; game DOs outlive code versions.
4. No sync-engine tests in fourward. Test the DOs in Miniflare and resolution as a pure function.
5. Expired sessions and login attempts are never purged; waiting games cannot be cancelled.
6. `account_id` hardcoded in wrangler.jsonc.
7. DO request CPU defaults to 30 s (up to 5 min). Keep bot search for 5 AI seats well under it.
