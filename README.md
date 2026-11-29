# THE WORLD IN ONE DAY — Saturday, 28 November 2026
[![make.fun bounty](https://make.fun/badge/news-image-20261128.svg)](https://make.fun/bounty/news-image-20261128)
[![make.fun rank](https://make.fun/badge/news-image-20261128/AbralDevv/news-image-20261128/rank.svg)](https://make.fun/bounty/news-image-20261128)
[![make.fun reward](https://make.fun/badge/news-image-20261128/AbralDevv/news-image-20261128/reward.svg)](https://make.fun/bounty/news-image-20261128)

**Competition:** `news-image-20261128` — *"Sum up 28 November's world news in one image"*
($100, deadline Mon 30 Nov 2026 07:00 WIB / `2026-11-30T00:00:00Z`)

A single standalone Node 22+ (stdlib-only) program, `main.ts`, renders a deterministic
1024×1024 archival-broadsheet front page summing up Saturday, 28 November 2026's world news:
**40 verified stories, 12 regions, 10 beats, 17 vector scenes (3 hero + 14 illustrated), 4-tier epistemic badges.**

## What the image shows (rev2)

- **Masthead + date ribbon:** `THE WORLD IN ONE DAY — SATURDAY, 28 NOVEMBER 2026`
- **The Day in Numbers (Sat 28 Nov only):** `1,246` drones claimed · `10` Kunar dead ·
  `100TH` Macy's parade · `33` PLA aircraft · `18-3` ITLOS ruling · `$59.5K` Bitcoin
- **3 hard-news hero stories:** Russia claims 1,246 drones downed (123 near Moscow; Moscow calls it a record) ·
  Afghan school blast kills 10, 110 hurt in Kunar · Taiwan votes in 22 races, Prop. 22 backs nuclear
- **World map** with 12 numbered region pins + region pills, and a **DATE CHECK** box
  naming 8 pre-28-Nov events explicitly NOT presented as 28 Nov news
- **14 illustrated scene cards** (`S1–S14`, including Macy's 100th Parade & Myanmar Moe Bye wedding airstrike)
  + **23 wire briefs** (`W1–W23`, including Saab €450M Ukraine radars, S. Korea 2.4GW AI hub, Palmeiras 1–0 Copa final)
- **6-node UTC timeline:** 05:30* Kunar blast · 08:00 Taiwan polls close ·
  13:15 Kamchatka M6.7 · 13:30 Macy's 100th · 17:30 LA M5.0 · 20:00 Palmeiras wins 1–0
- **Status badge audit:** 20 OFFICIAL · 13 CONFIRMED · 4 REPORTED · 3 CLAIM · 0 UNVERIFIED

## Verified 40-story table (rev2)

| Slot | Region | Beat | Badge | Headline |
|---|---|---|---|---|
| H1 | E. EUR | Conflict | CLAIM | RUSSIA CLAIMS 1,246 DRONES DOWNED |
| H2 | S. ASIA | Disaster | OFFICIAL | AFGHAN SCHOOL BLAST KILLS 10 |
| H3 | E. ASIA | Politics | OFFICIAL | TAIWAN VOTES IN 22 RACES |
| S1 | N. AMER | Culture | OFFICIAL | MACY'S 100TH PARADE ROLLS |
| S2 | SE ASIA | Conflict | REPORTED | MYANMAR STRIKE HITS WEDDING |
| S3 | OCEANIA | Politics | OFFICIAL | LIBERALS WIN VICTORIA POLL |
| S4 | M. EAST | Conflict | CLAIM | Saudi says it downed Houthi Riyadh missile |
| S5 | M. EAST | Health | REPORTED | MSF CONDEMNS GAZA STRIKE |
| S6 | LATAM | Diplomacy | OFFICIAL | UN COURT REJECTS OIL HALT |
| S7 | N. AMER | Disaster | OFFICIAL | M5.0 QUAKE HITS LOS ANGELES |
| S8 | W. EUR | Tech | OFFICIAL | UK DWP CONFIRMS CYBERATTACK |
| S9 | E. EUR | Trade | OFFICIAL | KYIV PROPOSES BLACK SEA TRUCE |
| S10 | SE ASIA | Climate | OFFICIAL | THAI MINING CHEMICAL BAN |
| S11 | S. ASIA | Tech | OFFICIAL | PAKISTAN PM CALLS ASTRONAUT |
| S12 | S.S. AFR | Health | OFFICIAL | SOMALIA 1.4M POLIO DRIVE |
| S13 | N. AFR | Politics | OFFICIAL | 24M ALGERIANS LOCAL POLLS |
| S14 | GLOBAL | Economy | CONFIRMED | BITCOIN SLIPS UNDER $60K |
| W1 | E. ASIA | Conflict | OFFICIAL | China flies 33 aircraft near Taiwan |
| W2 | W. EUR | Economy | OFFICIAL | Saab wins €450M Ukraine radar contract |
| W3 | E. ASIA | Tech | OFFICIAL | S. Korea breaks ground on 2.4GW AI hub |
| W4 | W. EUR | Culture | CONFIRMED | Brentford routs Man Utd 4-0 at Old Trafford |
| W5 | W. EUR | Politics | CONFIRMED | Thousands march in Paris against femicide |
| W6 | W. EUR | Disaster | CONFIRMED | 1,200+ migrants reach Crete & Gavdos; 2 dead |
| W7 | E. EUR | Politics | CONFIRMED | Tirana protests turn violent; ~30 injured |
| W8 | E. EUR | Disaster | OFFICIAL | Deep M6.7 quake strikes Russia's Kamchatka |
| W9 | M. EAST | Politics | OFFICIAL | Netanyahu offers Eisenkot rotating PM deal |
| W10 | M. EAST | Economy | CONFIRMED | Iranian rial plunges to record ~2.99M/$1 |
| W11 | M. EAST | Culture | CONFIRMED | F1 Qatar GP: Russell edges Antonelli for pole |
| W12 | SE ASIA | Health | OFFICIAL | Indonesia opens 23-story robotic heart center |
| W13 | SE ASIA | Climate | CONFIRMED | KL flash floods; Thai alert for 14 provinces |
| W14 | SE ASIA | Trade | OFFICIAL | Vietnam hosts 12th CLMV & 11th ACMECS |
| W15 | S. ASIA | Politics | CONFIRMED | Rahul Gandhi slams 850-seat delimitation bill |
| W16 | S.S. AFR | Culture | OFFICIAL | South Africa holds Mlambo-Ngcuka funeral |
| W17 | N. AFR | Diplomacy | CLAIM | Sudan army chief accuses 4 neighbors on RSF |
| W18 | LATAM | Culture | CONFIRMED | Palmeiras beats Estudiantes 1-0 for Copa |
| W19 | LATAM | Diplomacy | CONFIRMED | UN envoy Albanese leaves Costa Rica after 50h |
| W20 | OCEANIA | Climate | CONFIRMED | Flinders Island bushfire burns 15,000+ ha |
| W21 | OCEANIA | Culture | CONFIRMED | All Blacks beat England 26-8 at Twickenham |
| W22 | GLOBAL | Trade | REPORTED | Iraq, Kazakhstan dispute OPEC+ oil audits |
| W23 | GLOBAL | Tech | REPORTED | Experts warn AI labs hold crypto breakthroughs |

Full verification (sources, date-gate exclusions, rev2 audit): see `STATE.md`.
Layout spec: see `BLUEPRINT.md`.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# writes out/entry.png — 1024x1024 RGB8 PNG, deterministic (two runs byte-identical)

# optional glyph verification strip:
ALPHABET_STRIP=1 MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22+, standard library only (`node:fs`, `node:path`, `node:zlib`). No network,
no external files, no randomness. Rendered output verified: 540,924 bytes,
`clipped=0`, `unsupported=0`, dual-run byte-identical, 16/17 scene headlines readable at 300px.

## License

MIT — see `LICENSE`.
