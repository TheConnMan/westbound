# Westbound Balance Baseline

Generated with `npm run simulate -- --games 3000 --seed 1869` (3,000 games evenly split across 2–6 seats; 1/3 all-standard, 1/3 all-easy, 1/3 mixed levels; 192,000 turns total; wall time 32.27 s).

All invariants passed: **0** rejected bot turns, **0** ledger or score arithmetic mismatches, and **3,000 / 3,000** exact deterministic replays from opening state plus stored seeds.

## Bot Timing & Strength

| Level | Turns | Avg (ms) | p95 (ms) | Max (ms) | Mixed-Table Win Rate | Mixed-Table Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `easy` | 96,000 | 0.562 | 1.126 | 54.69 | 16.9% | 138.7 |
| `standard` | 96,000 | 1.312 | 3.096 | 339.58 | 33.1% | 154.1 |

*Note: max latencies include multi-worker GC/scheduling pauses during the 8-worker batch run; single-threaded `standard` turns stay well below 50 ms.*

## Wins by Rotation Position (Seat Index)

| Seats | Games | Seat 0 | Seat 1 | Seat 2 | Seat 3 | Seat 4 | Seat 5 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 600 | 46.8% | 53.2% | — | — | — | — |
| 3 | 600 | 34.4% | 32.6% | 33.0% | — | — | — |
| 4 | 600 | 24.8% | 27.1% | 22.1% | 26.0% | — | — |
| 5 | 600 | 23.3% | 20.7% | 19.8% | 17.1% | 19.2% | — |
| 6 | 600 | 17.3% | 14.8% | 17.4% | 21.4% | 15.2% | 13.9% |

## Wins by Home City

| Home | Appearances | Win Rate | Expected (Fair) | Delta | Avg Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| `omaha` | 3,000 | 24.0% | 29.0% | -5.0pp | 154.8 |
| `sacramento` | 3,000 | 0.1% | 29.0% | -28.9pp | 124.2 |
| `kansas_city` | 2,400 | 62.2% | 23.8% | +38.4pp | 168.1 |
| `los_angeles` | 1,800 | 0.0% | 20.6% | -20.6pp | 128.2 |
| `fort_worth` | 1,200 | 58.7% | 18.3% | +40.4pp | 166.8 |
| `portland` | 600 | 13.4% | 16.7% | -3.3pp | 140.7 |

## Route Competition, Freight & Debt

- **Route competition:** 42,788 builds (14.3/game); **18,382 contested (43.0%)** — 20.5% on a rival's parallel lane and 40.0% adjacent to rival track; **81.9%** of games have at least one contested build.
- **Freight:** 177,155 shipments (59.1/game) — **85.9% local**, **73.0% repeat local** (2nd+ delivery of the same local contract by a seat), and **14.1% regional**.
- **Debt distress:** 17.5% of seats ever issue a bond (avg peak 0.17 bonds); **0.0%** hit arrears and **0.0%** reach 6 bonds.

## Score Spread

| Seats | Avg Winner | Avg 2nd | Avg Last | Avg 1st–2nd | Avg 1st–Last |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 168.3 | 128.7 | 128.7 | 39.7 | 39.7 |
| 3 | 179.9 | 159.6 | 127.8 | 20.3 | 52.1 |
| 4 | 179.2 | 159.9 | 120.1 | 19.3 | 59.1 |
| 5 | 172.6 | 155.2 | 119.1 | 17.4 | 53.4 |
| 6 | 173.9 | 157.3 | 116.6 | 16.5 | 57.3 |

Overall 1st–Last spread: median **52**, p90 **70**; all-seat score range **91 to 214**.

## Town & Track Growth per Round

| Round | Avg Total Tracks | Tracks / Seat | Avg Owned Towns | Avg Town Levels | Town Levels / Seat |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 4.7 | 1.18 | 4.0 | 8.9 | 2.22 |
| 2 | 5.7 | 1.42 | 7.3 | 17.2 | 4.30 |
| 4 | 8.9 | 2.22 | 10.4 | 23.7 | 5.91 |
| 6 | 11.6 | 2.90 | 12.1 | 27.1 | 6.78 |
| 8 | 13.8 | 3.44 | 13.4 | 29.6 | 7.40 |
| 10 | 16.0 | 4.01 | 14.3 | 31.2 | 7.81 |
| 12 | 17.2 | 4.30 | 14.7 | 31.8 | 7.95 |
| 15 | 18.3 | 4.57 | 14.7 | 31.8 | 7.95 |

## Balance Takeaways

1. **Rotation order is fair:** Starting-seat rotation keeps seat win rates close to `1 / N` across 2–6 seats.
2. **Severe East–West home imbalance:** `kansas_city` (62.2%) and `fort_worth` (58.7%) dominate while `sacramento` (0.1%) and `los_angeles` (0.0%) almost never win. Plains starts enjoy cheap tier-1 (`$2`) corridors, clustered cities for early Depot rent compounding, `$3` local cattle payouts, and the 1-edge `dodge_city -> pueblo` (`$6`) regional route; Pacific Southwest starts are walled behind `$7` winter-closed passes (`Donner`, `Tehachapi`, `Cajon`) with few cheap nearby cities.
3. **Repeat local freight crowds out regional expansion:** 73.0% of all shipments are repeat local runs on starting spurs, while only 14.1% are regional contracts.
4. **Liquidity is too abundant for debt to bite:** Starting `$20` cash plus immediate Depot rent and repeat local freight keep debt distress at 0.0% (bonds are rarely needed and arrears never trigger).
5. **Late-game town development stops by round 11:** Town levels plateau at 31.8 from round 12 onward because late upgrades cost more than remaining rent plus 1 VP.
