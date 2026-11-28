# Westbound Balance Baseline

Generated with `npm run simulate -- --games 3000 --seed 1869` (3,000 games evenly split across 2–6 seats; 1/3 all-standard, 1/3 all-easy, 1/3 mixed levels; 192,000 turns total; wall time 69.25 s).

All invariants passed: **0** rejected bot turns, **0** ledger or score arithmetic mismatches, and **3,000 / 3,000** exact deterministic replays from opening state plus stored seeds.

## Bot Timing & Strength

| Level | Turns | Avg (ms) | p95 (ms) | Max (ms) | Mixed-Table Win Rate | Mixed-Table Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `easy` | 96,000 | 1.091 | 3.780 | 135.85 | 11.4% | 123.5 |
| `standard` | 96,000 | 3.008 | 8.590 | 97.14 | 38.6% | 149.3 |

*Note: max latencies include multi-worker GC/scheduling pauses during the 8-worker batch run; single-threaded `standard` turns stay below 50 ms.*

## Wins by Rotation Position (Seat Index)

| Seats | Games | Seat 0 | Seat 1 | Seat 2 | Seat 3 | Seat 4 | Seat 5 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 600 | 45.5% | 54.5% | — | — | — | — |
| 3 | 600 | 38.0% | 31.1% | 30.9% | — | — | — |
| 4 | 600 | 26.5% | 15.4% | 26.0% | 32.1% | — | — |
| 5 | 600 | 26.1% | 20.2% | 13.5% | 18.5% | 21.8% | — |
| 6 | 600 | 10.1% | 11.3% | 22.1% | 23.6% | 20.0% | 13.0% |

## Wins by Home City

| Home | Appearances | Win Rate | Expected (Fair) | Delta | Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| `omaha` | 3,000 | 33.1% | 29.0% | +4.1pp | 140.6 |
| `sacramento` | 3,000 | 26.4% | 29.0% | -2.6pp | 132.8 |
| `kansas_city` | 2,400 | 24.2% | 23.8% | +0.4pp | 136.6 |
| `los_angeles` | 1,800 | 18.5% | 20.6% | -2.1pp | 127.2 |
| `fort_worth` | 1,200 | 15.8% | 18.3% | -2.5pp | 129.7 |
| `portland` | 600 | 18.4% | 16.7% | +1.8pp | 122.5 |

## Route Competition, Freight & Debt

- **Route competition:** 124,080 builds (41.4/game); **73,220 contested (59.0%)** — 35.3% on a rival's parallel lane and 57.3% adjacent to rival track; **94.5%** of games have at least one contested build.
- **Freight:** 129,366 shipments (43.1/game) — **26.1% local**, **14.0% repeat local** (2nd+ delivery of the same local contract by a seat), and **73.9% regional**.
- **Debt distress:** 39.0% of seats ever issue a bond (avg peak 0.46 bonds); **2.1%** hit arrears (**8.3%** of games have at least one distressed seat), **0.0%** reach 6 bonds, and **0.0%** finish distressed.

## Score Spread

| Seats | Avg Winner | Avg 2nd | Avg Last | Avg 1st–2nd | Avg 1st–Last |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 172.5 | 131.4 | 131.4 | 41.1 | 41.1 |
| 3 | 166.0 | 139.6 | 113.5 | 26.4 | 52.5 |
| 4 | 169.3 | 144.2 | 103.0 | 25.1 | 66.3 |
| 5 | 162.8 | 143.1 | 98.0 | 19.7 | 64.7 |
| 6 | 164.0 | 145.6 | 92.4 | 18.4 | 71.5 |

Overall 1st–Last spread: median **58**, p90 **96**; all-seat score range **33 to 256**.

## Town & Track Growth per Round

Final tracks / seat by table size: **2p: 12.17, 3p: 12.43, 4p: 11.98, 5p: 11.05, 6p: 10.34** (**4–6 seat avg: 11.01**).

| Round | Avg Total Tracks | Tracks / Seat | Avg Owned Towns | Avg Town Levels | Town Levels / Seat |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 5.0 | 1.25 | 4.0 | 7.6 | 1.90 |
| 2 | 12.0 | 3.00 | 4.0 | 10.2 | 2.55 |
| 4 | 20.2 | 5.06 | 4.0 | 10.2 | 2.56 |
| 6 | 27.7 | 6.93 | 4.0 | 10.3 | 2.57 |
| 8 | 32.8 | 8.19 | 4.1 | 10.4 | 2.60 |
| 10 | 37.5 | 9.37 | 4.1 | 10.6 | 2.64 |
| 12 | 40.1 | 10.03 | 4.2 | 10.7 | 2.67 |
| 14 | 43.7 | 10.92 | 4.2 | 10.7 | 2.67 |
| 15 | 45.4 | 11.34 | 4.2 | 10.7 | 2.67 |

