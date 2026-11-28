# Research: game design

This report was written for a Diplomacy-style simultaneous-orders game. On 2026-11-28 the owner redirected: Westbound plays turn by turn, one seat at a time, asynchronous like Words with Friends, with the feel of a Total War style campaign map more than Diplomacy. Turns are seasons. The history, geography, map, economy and bot sections still apply; the simultaneous adjudication parts are kept only as a source of ideas (supports, standoffs, stakes).

## 1. Prior art

1. Diplomacy: no dice, support orders add strength, ties stand off, supports can be cut. Clear deterministic resolution makes trust readable.
2. 18xx: player money separate from company treasuries; shared ownership makes alliances literal. Too heavy for phones; keep only "profit from another's line".
3. Age of Steam: terrain-priced track, delivery income across others' links, debt with interest.
4. Railways of the World: public objective cards give people something to talk about.
5. Empire Builder: pay a fixed fee to run on a rival's track, so rival lines become shared assets.
6. Ticket to Ride: scarce single routes create choke points; hidden goals enable bluffing.
7. webDiplomacy and Backstabbr: deadlines, missed-turn handling, early resolution. Neptune's Pride and Subterfuge: betrayal over days grips but open-ended games burn out, so fix the end. Solium Infernum: async works when a turn is small.
8. Cicero and no-press Diplomacy bots: bot messages must be grounded in intended actions; plan by sampling likely opponent moves.

## 2. History and geography

1. Transcontinental race 1862 to 1869, meeting at Promontory Summit on May 10, 1869. Mechanic: a Golden Spike bonus shared by players whose tracks meet.
2. Federal aid: alternating land sections and per-mile bonds at three rates ($16k flat, $32k between ranges, $48k mountains). Mechanic: three-tier subsidy and land grants won by lobbying.
3. Passes as choke points: Sherman Summit (UP), South Pass (cheaper but longer), Donner (Chinese crews cut the Sierra tunnels), Raton (1878, Santa Fe crews took it hours ahead of the Denver and Rio Grande), Royal Gorge (armed crews and injunctions until the 1880 Treaty of Boston), Marias (1889, Great Northern by 1893), Tehachapi, Cajon, Stampede, Columbia Gorge. Mechanic: each pass a single segment only one player can own.
4. Mormon settlements: Salt Lake City and Ogden as rich hubs.
5. Mining booms: Comstock (1860s), Leadville (1877 to 1880s), Black Hills (from 1876). Timed demand spikes.
6. Cattle towns: Abilene (1867), Dodge City (1872). Plains contracts that shift south over time.
7. Panics of 1873 (Jay Cooke and Northern Pacific bonds) and 1893 (UP, NP and Santa Fe into receivership), drought and locust years (1874 to 1875, late 1880s), Interstate Commerce Act 1887.
8. Labor: the Central Pacific workforce was about 80 percent Chinese; the Union Pacific relied on Irish workers and veterans. Crews stay generic, never ethnicity-typed units. Workers appear in events as agents (the 1867 Chinese strike for equal pay), named plainly in history text.
9. Tribal lands: shade treaty lands labeled with the nations' names (for example the Lakota lands of the 1868 Fort Laramie Treaty). Building there takes a declared right-of-way, a fee paid out of the game and a turn's notice (precedent: Choctaw and Chickasaw negotiated right-of-way with the MKT). No raid events and no clearing mechanics. The Black Hills carry a note about the 1877 seizure and United States v. Sioux Nation (1980). Get a cultural reviewer before public release.

Cities (28): Omaha, Kansas City, Fort Worth, Abilene, Dodge City, North Platte, Cheyenne, Bismarck, Deadwood, Denver, Pueblo, Leadville, Santa Fe, Albuquerque, El Paso, Tucson, Salt Lake City, Ogden, Virginia City, Boise, Helena, Spokane, Sacramento, San Francisco, Los Angeles, San Diego, Portland, Seattle.

Terrain bands east to west: tallgrass prairie (Missouri to the 100th meridian), high plains to the Front Range, the Rockies, the Wyoming Basin, Great Basin and Colorado Plateau, the Wasatch, the southwestern desert, the Sierra Nevada and Cascades, the Pacific valleys. Missouri, Platte, Colorado, Rio Grande and Columbia crossings cost bridges. Plains corridors have two parallel segments; passes have one.

## 3. Mechanics worth keeping from the simultaneous design

1. Strength contests at passes: a claim has strength 1 plus supporting crews; mountain segments need strength 2. In a sequential game this becomes "you need two crews or an ally's crew adjacent to build a pass".
2. Stakes: block a segment without building it.
3. Injunctions: void a rival's support or block a build for a turn.
4. Charters: lobbying bids for federal corridor charters that pay subsidy and land per segment built inside them.
5. Contracts and rate wars: public contracts (origin, destination, payout, expiry); shipping pays the shipper and 1 per rival segment used to its owner; embargoes deny a rival your track.
6. Bonds: +5 cash and +5 debt, 1 interest per bond per turn, receivership past 6 bonds. Panics double interest.
7. Golden Spike: first link from Omaha, Kansas City or Fort Worth to a Pacific city pays 20 split by segment count among owners of the shortest path.
8. End: net worth = cash + land + value of cities touched minus debt, at a fixed final year.

Starting numbers from the report: cash 20, 3 crews, 2 trains, segment costs 2, 4, 7 by tier (plains, between ranges, mountain or pass), city values 1 to 4.

## 4. Bots

Value function over reachable contracts, charter progress, chokepoint denial and Golden Spike distance. Generate the top candidate action sets, evaluate each against sampled likely replies using the real rules engine (pure and fast), pick by expected value or a risk-averse blend at Hard. Negotiation: an LLM turns chat into structured proposals, the planner accepts if expected value rises, the reply is grounded only in actions the bot will take, and a trust ledger checks promises against the event log. Easy is greedy and honest; Medium samples 30 and accepts simple deals; Hard samples 200, proposes deals, models trust and betrays when the gain is large or the game is late.

## 5. Mobile UX

Zoomable map with passes as thick single links; tap a crew for a radial menu with only legal targets lit and a ghost preview; a contracts tray that auto-routes the cheapest path; a sticky footer with cost against cash; chat per player and for all, with a Deal card that is marked kept or broken afterward; an animated replay of what happened since your last turn; push when it is your turn and before any deadline; a list view for accessibility.

Standing check: a bot-versus-bot harness that plays a few thousand seeded games and reports seat win rate, contest frequency and economy blowups.
