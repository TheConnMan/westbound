# Westbound sync server

The Worker handles HTTP and WebSocket entry points. The Directory Durable Object stores accounts, session hashes, lobby link hashes, push subscriptions, and each member's game index. A SQLite-backed Game Durable Object owns each game's seats, moves, snapshots, and chat. The Directory applies numbered SQL migrations on open; Game objects apply migrations on validated creation and when opening an existing game, returning 404 without writing for unknown game IDs.

## Local development

Use Node 22.12 or later in the Node 22 series. From `server/` run `npm ci`, `npm run typecheck`, and `npm test`. The tests run the Worker and SQLite Durable Objects in Miniflare with a fake notifier. `npm run dev` starts Wrangler locally.

Set `PUBLIC_ORIGIN` to the browser origin. The Worker checks it on writes and WebSocket upgrades and uses it to generate invite links. `CLIENT_IP_HEADER` defaults to `CF-Connecting-IP`. Behind a CDN, choose a header set to one client IP by the trusted edge. The edge must overwrite incoming values and direct traffic must go through the trusted ingress.

Set the Worker secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` to enable push. Use base64url VAPID keys and a `mailto:` or HTTPS subject. Browser clients get the public key from `/api/push/key`. The `GameRules` and `Notifier` ports live in `src/domain/ports.ts`. The Worker composition root in `src/index.ts` wires the Westbound rules engine (`westboundRules`), VAPID notifier, and no-op `ChatResponder`.

## API

JSON writes have a 16 KiB limit. Responses use JSON except for WebSocket upgrades. Errors use `{ code, error }`. Authenticated routes accept the Secure, HttpOnly, SameSite=Lax `westbound_session` cookie or a bearer session token. The cookie value is the bearer token.

1. `GET /api/health` returns `{ ok: true }`.
2. `POST /api/auth/register` takes `{ username, displayName, password }` and returns `201 { user }`. `POST /api/auth/login` takes `{ username, password }` and returns `{ user }`. Both set the session cookie. `POST /api/auth/logout` revokes the presented session and deletes push subscriptions registered by that session. `GET /api/me` returns `{ user }`.
3. `GET /api/games` returns `{ games }` for the signed-in user. Each index row has `id`, `title`, `status`, `currentSeat`, `yourSeat`, and `lastActivity`.
4. `POST /api/games` takes `{ title, seatCount, aiSeats?, config? }` and returns `201 { game, inviteUrl }`. An AI seat entry is `{ seat, level? }`. The creator sits at seat 0. The rules adapter receives `{ seatCount, options }`, with `config` passed as `options`. A user may host at most 10 waiting or active games (`409 hosted_game_limit`) and create at most 20 games per hour (`429 rate_limited`).
5. `GET /api/lobbies/:token` is public and returns `{ gameId, title, openSeats, seatCount }`. `POST /api/lobbies/:token/claim` assigns the signed-in user the first vacant human seat and returns `{ game }`. A duplicate claim or an unavailable link returns 409. The link in `inviteUrl` uses `/join/:token` on the browser origin.
6. `POST /api/games/:id/lobby` rotates or reopens the link and returns `{ game, inviteUrl }`. `DELETE /api/games/:id/lobby` closes it and returns `{ game }`. The host can do either while the game is waiting. `POST /api/games/:id/start` takes `{ fillWithAi?, aiLevel? }`. With `fillWithAi: true`, it fills vacancies before starting. Any claim or creation that fills all seats starts the game automatically.
7. `GET /api/games/:id` returns `{ game }`. The view includes `id`, `title`, `hostId`, `status`, `rulesVersion`, `state`, `scores`, `seats`, `yourSeat`, `currentSeat`, `expectedTurn`, `round`, `deadline`, `revision`, `lastActivity`, and `lobbyOpen`. A seat has `seat`, `kind`, `userId`, `aiLevel`, `status`, `missedTurns`, and `reclaimPending`. The view includes `legalActions` if the rules adapter supports it and the viewer is the current human player. A waiting or completed game has no current seat, expected turn, or deadline. Deadlines and timestamps are Unix milliseconds.
8. `POST /api/games/:id/turns` takes `{ expectedTurn, actions, requestId?, rulesVersion? }` and returns `{ game }`. A stale turn, wrong seat, elapsed deadline, or supplied rules version mismatch returns 409. Illegal actions return 422. A `requestId` makes exact repeats by the same member return the original committed view. Reusing the ID with a different expected turn, actions, or rules version returns 409. Check `revision` before displaying a retried response over a newer view.
9. `POST /api/games/:id/reclaim` queues a dropped member to regain control at their next turn boundary and returns `{ game }`.
10. `GET /api/games/:id/events?since=N` returns `{ turns, latestTurn, hasMoreTurns }`. Each completed turn carries `turn`, `round`, `seat`, `kind`, `actions`, `seed`, `events`, and `completedAt`. The `kind` is `human`, `ai`, or `timeout`. Fetch `GET /api/games/:id/snapshot?turn=N` for `{ turn, rulesVersion, state }` after turn N. Omit `turn` for the latest snapshot or use 0 for the opening state.
11. `POST /api/games/:id/messages` takes `{ text }` and returns `201 { message }`. A message has `id`, `seat`, `userId`, `text`, and `sentAt`. `GET /api/games/:id/messages?sinceId=N` returns `{ messages, hasMoreMessages }`. Text is plain text. Clients should render it as text.
12. `GET /api/games/:id/poll?since=N&sinceId=M` returns the view, turn events, and chat from one read. Both cursors are exclusive and default to 0. Each page contains up to 100 turns and up to 100 messages. Advance each cursor using the last item delivered in that stream, then repeat while its `hasMore` field is true.
13. `GET /api/push/key` returns `{ publicKey }`. `POST /api/push/subscriptions` takes the browser's `PushSubscription.toJSON()` and returns `201 { ok: true }`. `DELETE /api/push/subscriptions` takes `{ endpoint }`. Push payloads carry `type` (`your_turn` or `deadline_soon`), `gameId`, `turn`, `deadline`, `title`, `body`, and `url`.

## WebSocket

Connect to `/ws/games/:id` using the session cookie or bearer authentication. The server authenticates on connect and attaches the user ID, session hash, and connection time to the socket. Close the socket when signing out. To bound post-logout exposure without cross-object revocation, any socket older than one hour is closed (code `4001`) on the next broadcast; clients should reconnect to re-validate their session and poll for missed updates.

1. `{ type: "game.ready", gameId, revision, latestTurn, yourSeat }` acknowledges the connection.
2. `{ type: "game.updated", gameId, revision, latestTurn }` signals a change. Poll with your last applied turn and chat cursors to recover missed data on connect, on change, or about every 30 seconds when disconnected.
3. `{ type: "chat.message", gameId, revision, message }` delivers a stored message live. Deduplicate by message ID and use the poll cursor to fill any gap.
4. The literal string `ping` receives `pong` while the object is hibernating. Send writes over HTTP.

## Decisions

1. Seats are zero-based. The server numbers rounds and turns from 1. Turn 0 means the opening snapshot. In each round every seat plays once, and the starting seat advances by one. When the rules accept an empty action list, it advances the engine as a pass. Every adapter must support that pass. Seeds are unsigned 32-bit integers derived deterministically via HMAC-SHA-256 from a per-game secret master seed (never returned to clients) and the turn number. The server stores each committed turn's derived seed for replay and pins the rules version when creating the lobby.
2. The default human turn is 12 hours, with a reminder one hour before expiry and an AI takeover after two consecutive misses. `TURN_DURATION_MS`, `REMINDER_LEAD_MS`, and `MAX_MISSED_TURNS` override those defaults for newly created games. A successful human turn or a reclaim resets the miss count. The AI controller uses the standard level and preserves the original user as occupant.
3. The game transaction owns claims and lobby changes. The Directory holds a projection of the current link hash and membership. A game alarm retries a failed projection, and the Directory ignores older revisions. The Worker returns a shareable link when it creates or rotates it. The Worker stores only the hash.
4. Consecutive AI turns run inline in batches of up to 24. The game alarm immediately continues a longer chain. Push delivery is best effort. The Directory removes expired subscriptions and limits outbound delivery to recognized browser push providers.
5. Seated users can chat while waiting, playing, or after game over. A human can still chat while an AI controls their dropped seat. The limit is five messages per user per game in a rolling ten-second window and 500 Unicode code points per message. The chat responder hook is a no-op in this release.
6. The authentication and invite patterns come from the Fourward repo. Each password uses six chained PBKDF2-SHA-256 operations of 100,000 iterations. Sessions expire after 30 days. The IP-based controls allow ten registration attempts per hour and sixty login attempts per fifteen minutes. Eight password failures for a username and IP lock that pair for fifteen minutes.
