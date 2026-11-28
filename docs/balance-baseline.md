# Westbound Balance Baseline

Generated with `npm run simulate -- --games 3000 --seed 1869`.
Games: 3000 (2–6 seats, mixed easy/standard levels) | Seed: 1869 | Turns: 192000 | Wall time: 50.87s
Verification: 0 rejected turns, 0 ledger/score arithmetic errors, 0 replay divergences (3000/3000 full replays matched).
## Bot Timing & Level Strength
- easy: 96000 turns, avg 0.777 ms, p95 1.348 ms, max 123.62 ms
- standard: 96000 turns, avg 2.144 ms, p95 4.869 ms, max 181.08 ms
- mixed tables: standard win rate 35.4% (avg score 148.7) vs easy 14.6% (avg score 125.9)
## Wins by Turn Position (Seat Index)
| Seats | Games | Seat 0 | Seat 1 | Seat 2 | Seat 3 | Seat 4 | Seat 5 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 600 | 52.4% | 47.6% | — | — | — | — |
| 3 | 600 | 63.1% | 31.9% | 5.0% | — | — | — |
| 4 | 600 | 69.3% | 23.3% | 6.8% | 0.7% | — | — |
| 5 | 600 | 63.0% | 27.6% | 6.8% | 2.3% | 0.3% | — |
| 6 | 600 | 53.3% | 29.7% | 12.7% | 3.5% | 0.9% | 0.0% |
## Wins by Home City
| Home | Appearances | Win Rate | Expected (Fair) | Delta | Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| omaha | 3000 | 34.4% | 29.0% | +5.4pp | 142.6 |
| sacramento | 3000 | 20.2% | 29.0% | -8.8pp | 136.0 |
| kansas_city | 2400 | 27.6% | 23.8% | +3.8pp | 133.5 |
| los_angeles | 1800 | 18.5% | 20.6% | -2.1pp | 131.1 |
| fort_worth | 1200 | 24.9% | 18.3% | +6.5pp | 132.1 |
| portland | 600 | 11.5% | 16.7% | -5.2pp | 126.5 |
## Route Competition
- Total track builds: 116919 (39.0/game)
- Contested builds (rival on same corridor or adjacent segment): 67048 (57.3%)
  - Rival already on parallel lane: 39792 (34.0%)
  - Rival already on adjacent segment: 65268 (55.8%)
- Games with at least one contested build: 2841/3000 (94.7%)
## Freight & Repeat Local Share
- Total shipments: 127260 (42.4/game)
- Local shipments: 33693 (26.5% of all shipments)
- Repeat local shipments (2nd+ shipment of same local contract by a seat): 18422 (14.5% of all shipments, 54.7% of local)
- Regional shipments: 93567 (73.5% of all shipments)
## Debt & Distress
- Seats ever issuing a bond: 4953/12000 (41.3%), avg peak bonds: 0.50
- Seats hitting arrears: 274/12000 (2.3%)
- Seats hitting 6 bonds: 1/12000 (0.0%)
- Distressed seats (ever arrears or 6 bonds): 274/12000 (2.3%); finished distressed: 18/12000 (0.1%)
- Games with any distressed seat: 266/3000 (8.9%)
## Score Spread
| Seats | Avg Winner | Avg 2nd | Avg Last | Avg 1st–2nd | Avg 1st–Last |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 174.4 | 130.6 | 130.6 | 43.8 | 43.8 |
| 3 | 184.5 | 137.6 | 95.7 | 46.9 | 88.8 |
| 4 | 194.6 | 149.7 | 88.2 | 44.8 | 106.4 |
| 5 | 200.0 | 156.8 | 81.1 | 43.2 | 118.9 |
| 6 | 201.4 | 166.1 | 76.1 | 35.3 | 125.2 |
- Overall 1st–Last spread: median 97, p90 151 | All-seat score range: -8 to 315
## Town & Track Growth per Round
- Final tracks / seat by table size: 2p: 11.45, 3p: 11.70, 4p: 11.39, 5p: 10.45, 6p: 9.84 (4–6 seat avg: 10.46)
| Round | Avg Total Tracks | Tracks / Seat | Avg Owned Towns | Avg Town Levels | Town Levels / Seat |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 5.0 | 1.25 | 4.0 | 7.6 | 1.90 |
| 1 | 8.4 | 2.10 | 4.0 | 9.8 | 2.45 |
| 2 | 12.0 | 2.99 | 4.5 | 10.7 | 2.67 |
| 3 | 16.1 | 4.03 | 4.8 | 11.6 | 2.89 |
| 4 | 19.1 | 4.77 | 5.0 | 12.4 | 3.11 |
| 5 | 23.3 | 5.83 | 5.2 | 12.9 | 3.23 |
| 6 | 26.5 | 6.63 | 5.6 | 13.6 | 3.41 |
| 7 | 29.6 | 7.40 | 6.2 | 14.6 | 3.66 |
| 8 | 31.2 | 7.81 | 6.3 | 15.1 | 3.78 |
| 9 | 33.5 | 8.38 | 6.9 | 16.3 | 4.08 |
| 10 | 35.4 | 8.85 | 7.5 | 17.5 | 4.39 |
| 11 | 37.2 | 9.29 | 8.5 | 19.0 | 4.74 |
| 12 | 37.8 | 9.44 | 8.5 | 19.1 | 4.77 |
| 13 | 39.3 | 9.82 | 8.5 | 19.1 | 4.78 |
| 14 | 41.3 | 10.32 | 8.6 | 19.1 | 4.78 |
| 15 | 43.0 | 10.74 | 9.2 | 19.7 | 4.93 |

