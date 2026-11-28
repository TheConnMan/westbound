# Playtest

This is the first human playtest. Run two games, then read them with the report tool. One game is live: everyone plays at the same time, on phones and on desktops, with some seats left to the AI. The other game is async: the same mix of humans and AI seats, played over several days, each person taking a turn when they can.

## What each player does

1. Open the link the host sends.
2. Register an account.
3. Join the lobby from that link.
4. Play when it is your seat. On the live game, stay for the session. On the async game, come back when it is your turn.
5. Use the game chat to talk with the other human seats.

## What the maintainer records

The server keeps the games. The maintainer does not need a seat. Set the Worker secret `ADMIN_TOKEN` to a long random string. On the machine that builds the report, set `WESTBOUND_ADMIN_TOKEN` to that same string. The token is not a flag and the report does not write it to disk.

1. `npm run playtest:report -- --base <url> --list` lists recent games (id, title, status, seats, turn, created time, last activity).
2. `npm run playtest:report -- --base <url> --game <id> [--out <dir>]` writes `report.json` and `report.md` for that game. It works while the game is in progress and after it ends.

The report replays the recorded turns and compares them with `docs/balance-baseline.md`. It includes route choices, town upgrades, income by source, debt, and standings printed with `formatMoney`. It also includes the gap between turns, taken from each turn's `completedAt` (for a human seat, that gap is how long that player took), a count of turns by kind (human, AI, timeout), and each seat's replay acknowledgement when the game list includes it.

## Questions to answer from the evidence

1. Did players found towns away from home at $1 with no Office rent? In 4-seat and 6-seat games, did going first late (seat 3 in those sizes) take the valuable shared regional contracts in round 15? Those are the baseline watchlist items.
2. Do four chapter years, 2 action points, and 16 rounds fit a turn on a phone, the pace of the live game, and an async game that people actually finish?
3. Against the seeded bot baseline, do cash, costs, town income, scores, contract selection, payouts, debt, and city values feel right with humans? Do opening spurs and rotation seats stay fair? Does repeat local freight, or sitting on cash, crowd out building? How often do players compete for the same routes?
4. Note where the provisional nation overlays, the right-of-way fee, or the history cards came up. A cultural reviewer still has to review those before public release. The playtest does not close that review.