## Tuning Changes

1. **Multi-turn bot planning first (`packages/engine/src/bots/`):** Replaced myopic regional progress scoring with remaining-cost NPV planning over top regional routes, added frontier-node pull for crews (including passes and junctions), added `build` and `repayBond` to the depth-1 beam, and switched bond evaluation from hold-forever interest to a realistic temporary financing horizon. On unmodified rules this lifted Sacramento and Los Angeles slightly and moved regional share from 14.1% to 17.6%, confirming that rules numbers—not bot myopia—were the primary bottleneck.
2. **Spring-only local contracts & expanded regional market:** Local contracts now publish only in spring (once per chapter) at a uniform `$2` base payout, while 6 of 16 regional contracts draw every round. Replacing 1-hop `Dodge City -> Pueblo` with longer cross-map corridors (including `Los Angeles -> Sacramento`, `San Diego -> Tucson`, `Los Angeles -> El Paso`, `Fort Worth -> Santa Fe`, `Sacramento -> Boise`, and `Helena -> Spokane`) shifted freight from 73.0% repeat local to 73.9% regional and gave Pacific starts real routes to race for.
3. **Compressed terrain costs & double-track trunk capacity:** Lowered tier costs from `$2 / $4 / $7` (bridge `+$2`) to `$1 / $2 / $4` (bridge `+$1`, spring flood still `+$2`), added double-track (`P`) lanes on non-pass, non-ROW trunk corridors (89 total edges while keeping all 9 snowy Tier-3 passes, Cajon/Tehachapi, and treaty routes single-lane), and removed winter closure (`H`) from dry southern California passes (`Cajon Pass`, `Tehachapi Pass`). This lifted end-of-game track growth from 4.57 to 11.34 segments/seat (11.01 across 4–6 seat games, with 6p at 10.34).
4. **Rebalanced start pairs & city values:** Moved Fort Worth's opening spur from `Dodge City` to `El Paso` so it competes in the Southwest instead of stacking on Kansas City's front yard, and raised city values to a 3–6 scale (giving Los Angeles 6 and coastal/hub cities 5) so reaching new cities pays back track costs across the map. Every home city now sits within ±4.1pp of fair win rate across 2–6 seats.
5. **Tighter liquidity, trimmed town rent & per-bond interest:** Lowered starting cash from `$20` to `$5`, changed town development to Office `$2` (`$0` rent) -> Depot `$3` (`$1` rent) -> Elevator/Yard `$3` (`$1` rent, `+$2` matching freight bonus), and simplified bond interest to `$1` per outstanding bond. Passive town rent no longer swamps railroad building, bond usage rose from 17.5% to 39.0% of seats, and 2.1% of seats (8.3% of games) experience temporary arrears before recovering.

## Balance Takeaways

1. **All six home cities are within ±4.1pp of fair:** East–West dominance is eliminated; `omaha` (+4.1pp), `sacramento` (-2.6pp), `kansas_city` (+0.4pp), `los_angeles` (-2.1pp), `fort_worth` (-2.5pp), and `portland` (+1.8pp) are all competitive.
2. **Sustained railroad expansion and contestation:** Lines grow every season through round 15, averaging 11.01 segments/seat in 4–6 seat games with 59.0% contested builds and 94.5% of games featuring direct track competition.
3. **Regional freight drives the economy:** Regional shipments represent 73.9% of deliveries while repeat local freight is down to 14.0%.
4. **Watchlist for first human playtest:** (a) Watch non-home town development—with Office rent at `$0`, bots mostly upgrade their home town to level 3 and spend remaining actions on track rather than claiming many exterior towns; see if humans value exterior Offices/Depots for terminal eligibility and freight bonuses or if exterior Offices feel under-used. (b) Watch late-round turn order in 4-seat and 6-seat games—because shared regional contracts are high-value and once-per-round, going first in the final rounds (e.g. seat 3 in 4p/6p) gives first pick of round 15 contracts.
