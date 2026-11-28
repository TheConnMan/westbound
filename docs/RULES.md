# Westbound rules

## Game and engine

Play spring, summer, fall and winter of 1867, 1869, 1873 and 1893, in that order, within the railroad era of 1865 to 1895. The years between these chapters pass without turns or upkeep. Each of the 16 rounds is one season. Aim for 6 to 12 days at about 1½ to 2½ turns per seat per day. A six-seat live game at 20 to 25 seconds per turn takes 32 to 40 minutes. Smaller tables finish faster at the same pace.

Money. Amounts in this document are engine units. Players see each unit as $10,000, so every figure on screen is a round multiple of $10,000: a seat starts with $50,000, a tier 1 segment costs $10,000, a toll is $10,000 and a bond is $50,000. Score is shown as net worth on the same scale. The engine exports `formatMoney` for display, and nothing else converts.

1. `createGame({ seatCount }, seed)` takes 2 to 6 seats and returns the opening state. Humans and AIs use the same rules, and occupancy, deadlines and chat belong to the server. Seat IDs run from 0 to N minus 1. With zero-based round `r` and slot `s`, the active seat is `s`, so seats strictly alternate in the same order every round and no seat takes two turns in a row. Absolute turn number is `r * N + s`.
2. `applyTurn(state, seat, actions, seed)` returns a new state and ordered events. A seat has 2 action points. Actions cost one point each and apply in submitted order. An empty list passes. Reject the entire turn with a `RuleError` for an ended game (`GAME_OVER`), wrong seat (`WRONG_SEAT`), malformed action (`BAD_ACTION`), overspent action budget (`ACTION_LIMIT`) or illegal action (`ILLEGAL_ACTION`). Validation and ledgers use a working copy and a rejection leaves the input unchanged.
3. `legalActions(state, seat)` lists legal actions with their parameters and returns an empty list outside that seat's turn or after the game ends. For drafting, `previewTurn(state, seat, actions)` applies the same validation and action effects, then returns the working state, remaining points and legal next actions. Preview starts from the original turn state and stops before turn and season advance. Next actions account for points spent, bonds already issued in the draft and the original crew positions. `isOver(state)` becomes true after the last slot of round 15; in the finished state `round` remains `15`, `slot` remains `N - 1`, `turn` is `16 * N`, and there is no active seat. `score(state)` returns all components and standings, including during play.
4. State is versioned JSON. Store the round, slot, finished flag, seat cash, bonds, arrears, home and crew positions, track owners, town owners and levels, and contract availability. Cash, prices and scores are integers. Use numeric order for numeric IDs and lexicographic order for string IDs when a rule calls for ID order. No clock, network, locale or ambient randomness enters the engine.
5. Seeds are unsigned 32-bit integers. Initialize xorshift32 to the seed or `0x6D2B79F5` if zero. Advance with XOR shifts left 13, unsigned right 17, left 5, masking to 32 bits. Use the next unsigned word modulo the choice count. Shuffle by Fisher–Yates from the last index (`n - 1`) down to `1` (`n - 1` draws). Setup uses the stream for start assignment (shuffling the first `N` home/spur pairs in place and assigning index `i` to seat `i`), then opening regional contracts. Every non-final turn uses its turn seed to advance the rolling regional contract market. Persist the seed with each accepted turn.

## Map

Node IDs are lowercase names with words joined by underscores. Each chain below adds undirected segments. Edge IDs are the two node IDs in lexicographic order joined by `~`, followed by `#1`, or `#1` and `#2` for `P`. Entries in the region table are all 28 cities. Every other chain node is a pass or junction. Regions apply to cities for score. The board shows the Missouri and Plains, the Rockies, the basins and plateau, the southwestern desert, and the Pacific ranges and valleys.

