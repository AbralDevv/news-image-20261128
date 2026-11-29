# THE WORLD IN ONE DAY — Saturday, 28 November 2026
[![make.fun bounty](https://make.fun/badge/news-image-20261128.svg)](https://make.fun/bounty/news-image-20261128)
[![make.fun rank](https://make.fun/badge/news-image-20261128/AbralDevv/news-image-20261128/rank.svg)](https://make.fun/bounty/news-image-20261128)
[![make.fun reward](https://make.fun/badge/news-image-20261128/AbralDevv/news-image-20261128/reward.svg)](https://make.fun/bounty/news-image-20261128)

**Competition:** `news-image-20261128` — *"Sum up 28 November's world news in one image"*
($100, deadline Mon 30 Nov 2026 07:00 WIB / `2026-11-30T00:00:00Z`)

A single clean-room Node 22 (stdlib-only) program, `main.ts`, draws a 1024×1024
archival-broadsheet front page summing up Saturday 28 November 2026's world news:
**40 verified stories, 12 regions, 10 beats, 17 vector scenes, 4-tier status badges.**

## What the image shows

- **Masthead + date ribbon:** `THE WORLD IN ONE DAY — SATURDAY, 28 NOVEMBER 2026`
- **The Day in Numbers (Sat 28 Nov only):** `100TH` Macy's parade · `10` Kunar dead ·
  `1,246` drones claimed · `33` China aircraft · `18-3` ITLOS ruling · `$59.5K` Bitcoin
- **3 hero stories:** Macy's 100th Thanksgiving Day Parade rolls in NYC (first-ever
  storm delay) · Afghan school blast kills 10, 110 hurt in Kunar · Taiwan votes in
  22 races, Prop. 22 backs nuclear
- **World map** with 12 numbered region pins + region pills, and a **DATE CHECK** box
  naming 8 pre-28-Nov events explicitly NOT presented as 28 Nov news
- **14 illustrated scene cards** (G1–G14) + **23 wire briefs** (G15–G37)
- **6-node UTC timeline:** 05:30 Kunar blast · 08:00 Taiwan polls close ·
  13:15 Kamchatka M6.7 · 13:30 Macy's 100th · 16:40 All Blacks 26–8 · 17:30 LA M5.0
- **Status badge audit:** 20 OFFICIAL · 14 CONFIRMED · 3 REPORTED · 3 CLAIM · 0 UNVERIFIED

## Verified 40-story table (short form)

| Slot | Region | Beat | Badge | Headline |
|---|---|---|---|---|
| H1 | N. AMER | Culture | OFFICIAL | MACY'S 100TH PARADE ROLLS SAT |
| H2 | S. ASIA | Disaster | OFFICIAL | AFGHAN SCHOOL BLAST KILLS 10 |
| H3 | E. ASIA | Politics | OFFICIAL | TAIWAN VOTES IN 22 RACES |
| G1 | E. EUR | Conflict | CLAIM | Russia claims 1,246 drones downed |
| G2 | OCEANIA | Politics | OFFICIAL | Liberals win Victoria, end 12-yr rule |
| G3 | M. EAST | Conflict | CLAIM | Saudi downs Houthi Riyadh missile |
| G4 | M. EAST | Health | REPORTED | MSF condemns strike killing 2 staff |
| G5 | LATAM | Diplomacy | OFFICIAL | UN court rejects Falklands oil halt |
| G6 | N. AMER | Disaster | OFFICIAL | M5.0 quake rattles Los Angeles |
| G7 | W. EUR | Tech | OFFICIAL | UK DWP confirms cyberattack |
| G8 | E. EUR | Trade | OFFICIAL | Kyiv proposes Black Sea truce |
| G9 | E. ASIA | Conflict | OFFICIAL | China flies 33 aircraft near Taiwan |
| G10 | SE ASIA | Climate | OFFICIAL | Thailand bans mining chemical exports |
| G11 | S. ASIA | Tech | OFFICIAL | Pakistan PM calls orbit astronaut |
| G12 | S.S. AFR | Health | OFFICIAL | Somalia launches 1.4M polio drive |
| G13 | N. AFR | Politics | OFFICIAL | 24M Algerians called to local polls |
| G14 | GLOBAL | Economy | CONFIRMED | Bitcoin slips below $60K on Sat |
| G15 | N. AMER | Economy | OFFICIAL | Adobe Sat final: Fri online hit $13.1B |
| G16 | N. AMER | Tech | OFFICIAL | SpaceX targets Sat Falcon 9 USSF-380 |
| G17 | W. EUR | Culture | CONFIRMED | Brentford routs Man Utd 4-0 at Old Trafford |
| G18 | W. EUR | Politics | CONFIRMED | Thousands march in Paris against femicide |
| G19 | W. EUR | Disaster | CONFIRMED | 1,200+ migrants reach Crete & Gavdos; 2 dead |
| G20 | E. EUR | Politics | CONFIRMED | Tirana protests turn violent; ~30 injured |
| G21 | E. EUR | Disaster | OFFICIAL | Deep M6.7 quake strikes Russia's Kamchatka |
| G22 | M. EAST | Politics | OFFICIAL | Netanyahu offers Eisenkot rotating PM deal |
| G23 | M. EAST | Economy | CONFIRMED | Iranian rial plunges to record ~2.99M/$1 |
| G24 | M. EAST | Culture | CONFIRMED | F1 Qatar GP: Russell edges Antonelli for pole |
| G25 | E. ASIA | Diplomacy | CONFIRMED | Japan & China close Shanghai track-two talks |
| G26 | SE ASIA | Health | OFFICIAL | Indonesia opens 23-story robotic heart center |
| G27 | SE ASIA | Climate | CONFIRMED | KL flash floods; Thai alert for 14 provinces |
| G28 | SE ASIA | Trade | OFFICIAL | Vietnam hosts 12th CLMV & 11th ACMECS |
| G29 | S. ASIA | Politics | CONFIRMED | Rahul Gandhi slams 850-seat delimitation bill |
| G30 | S.S. AFR | Culture | OFFICIAL | South Africa holds Mlambo-Ngcuka funeral |
| G31 | N. AFR | Diplomacy | CLAIM | Sudan army chief accuses 4 neighbors on RSF |
| G32 | LATAM | Culture | CONFIRMED | Copa Libertadores final: Palmeiras v Estudiantes |
| G33 | LATAM | Diplomacy | CONFIRMED | UN envoy Albanese leaves Costa Rica after 50h |
| G34 | OCEANIA | Climate | CONFIRMED | Flinders Island bushfire burns 15,000+ ha |
| G35 | OCEANIA | Culture | CONFIRMED | All Blacks beat England 26-8 at Twickenham |
| G36 | GLOBAL | Trade | REPORTED | OPEC+ weighs Q1 2027 oil freeze before Sun |
| G37 | GLOBAL | Tech | REPORTED | Experts warn AI labs hold crypto breakthroughs |

Full verification (sources, date-gate exclusions, render audit): see `STATE.md`.
Layout spec: see `BLUEPRINT.md`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# writes out/entry.png — 1024x1024 RGB8 PNG, deterministic (two runs byte-identical)
```

Node 22+, standard library only (`node:fs`, `node:path`, `node:zlib`). No network,
no external files, no randomness. Rendered output verified: 534,082 bytes,
`clipped=0`, `unsupported=0`, dual-run byte-identical.

## License

MIT — see `LICENSE`.
