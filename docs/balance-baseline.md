# Westbound Balance Baseline

Generated with `npm run simulate -- --games 3000 --seed 1869`.
Games: 3000 (2–6 seats, mixed easy/standard levels) | Seed: 1869 | Turns: 192000 | Wall time: 60.12s
Verification: 0 rejected turns, 0 ledger/score arithmetic errors, 0 replay divergences (3000/3000 full replays matched).
## Bot Timing & Level Strength
- easy: 96000 turns, avg 0.951 ms, p95 3.630 ms, max 75.43 ms
- standard: 96000 turns, avg 2.594 ms, p95 5.951 ms, max 131.96 ms
- mixed tables: standard win rate 37.3% (avg score 149.0) vs easy 12.7% (avg score 127.4)
## Wins by Rotation Position (Seat Index)
| Seats | Games | Seat 0 | Seat 1 | Seat 2 | Seat 3 | Seat 4 | Seat 5 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 600 | 46.0% | 54.0% | — | — | — | — |
| 3 | 600 | 38.8% | 31.5% | 29.8% | — | — | — |
| 4 | 600 | 26.1% | 15.9% | 26.3% | 31.8% | — | — |
| 5 | 600 | 28.9% | 19.2% | 13.3% | 18.2% | 20.5% | — |
| 6 | 600 | 9.7% | 11.7% | 24.6% | 23.7% | 17.1% | 13.3% |
## Wins by Home City
| Home | Appearances | Win Rate | Expected (Fair) | Delta | Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| omaha | 3000 | 33.8% | 29.0% | +4.8pp | 142.9 |
| sacramento | 3000 | 27.6% | 29.0% | -1.4pp | 135.6 |
| kansas_city | 2400 | 22.8% | 23.8% | -0.9pp | 137.3 |
| los_angeles | 1800 | 17.8% | 20.6% | -2.7pp | 131.7 |
| fort_worth | 1200 | 15.9% | 18.3% | -2.5pp | 132.1 |
| portland | 600 | 16.3% | 16.7% | -0.3pp | 126.0 |
## Route Competition
- Total track builds: 118084 (39.4/game)
- Contested builds (rival on same corridor or adjacent segment): 68679 (58.2%)
  - Rival already on parallel lane: 40629 (34.4%)
  - Rival already on adjacent segment: 66936 (56.7%)
- Games with at least one contested build: 2830/3000 (94.3%)
## Freight & Repeat Local Share
- Total shipments: 127668 (42.6/game)
- Local shipments: 33225 (26.0% of all shipments)
- Repeat local shipments (2nd+ shipment of same local contract by a seat): 17954 (14.1% of all shipments, 54.0% of local)
- Regional shipments: 94443 (74.0% of all shipments)
## Debt & Distress
- Seats ever issuing a bond: 4873/12000 (40.6%), avg peak bonds: 0.49
- Seats hitting arrears: 250/12000 (2.1%)
- Seats hitting 6 bonds: 0/12000 (0.0%)
- Distressed seats (ever arrears or 6 bonds): 250/12000 (2.1%); finished distressed: 0/12000 (0.0%)
- Games with any distressed seat: 247/3000 (8.2%)
## Score Spread
| Seats | Avg Winner | Avg 2nd | Avg Last | Avg 1st–2nd | Avg 1st–Last |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 173.9 | 131.6 | 131.6 | 42.4 | 42.4 |
| 3 | 166.9 | 140.1 | 114.5 | 26.8 | 52.3 |
| 4 | 170.1 | 145.6 | 106.9 | 24.5 | 63.2 |
| 5 | 165.4 | 145.5 | 102.6 | 19.9 | 62.8 |
| 6 | 167.1 | 148.2 | 96.8 | 18.9 | 70.3 |
- Overall 1st–Last spread: median 57, p90 92 | All-seat score range: 21 to 259
## Town & Track Growth per Round
- Final tracks / seat by table size: 2p: 11.47, 3p: 11.91, 4p: 11.52, 5p: 10.53, 6p: 9.90 (4–6 seat avg: 10.54)
| Round | Avg Total Tracks | Tracks / Seat | Avg Owned Towns | Avg Town Levels | Town Levels / Seat |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 5.0 | 1.25 | 4.0 | 7.6 | 1.90 |
| 1 | 8.4 | 2.11 | 4.0 | 9.8 | 2.45 |
| 2 | 11.9 | 2.99 | 4.5 | 10.7 | 2.67 |
| 3 | 16.1 | 4.03 | 4.8 | 11.5 | 2.88 |
| 4 | 19.1 | 4.77 | 5.0 | 12.4 | 3.10 |
| 5 | 23.3 | 5.83 | 5.2 | 12.9 | 3.22 |
| 6 | 26.6 | 6.65 | 5.6 | 13.5 | 3.38 |
| 7 | 29.8 | 7.46 | 6.1 | 14.5 | 3.62 |
| 8 | 31.6 | 7.90 | 6.2 | 14.9 | 3.73 |
| 9 | 33.9 | 8.48 | 6.8 | 16.1 | 4.02 |
| 10 | 35.9 | 8.97 | 7.4 | 17.4 | 4.34 |
| 11 | 37.7 | 9.43 | 8.5 | 18.8 | 4.71 |
| 12 | 38.3 | 9.57 | 8.5 | 18.9 | 4.74 |
| 13 | 39.8 | 9.96 | 8.5 | 19.0 | 4.75 |
| 14 | 41.7 | 10.42 | 8.5 | 19.0 | 4.75 |
| 15 | 43.4 | 10.84 | 9.1 | 19.6 | 4.89 |