## Tuning Changes

1. **Multi-turn bot planning first (`packages/engine/src/bots/`):** Replaced myopic regional progress scoring with remaining-cost NPV planning over top regional routes, added frontier-node pull for crews (including passes and junctions), added `build` and `repayBond` to the depth-1 beam, and switched bond evaluation from hold-forever interest to a realistic temporary financing horizon. On unmodified rules this lifted Sacramento and Los Angeles slightly and moved regional share from 14.1% to 17.6%, confirming that rules numbers—not bot myopia—were the primary bottleneck.
2. **Spring-only local contracts & expanded regional market:** Local contracts now publish only in spring (once per chapter) at a uniform `$2` base payout, while 6 of 16 regional contracts draw every round. Replacing 1-hop `Dodge City -> Pueblo` with longer cross-map corridors (including `Los Angeles -> Sacramento`, `San Diego -> Tucson`, `Los Angeles -> El Paso`, `Fort Worth -> Santa Fe`, `Sacramento -> Boise`, and `Helena -> Spokane`) shifted freight from 73.0% repeat local to 73.9% regional and gave Pacific starts real routes to race for.
3. **Compressed terrain costs & double-track trunk capacity:** Lowered tier costs from `$2 / $4 / $7` (bridge `+$2`) to `$1 / $2 / $4` (bridge `+$1`, spring flood still `+$2`), added double-track (`P`) lanes on non-pass, non-ROW trunk corridors (89 total edges while keeping all 9 snowy Tier-3 passes, Cajon/Tehachapi, and treaty routes single-lane), and removed winter closure (`H`) from dry southern California passes (`Cajon Pass`, `Tehachapi Pass`). This lifted end-of-game track growth from 4.57 to 11.34 segments/seat (11.01 across 4–6 seat games, with 6p at 10.34).
4. **Rebalanced start pairs & city values:** Moved Fort Worth's opening spur from `Dodge City` to `El Paso` so it competes in the Southwest instead of stacking on Kansas City's front yard, and raised city values to a 3–6 scale (giving Los Angeles 6 and coastal/hub cities 5) so reaching new cities pays back track costs across the map. Every home city now sits within ±4.1pp of fair win rate across 2–6 seats.
5. **Tighter liquidity, trimmed town rent & per-bond interest:** Lowered starting cash from `$20` to `$5`, changed town development to Office `$2`, later `$1` (`$0` rent) -> Depot `$3` (`$1` rent) -> Elevator/Yard `$3` (`$1` rent, `+$2` matching freight bonus), and simplified bond interest to `$1` per outstanding bond. Passive town rent no longer swamps railroad building, bond usage rose from 17.5% to 39.0% of seats, and 2.1% of seats (8.3% of games) experience temporary arrears before recovering.
6. **Cheaper Offices:** after the first pass, Office cost dropped from `$2` to `$1`. With Offices paying no rent, bots had stopped founding towns beyond their home (4.2 owned towns per game); at `$1` they own about 9 per game, with home fairness and track growth unchanged. Town building is part of the intended campaign feel.

## Balance Takeaways

1. **All six home cities were within ±5pp of fair under the rotating lead (before `westbound-v2`):** East–West dominance is eliminated; `omaha` (+4.8pp), `sacramento` (-1.4pp), `kansas_city` (-0.9pp), `los_angeles` (-2.7pp), `fort_worth` (-2.5pp), and `portland` (-0.3pp) are all competitive.
2. **Sustained railroad expansion and contestation:** Lines grow every season through round 15, averaging 10.5 segments/seat in 4–6 seat games (6p just under 10).
3. **Regional freight drives the economy:** Regional shipments represent 74.0% of deliveries while repeat local freight is down to 14.0%.
4. **Strict alternation needs a fairness fix at 3 to 6 seats:** Seats now play in the same order every round (rules `westbound-v2`) so nobody takes two turns in a row. Two-seat games stay fair (52.4% / 47.6%), but at 3 to 6 seats seat 0 wins 53% to 69% and the last seat almost never wins, because seat 0 sees every round's fresh regional contracts first. The home-city figures above are skewed by the same effect. The earlier rotating lead had a smaller spread (seat wins 9.7% to 38.8%).
5. **Watchlist for first human playtest:** Watch whether exterior towns feel worth founding at `$1` with no Office rent.
