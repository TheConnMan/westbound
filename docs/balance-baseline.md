# Westbound Balance Baseline

Generated with `npm run simulate -- --games 3000 --seed 1869`.
Games: 3000 (2–6 seats, mixed easy/standard levels) | Seed: 1869 | Turns: 192000 | Wall time: 68.21s
Verification: 0 rejected turns, 0 ledger/score arithmetic errors, 0 replay divergences (3000/3000 full replays matched).
## Bot Timing & Level Strength
- easy: 96000 turns, avg 1.072 ms, p95 3.756 ms, max 135.82 ms
- standard: 96000 turns, avg 3.010 ms, p95 7.222 ms, max 296.36 ms
- mixed tables: standard win rate 37.2% (avg score 166.4) vs easy 12.8% (avg score 139.8)
## Wins by Turn Position (Seat Index)
| Seats | Games | Seat 0 | Seat 1 | Seat 2 | Seat 3 | Seat 4 | Seat 5 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 600 | 49.9% | 50.1% | — | — | — | — |
| 3 | 600 | 31.8% | 33.3% | 34.9% | — | — | — |
| 4 | 600 | 30.2% | 21.6% | 24.8% | 23.5% | — | — |
| 5 | 600 | 23.3% | 19.3% | 19.8% | 20.1% | 17.5% | — |
| 6 | 600 | 18.3% | 15.5% | 17.8% | 13.3% | 17.2% | 18.0% |
## Wins by Home City
| Home | Appearances | Win Rate | Expected (Fair) | Delta | Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| omaha | 3000 | 32.1% | 29.0% | +3.1pp | 145.7 |
| sacramento | 3000 | 28.6% | 29.0% | -0.4pp | 145.1 |
| kansas_city | 2400 | 20.5% | 23.8% | -3.3pp | 150.9 |
| los_angeles | 1800 | 22.0% | 20.6% | +1.4pp | 161.7 |
| fort_worth | 1200 | 17.8% | 18.3% | -0.6pp | 166.8 |
| portland | 600 | 13.4% | 16.7% | -3.2pp | 164.4 |
## Route Competition
- Total track builds: 113896 (38.0/game)
- Contested builds (rival on same corridor or adjacent segment): 64435 (56.6%)
  - Rival already on parallel lane: 37738 (33.1%)
  - Rival already on adjacent segment: 62946 (55.3%)
- Games with at least one contested build: 2916/3000 (97.2%)
## Freight & Repeat Local Share
- Total shipments: 143562 (47.9/game)
- Local shipments: 31039 (21.6% of all shipments)
- Repeat local shipments (2nd+ shipment of same local contract by a seat): 17055 (11.9% of all shipments, 54.9% of local)
- Regional shipments: 112523 (78.4% of all shipments)
## Debt & Distress
- Seats ever issuing a bond: 4730/12000 (39.4%), avg peak bonds: 0.48
- Seats hitting arrears: 247/12000 (2.1%)
- Seats hitting 6 bonds: 1/12000 (0.0%)
- Distressed seats (ever arrears or 6 bonds): 247/12000 (2.1%); finished distressed: 6/12000 (0.1%)
- Games with any distressed seat: 241/3000 (8.0%)
## Score Spread
| Seats | Avg Winner | Avg 2nd | Avg Last | Avg 1st–2nd | Avg 1st–Last |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 137.0 | 104.6 | 104.6 | 32.4 | 32.4 |
| 3 | 153.3 | 129.5 | 106.4 | 23.8 | 47.0 |
| 4 | 180.4 | 155.4 | 113.6 | 25.0 | 66.8 |
| 5 | 197.5 | 175.0 | 121.5 | 22.6 | 76.1 |
| 6 | 219.0 | 194.8 | 126.6 | 24.1 | 92.4 |
- Overall 1st–Last spread: median 61, p90 109 | All-seat score range: 8 to 310
## Town & Track Growth per Round
- Final tracks / seat by table size: 2p: 12.66, 3p: 12.26, 4p: 11.23, 5p: 9.86, 6p: 8.92 (4–6 seat avg: 9.85)
| Round | Avg Total Tracks | Tracks / Seat | Avg Owned Towns | Avg Town Levels | Town Levels / Seat |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 5.0 | 1.25 | 4.0 | 7.6 | 1.90 |
| 1 | 8.4 | 2.11 | 4.0 | 9.8 | 2.45 |
| 2 | 11.9 | 2.98 | 4.5 | 10.7 | 2.67 |
| 3 | 16.1 | 4.03 | 4.8 | 11.5 | 2.88 |
| 4 | 19.0 | 4.75 | 4.9 | 12.4 | 3.10 |
| 5 | 23.2 | 5.80 | 5.2 | 12.8 | 3.20 |
| 6 | 26.4 | 6.61 | 5.5 | 13.4 | 3.35 |
| 7 | 29.6 | 7.39 | 5.9 | 14.2 | 3.55 |
| 8 | 31.2 | 7.80 | 6.0 | 14.5 | 3.62 |
| 9 | 33.4 | 8.34 | 6.5 | 15.4 | 3.84 |
| 10 | 35.2 | 8.80 | 7.0 | 16.3 | 4.09 |
| 11 | 37.0 | 9.24 | 7.9 | 17.6 | 4.40 |
| 12 | 37.4 | 9.34 | 8.0 | 17.6 | 4.41 |
| 13 | 38.6 | 9.66 | 8.0 | 17.7 | 4.42 |
| 14 | 40.3 | 10.06 | 8.0 | 17.7 | 4.43 |
| 15 | 42.0 | 10.49 | 8.6 | 18.3 | 4.57 |