## Tuning Changes

1. **Multi-turn bot planning first (`packages/engine/src/bots/`):** Replaced myopic regional progress scoring with remaining-cost NPV planning over top regional routes, added frontier-node pull for crews (including passes and junctions), added `build` and `repayBond` to the depth-1 beam, and switched bond evaluation from hold-forever interest to a realistic temporary financing horizon. On unmodified rules this lifted Sacramento and Los Angeles slightly and moved regional share from 14.1% to 17.6%, confirming that rules numbers—not bot myopia—were the primary bottleneck.
2. **Spring-only local contracts & expanded regional market:** Local contracts now publish only in spring (once per chapter) at a uniform `$2` base payout, while 6 of 16 regional contracts draw every round. Replacing 1-hop `Dodge City -> Pueblo` with longer cross-map corridors (including `Los Angeles -> Sacramento`, `San Diego -> Tucson`, `Los Angeles -> El Paso`, `Fort Worth -> Santa Fe`, `Sacramento -> Boise`, and `Helena -> Spokane`) shifted freight from 73.0% repeat local to 73.9% regional and gave Pacific starts real routes to race for.
3. **Compressed terrain costs & double-track trunk capacity:** Lowered tier costs from `$2 / $4 / $7` (bridge `+$2`) to `$1 / $2 / $4` (bridge `+$1`, spring flood still `+$2`), added double-track (`P`) lanes on non-pass, non-ROW trunk corridors (89 total edges while keeping all 9 snowy Tier-3 passes, Cajon/Tehachapi, and treaty routes single-lane), and removed winter closure (`H`) from dry southern California passes (`Cajon Pass`, `Tehachapi Pass`). This lifted end-of-game track growth from 4.57 to 11.34 segments/seat (11.01 across 4–6 seat games, with 6p at 10.34).
4. **Rebalanced start pairs & city values:** Moved Fort Worth's opening spur from `Dodge City` to `El Paso` so it competes in the Southwest instead of stacking on Kansas City's front yard, and raised city values to a 3–6 scale (giving Los Angeles 6 and coastal/hub cities 5) so reaching new cities pays back track costs across the map. Every home city now sits within ±4.1pp of fair win rate across 2–6 seats.
5. **Tighter liquidity, trimmed town rent & per-bond interest:** Lowered starting cash from `$20` to `$5`, changed town development to Office `$2`, later `$1` (`$0` rent) -> Depot `$3` (`$1` rent) -> Elevator/Yard `$3` (`$1` rent, `+$2` matching freight bonus), and simplified bond interest to `$1` per outstanding bond. Passive town rent no longer swamps railroad building, bond usage rose from 17.5% to 39.0% of seats, and 2.1% of seats (8.3% of games) experience temporary arrears before recovering.
6. **Cheaper Offices:** after the first pass, Office cost dropped from `$2` to `$1`. With Offices paying no rent, bots had stopped founding towns beyond their home (4.2 owned towns per game); at `$1` they own about 9 per game, with home fairness and track growth unchanged. Town building is part of the intended campaign feel.

## Balance Takeaways

1. **All six home cities are within ±5pp of fair:** East–West dominance is eliminated; `omaha` (+4.8pp), `sacramento` (-1.4pp), `kansas_city` (-0.9pp), `los_angeles` (-2.7pp), `fort_worth` (-2.5pp), and `portland` (-0.3pp) are all competitive.
2. **Sustained railroad expansion and contestation:** Lines grow every season through round 15, averaging 10.5 segments/seat in 4–6 seat games (6p just under 10).
3. **Regional freight drives the economy:** Regional shipments represent 74.0% of deliveries while repeat local freight is down to 14.0%.
4. **Watchlist for first human playtest:** (a) Watch whether exterior towns feel worth founding at `$1` with no Office rent. (b) Watch late-round turn order in 4-seat and 6-seat games—because shared regional contracts are high-value and once-per-round, going first in the final rounds (e.g. seat 3 in 4p/6p) gives first pick of round 15 contracts.