| Region | Cities |
| --- | --- |
| Plains | Omaha, Kansas City, Fort Worth, Abilene, Dodge City, North Platte |
| Northern Rockies | Bismarck, Deadwood, Cheyenne, Helena |
| Southern Rockies | Denver, Pueblo, Leadville, Santa Fe, Albuquerque |
| Basin and Desert | El Paso, Tucson, Salt Lake City, Ogden, Virginia City, Boise |
| Pacific Southwest | Sacramento, San Francisco, Los Angeles, San Diego |
| Pacific Northwest | Spokane, Portland, Seattle |

Tier 1 costs $1, tier 2 costs $2, tier 3 costs $4. `B` adds $1 for a bridge. `H` means winter closure. `P` means two independent lanes. `L` and `S` require the corresponding right-of-way. Each tier 3 link has one lane.

```text
Omaha 1BP North Platte 1P Cheyenne 3H Sherman Summit 2P Wyoming Junction 2P Ogden 3H Promontory Summit 2P Nevada Junction 2P Virginia City 3H Donner Pass 1P Sacramento 1P San Francisco
Cheyenne 2P Denver 2P Pueblo 3H Royal Gorge 2P Leadville 3H Colorado Junction 2P Salt Lake City 1P Ogden
Wyoming Junction 3HS South Pass 2P Salt Lake City
Kansas City 1BP Abilene 1P Dodge City 1P Pueblo 3H Raton Pass 2P Santa Fe 2P Albuquerque 2BP El Paso
Fort Worth 2P Dodge City
Fort Worth 2P El Paso 2P Tucson 2BP Colorado River Junction 1P Mojave Junction 2 Cajon Pass 1P Los Angeles 1P San Diego
Mojave Junction 2 Tehachapi Pass 1P Sacramento
Bismarck 2BL Deadwood 2L Cheyenne
Deadwood 2L Helena 3H Marias Pass 2P Spokane 3H Stampede Pass 2P Seattle
Helena 2P Boise 2P Columbia Gorge 2P Portland 2BP Seattle
Spokane 2B Columbia Gorge
Boise 2P Nevada Junction
North Platte 2P Bismarck
Albuquerque 2P Tucson
```

Give Los Angeles city value 6. Give Omaha, Kansas City, San Francisco, Denver and Salt Lake City value 5. Give North Platte, Abilene, Dodge City, Bismarck, Santa Fe, Virginia City, Deadwood and Leadville value 3. Other cities are worth 4.

## Crews, track and towns