## Tuning Changes

1. **Multi-turn bot planning first (`packages/engine/src/bots/`):** Replaced myopic regional progress scoring with remaining-cost NPV planning over top regional routes, added frontier-node pull for crews (including passes and junctions), added `build` and `repayBond` to the depth-1 beam, and switched bond evaluation from hold-forever interest to a realistic temporary financing horizon. On unmodified rules this lifted Sacramento and Los Angeles slightly and moved regional share from 14.1% to 17.6%, confirming that rules numbers—not bot myopia—were the primary bottleneck.
2. **Spring-only local contracts & expanded regional market:** Local contracts now publish only in spring (once per chapter) at a uniform `$2` base payout, while 6 of 16 regional contracts draw every round. Replacing 1-hop `Dodge City -> Pueblo` with longer cross-map corridors (including `Los Angeles -> Sacramento`, `San Diego -> Tucson`, `Los Angeles -> El Paso`, `Fort Worth -> Santa Fe`, `Sacramento -> Boise`, and `Helena -> Spokane`) shifted freight from 73.0% repeat local to 73.9% regional and gave Pacific starts real routes to race for.
3. **Compressed terrain costs & double-track trunk capacity:** Lowered tier costs from `$2 / $4 / $7` (bridge `+$2`) to `$1 / $2 / $4` (bridge `+$1`, spring flood still `+$2`), added double-track (`P`) lanes on non-pass, non-ROW trunk corridors (89 total edges while keeping all 9 snowy Tier-3 passes, Cajon/Tehachapi, and treaty routes single-lane), and removed winter closure (`H`) from dry southern California passes (`Cajon Pass`, `Tehachapi Pass`). This lifted end-of-game track growth from 4.57 to 11.34 segments/seat (11.01 across 4–6 seat games, with 6p at 10.34).
4. **Rebalanced start pairs & city values:** Moved Fort Worth's opening spur from `Dodge City` to `El Paso` so it competes in the Southwest instead of stacking on Kansas City's front yard, and raised city values to a 3–6 scale (giving Los Angeles 6 and coastal/hub cities 5) so reaching new cities pays back track costs across the map. Every home city now sits within ±4.1pp of fair win rate across 2–6 seats.
5. **Tighter liquidity, trimmed town rent & per-bond interest:** Lowered starting cash from `$20` to `$5`, changed town development to Office `$2`, later `$1` (`$0` rent) -> Depot `$3` (`$1` rent) -> Elevator/Yard `$3` (`$1` rent, `+$2` matching freight bonus), and simplified bond interest to `$1` per outstanding bond. Passive town rent no longer swamps railroad building, bond usage rose from 17.5% to 39.0% of seats, and 2.1% of seats (8.3% of games) experience temporary arrears before recovering.
6. **Cheaper Offices:** after the first pass, Office cost dropped from `$2` to `$1`. With Offices paying no rent, bots had stopped founding towns beyond their home (4.2 owned towns per game); at `$1` they own about 9 per game, with home fairness and track growth unchanged. Town building is part of the intended campaign feel.
7. **Rolling regional contract market (`westbound-v3`):** Under strict alternation (`westbound-v2`), seat 0 won 53.3%–69.3% at 3–6 seats while the last seat won 0.0%–5.0%. A diagnostic run with unlimited contracts removed the skew immediately (4p dropped from 70.0%–0.0% to 27.5%–23.5%), confirming that refreshing once-per-round regional contracts at round start gave seat 0 first pick of the best contracts every round. Replaced the round-start regional refresh with a rolling 6-contract regional market: fulfilled regional contracts are replaced after each turn from the remaining regional templates (and if none are shipped on a turn, the oldest regional contract expires and is replaced), while spring local contracts continue to post in spring. Turn-position spread across 2–6 seats dropped from 0.0%–69.3% (up to +44.3pp from fair) to within ±5.2pp of 1/N at every table size (2p: 49.9%/50.1%, 3p: 31.8%–34.9%, 4p: 21.6%–30.2%, 5p: 17.5%–23.3%, 6p: 13.3%–18.3%), and every home city returned within ±3.3pp of fair.

## Balance Takeaways

1. **Strict alternation is fair across 2 to 6 seats (`westbound-v3`):** With the rolling regional contract market, no seat has structural first pick of fresh contracts. Every seat position at every table size from 2 to 6 sits within ±5.2pp of 1/N while keeping strict alternation (no seat ever takes two turns in a row).
2. **All six home cities sit within ±3.3pp of fair:** `omaha` (+3.1pp), `sacramento` (-0.4pp), `kansas_city` (-3.3pp), `los_angeles` (+1.4pp), `fort_worth` (-0.6pp), and `portland` (-3.2pp) are all competitive across 2–6 seats.
3. **Sustained railroad expansion and contestation:** Lines grow every season through round 15, averaging 9.85 segments/seat in 4–6 seat games with 56.6% of builds contested (97.2% of games).
4. **Regional freight drives the economy with healthy debt tension:** Regional shipments represent 78.4% of deliveries (repeat local freight down to 11.9%), 39.4% of seats issue at least one bond, and 2.1% of seats experience temporary arrears (0.1% finish distressed).
5. **Watchlist for first human playtest:** Watch whether exterior towns feel worth founding at `$1` with no Office rent.
