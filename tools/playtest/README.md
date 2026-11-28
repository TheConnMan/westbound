# Playtest driver

Headless client for a Westbound server. It plays through the same HTTP API as a phone: one fresh account per human seat, a lobby join, human turns chosen by a policy, and server-side AI turns. Usernames and passwords are generated in memory for the run and are not written to disk.

## Commands

1. `npm run playtest -- --base <url> [--seats 4] [--humans 2] [--ai-level standard] [--policy standard|easy|random|greedy-town] [--seed N] [--turns N|--to-end] [--origin <origin>] [--out <dir>]`
2. `npm run playtest:local` starts the Worker on a free port, plays 4 seats and 2 humans through all 16 rounds, and stops the Worker.
3. `npm run smoke:preview -- --base <url>` plays 3 seats and 2 humans for 3 rounds. It checks the lobby claim, chat between the humans, an events-since reconnect, and the score.
4. `npm run playtest:report -- --base <url> (--list | --game <id>) [--out <dir>]` reads a game the maintainer is not seated in. `--list` prints recent games. `--game` writes the same `report.json` and `report.md` as a driver run, including turn gaps from each turn's `completedAt`. Set `WESTBOUND_ADMIN_TOKEN` in the environment to the Worker `ADMIN_TOKEN`. The token is not a flag and is not written to disk. The server must have `ADMIN_TOKEN` set, or the admin routes respond as missing.

With neither `--turns` nor `--to-end`, `playtest` plays to the end. `playtest:local` does the same unless you pass `--turns`.

## Origin

The Worker rejects a write whose Origin header is present and does not match `PUBLIC_ORIGIN`. The driver sends that origin. Pass `--origin` when it is not the origin of `--base`. For a base on localhost, if a probe with the base origin is rejected, the driver reads `PUBLIC_ORIGIN` from `server/wrangler.jsonc`. `playtest:local` always sends the origin from that file. Changing the bind port does not change `PUBLIC_ORIGIN`.

## Registration limit

The server allows 10 registration attempts for an IP each hour. A run creates one account per human seat, and a game has at most 6 seats, so one run stays under the cap. `playtest:local` uses a new local persistence directory, so its counter starts at zero. Repeated runs against one deployed Worker share the cap. A 429 from registration means the hour is full. Wait for it to roll over instead of retrying.

## Policies

`standard` and `easy` call the engine `botTurn`. `random` samples legal actions. `greedy-town` takes a town development when one is legal, and otherwise uses the easy bot. `--seed` drives those choices. The server keeps its own seed for the rules and for AI seats.

## Output

The run writes `report.json` and `report.md` under `--out`. The default directory is inside the system temp directory, outside this repo. The process exits nonzero when a check fails.