1. Each seat starts with $5, zero bonds and arrears, two crews at home, a home Office and an owned lane 1 spur. Take the first N home/spur pairs and shuffle their assignment to seats. The pairs in order are Omaha/North Platte, Sacramento/San Francisco, Kansas City/Abilene, Los Angeles/San Diego, Fort Worth/El Paso and Portland/Seattle. Crew IDs are 0 and 1 within a seat.
2. `Move(crewId, edgePath)` moves one own crew along one or two consecutive open segments, starting at its current node. A two-segment path may visit each node at most once. Crews can cross open built and unbuilt segments and share nodes. Winter closures apply to survey routes and track.
3. `Build(crewId, edgeId)` requires an own crew at an endpoint of an open, unowned segment. Pay the gross price, own the segment and move the crew across. The first completed build claims the lane for the game. Any seat (including the owner of the other lane) can build an open unowned lane on a double-track corridor, or take another route. All completed track is open to freight when weather permits. Use of a rival's segment costs $1 in freight tolls. Crew movement is free.
4. `L` and `S` mark prototype routes through Lakota treaty and unceded lands and Eastern Shoshone lands. Building on a marked route costs an additional $2 paid out of the game as a right-of-way fee. The building crew (`crewId`) must have started the turn at that endpoint (non-moving earlier actions in the same turn preserve eligibility; another crew's starting position does not). Its earlier arrival gives notice in replay. The mapped corridors are the only available construction sites. The prototype overlays and fees are game abstractions pending cultural review.
5. `Develop(townId, improvement)` requires an own crew in that city. Establish an Office for $1 in an unowned city with at least one open segment of your own incident to it. An Office can become a Depot for $3, then a Grain Elevator or Freight Yard for $3; upgrading an already-owned town requires only an own crew in that city, ownership at the prior level, and cash. Each city has one owner and one branch. Only its owner can upgrade it. The first seat to develop an Office keeps it for the game. A home Office is reserved for its seat and can use the same build tree.
6. At the start of a seat's turn, its home and its other towns with an open owned incident segment earn rent. An Office pays $0, and a Depot, Grain Elevator or Freight Yard pays $1. A town's freight upgrade applies to that seat's eligible shipments even in a turn where that town pays no rent.

## Contracts and seasons

Regional contracts use a rolling market of six open contracts that persists across rounds. At game start (turn `0`, spring 1867), publish the six local contracts in template order (`0..5`), then shuffle the 16 regional templates (`6..21`) and publish the first six in drawn order. Contract IDs join the zero-based turn number on which the contract was published and its zero-based template index with `~`, with local templates first. Each contract is usable once while open. After every turn that does not end the game, advance the rolling regional market using that turn's seed: remove all fulfilled regional contracts; if no regional contract was fulfilled on that turn, also expire the oldest regional contract (the first regional entry in the row). Refill the regional row back to six by taking all regional templates not remaining on the board and not just removed on that turn (in ascending template order), shuffling them with Fisher–Yates, and appending the needed replacements in drawn order with the next turn's number in their IDs. In spring rounds, the six local contracts are published on the spring round's opening turn (usable once during that spring round); summer, fall and winter rounds remove local contracts and carry only the six rolling regional contracts.

| Local contracts | Cargo and base payout |
| --- | --- |
| Omaha to North Platte | grain $2 |
| Sacramento to San Francisco | mail $2 |
| Kansas City to Abilene | cattle $2 |
| Los Angeles to San Diego | mail $2 |
| Fort Worth to El Paso | cattle $2 |
| Portland to Seattle | timber $2 |

Regional contracts in index order, with cargo and base payout.

```text
North Platte -> Denver, grain 7
North Platte -> Ogden, grain 10
Bismarck -> Deadwood, mail 8
Abilene -> Denver, grain 7
Dodge City -> Santa Fe, cattle 9
Pueblo -> Leadville, supplies 8
Fort Worth -> Santa Fe, cattle 13
San Diego -> Tucson, mail 15
Los Angeles -> Sacramento, supplies 13
Los Angeles -> El Paso, mail 15
Sacramento -> Virginia City, supplies 12
Sacramento -> Boise, timber 13
Ogden -> San Francisco, mail 16
Boise -> Portland, timber 10
Spokane -> Seattle, timber 10
Helena -> Spokane, supplies 10
```

1. `Ship(contractId)` requires an unfulfilled contract and an owned town or open owned segment at either terminal. Route on open built track from origin to destination. Minimize tolls, then segment count, then edge ID sequence. The shipper must afford the tolls before the payout. Credit each owner $1 per rival segment used and the shipper the full adjusted payout. Add $2 once if either terminal has the shipper's Grain Elevator for grain or Freight Yard for any other cargo.
2. Spring floods add $2 to the build price of a bridge. Summer drought subtracts $2 from cattle payouts. Fall harvest adds $2 to grain payouts. Winter closes `H` segments to movement, building and shipping. Apply the same rules in each chapter.

## Debt and standings

1. `IssueBond` earns $5 and creates one $5 bond. Issue at most one per turn and hold at most six. `RepayBond` spends $5 and removes one outstanding bond (allowed whenever the seat holds at least one bond and $5 cash, even with arrears). At turn open, after rent, add $1 interest per outstanding bond to any unpaid interest. Pay as much of that total as cash covers (continuing to pay down remaining arrears even if bonds reach zero). Carry unpaid interest as arrears. Seats play through insolvency.
2. After the final turn of winter 1893, finish immediately. Score cash plus city values for each city with at least one owned segment incident to it, plus the player's town levels (Office 1, Depot 2, Grain Elevator or Freight Yard 3). Count cities and buildings regardless of weather or connectivity. Subtract $5 per bond and all arrears. Sort by descending score and then seat ID for display. Equal scores share rank using competition ranking (1, 1, 3).

## Replay events

Every event is a flat JSON object with envelope fields `type, turn, round, seat, index` for the resolved turn, using the acting seat even for events affecting a different seat. `index` is the zero-based order within that turn. IDs refer to engine data. The client uses the map events to animate board changes, the ledger to show income and expense, and the lifecycle events to advance the replay.

| Type | Payload |
| --- | --- |
| `crewMoved` | owner, crewId, edgeIds, fromNodeId, toNodeId |
| `trackBuilt` | owner, edgeId, crewId, fromNodeId, toNodeId |
| `townDeveloped` | townId, owner, improvement, previousImprovement (nullable) |
| `shipmentDelivered` | shipper, contractId, edgeIds, payout, tolls (array of owner and amount, sorted by owner) |
| `ledgerChanged` | owner, cashDelta, bondDelta, arrearsDelta, reason |
| `turnEnded` | actionsUsed |
| `roundOpened` | roundIndex, year, season, contractIds, closedEdgeIds, historyCardIds |
| `turnOpened` | nextSeat, nextTurn |
| `gameEnded` | standings |

Emit each action's map or shipment event before its ledger effects. Ledger reasons are `build`, `rightOfWay`, `develop`, `toll`, `shipment`, `issueBond`, `repayBond`, `rent` and `interest`. For a build, emit construction then right-of-way charges. For shipping emit the shipper's toll debit, owner credits in seat order, then the payout. Omit zero-change ledger events. After actions emit `turnEnded`, followed by `gameEnded` or advancement. On every non-final turn advance the rolling regional contract market; on a new round also post or clear spring local contracts and emit `roundOpened` with the open contract IDs. Emit `turnOpened` before next-seat rent (as one aggregated `rent` ledger event) and interest. The opening snapshot includes spring context and the first seat's opening turn (each seat starts with $5 since a home Office earns $0 rent).

## Historical context

Crews represent workers without ethnicity-based unit types. The worker cards name Irish workers and veterans on the Plains, Chinese workers on the Central Pacific and the Chinese railroad workers' 1867 strike for equal pay. The board labels nations and puts the 1868 Fort Laramie Treaty, Choctaw and Chickasaw negotiated railroad rights-of-way and the Black Hills seizure and United States v. Sioux Nation (1980) in context. Raids and clearing are outside the action set.

Round history cards are `railroad_workers` in spring 1867, `chinese_workers_strike` in summer 1867, `fort_laramie` and `promontory` in spring 1869, `panic_1873` in fall 1873, and `commerce_act` and `panic_1893` in spring 1893. Other context cards sit at sites, including Raton, Royal Gorge, Virginia City and Leadville. The card calendar shows when players see the cards. Each card gives the actual dates of its subjects.

## Later

1. Surveyor, lobbyist and detective agents.
2. Injunctions, stakes, charters and land-grant bidding.
3. Rate wars and embargoes.
4. Structured deals and alliances.
5. LLM-powered AI chat. In v1, humans have free-text chat alongside the game.

## Open questions

1. Test the four chapter years, 2 action points and 16 rounds against phone turn time, live pacing and async completion.
2. Tune cash, costs, town income and score, contract selection and payouts, debt and city values in the seeded bot harness. Compare opening spurs and rotation seats. Check whether repeat local freight or saving cash crowds out expansion, and how often players compete for the same routes.
3. Review the provisional nation overlays, right-of-way rule and history cards with a cultural reviewer before public release.
