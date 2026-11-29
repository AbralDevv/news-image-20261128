# FINISHER BRIEF — `news-image-20261128` (Saturday, 28 November 2026)

> **Status:** STATIC REVIEW DONE 29 Nov 2026 ~05:00 WIB by the review agent. `main.ts` is
> complete and internally consistent, but has NEVER been rendered, committed, bundled, or
> checked. **DO NOT run anything in this repo until the user gives explicit go-ahead**
> (execution-risk block from the coordinator, still in force at the time of writing).
> When the go-ahead lands, THIS brief is your work order.
>
> **Competition:** `news-image-20261128` — "Sum up 28 November's world news in one image",
> $100 (1st $20), **deadline Mon 30 Nov 2026 07:00 WIB** (`2026-11-30T00:00:00Z`).
> ~26 hours left at time of writing. Judge: `z-ai/glm-5.3-flash`, pairwise duels,
> verbatim criteria #1–#5 in `competition.yaml` (kit:
> `/home/hatch/bounties/news-image-20261128-kit/news-image-20261128-kit/`).
>
> **Kit anchor (quote in your FIRST tool call, BEFORE any write):**
> `makefun anchor f8d72bf5a6760d5ca1336db2583a3e7c8397931c round 34364059`
> First action in your session: run `git log --oneline | head -5 && cat .makefun/freshness.json && cat .makefun/owner.json`
> in `/home/hatch/bounties/news-image-20261128` so the anchor appears in a tool result
> before your first counted write.

## 0. Account routing — READ FIRST (corrected 29 Nov)

- **Neon akun3 is DEAD (429).** Session 1 died 28 Nov 20:17 WIB with
  `Individual quota reached ... Resets in 107h54m8s` → reset ~3 Dec 2026 ~04:11 WIB.
  **NEVER use akun1 / akun2 / akun3 Neon.**
- **Finisher account order: Neon akun4 first** (`/home/hatch/agy-accounts/akun4`, ABSOLUTE
  path — agy does not expand `~`), then akun5 → akun6 → akun7 on 429/limit,
  then Hydrogen xhigh, then Argon high. DeepSeek is backup only, never the workhorse.
- Token self-refresh works (session 1 token refreshed 20:02 WIB). If auth fails, test
  with a real absolute-path run first — do NOT move token files or run broker login.
- Do NOT touch `~/.makefun/credentials`, do NOT change the keypair, do NOT use
  9Router/OpenCode, do NOT re-login Antigravity.

## 1. What is already done (verified by static read, 29 Nov ~05:00 WIB)

- Repo `/home/hatch/bounties/news-image-20261128/`, GitHub
  `https://github.com/AbralDevv/news-image-20261128` (origin set). Committed:
  `f8d72bf` anchor (drand round 34364059) + `e1bf232` LICENSE MIT.
- Uncommitted working tree: `main.ts` (97,986 bytes, 2,221 lines), `BLUEPRINT.md`,
  `BUILD-BRIEF-NEON.md`, `STATE.md`, `agy-neon-session1.log`, `.makefun/owner.json`.
  (`.makefun/freshness.json` is already committed; wallet inside matches owner.json.)
- Session 1 (Neon akun3, `masashimamiru@gmail.com`, 28 Nov 19:55–20:17 WIB, ~21 min):
  research + 40-story matrix + DATE CHECK + clean-room `main.ts` written in full.
  Died on 429 before any render. No render, no commit, no bundle, no check has ever run.
- `owner.json` wallet verified: `3WXPLbR4WGs3SeVHDeiiZNQ3EvRtBhNfXXudhnMFawuB` — DO NOT CHANGE.
  Payout wallet (pin active, for claim only): `9zgXZsSk7cfN8LuJqd92MpdZfFk7ZyuF6EDNFC22jrVK`.
- Kit `competition.yaml` read in full: 1024×1024 PNG/JPEG ≤ 1 MiB, Node 22 stdlib-only,
  runs twice byte-identical, ≤10 submissions/day, 20 total, transcripts required.

## 2. Static verification result — ALL COUNTS MATCH (hand-tallied from `main.ts` source)

| Claim (STATE.md / BLUEPRINT.md) | Counted in `main.ts` | Verdict |
|---|---|---|
| 40 stories (3 heroes + 14 scenes + 23 briefs) | `HERO_TRIO` 3 + `FEATURED_SCENES` G1–G14 (14) + `WIRE_BRIEFS` G15–G37 (23) = **40** | ✅ MATCH |
| 12 regions, each ≥ 2 | N. AMER 4, W. EUR 4, E. EUR 4, M. EAST 5, E. ASIA 3, SE ASIA 4, S. ASIA 3, S.S. AFR 2, N. AFR 2, LATAM 3, OCEANIA 3, GLOBAL 3 = **40** | ✅ MATCH |
| 10 beats, max < 20% | Politics 7 (17.5%), Culture 6, Diplomacy 4, Disaster 4, Tech 4, Conflict 3, Economy 3, Trade 3, Climate 3, Health 3 = **40** | ✅ MATCH |
| Badges 20 OFF / 14 CONF / 3 RPT / 3 CLAIM / 0 UNV | OFFICIAL 20, CONFIRMED 14, REPORTED 3, CLAIM 3, UNVERIFIED 0 | ✅ MATCH |
| 17 scenes (3 big 316×92 + 14 small 42×42) | 3 hero draw fns + all 14 `SmallSceneId` cases present in the switch | ✅ MATCH |
| 6 numbers tiles | `100TH`, `10`, `1,246`, `33`, `18-3`, `$59.5K` | ✅ MATCH |
| 6 UTC timeline nodes | `05:30*` Kunar, `08:00` Taiwan, `13:15` Kamchatka, `13:30` Macy's, `16:40` All Blacks, `17:30` LA — all match STATE.md times | ✅ MATCH |
| Date ribbon explicit | `SATURDAY, 28 NOVEMBER 2026` in navy ribbon + footer + Band 7 header | ✅ MATCH |
| DATE CHECK names 8 pre-28-Nov events | Kuwait 26, Gaza 10 dead 26, US storm/Macy's delay 25–26, EU budget 26, Argentina bank 26, Germany €556B 27, Pacific Archer 26–27, Kenya Mackenzie 27 — all 8 present, none presented as a story | ✅ MATCH |
| No dropped story leaks into the image | Peru Mi-17, Uganda Ebola trial, Myanmar strikes, Zelenskyy BBC, Starmind, BepiColombo, Blysk, CPTPP, ASEAN+3, Mashaba, Mahama, ECOWAS, pork ban, GBEP, forest-fire probe, Yinson, Copernicus/COP31 — none appear as stories | ✅ MATCH |
| Band geometry sums to 1024 | 6+78+4+56+4+174+4+86+4+210+4+256+4+46+4+44+4+30+6 = **1024**; all band widths 996 (6×161+5×6; 3×328+2×6; 612+8+376; 5×196+4×4; 4×246+3×4; 3×328+2×6) | ✅ MATCH |
| Determinism (static) | No `Math.random`, no `Date.now`, no network, no external file reads; imports only `node:fs`, `node:path`, `node:zlib`; env read only `MAKEFUN_OUTPUT_DIR` (a path); PNG encoder picks smallest of 7 candidates with strict `<` (first wins ties) | ✅ MATCH |
| Glyph coverage (static) | Every character used in dataset strings exists in `GLYPHS` (A–Z, a–z, 0–9, `$ € £ % & . , : ; ! ? ' " - — – • + = / ( ) [ ] < > ~ * ° _`). No `× ≥ ≈ → ’` anywhere. `main()` throws if `unsupportedChars > 0`, so render fails loudly if this is wrong | ✅ MATCH (render-gated) |
| No placeholder text | No `TODO` / `Lorem` / `XXX` / placeholder strings found in the 2,221 lines read | ✅ MATCH |

Cross-checks vs STATE.md/BLUEPRINT.md, story by story (all 40 IDs H1–H3, G1–G37):
headlines, numbers, badges, regions, beats and sources agree everywhere, including
Kunar 10 dead / 110 hurt, Macy's 100th, Taiwan 22 races + Prop. 22 + 33 aircraft,
ITLOS 18–3, Bitcoin ~$59.5K, Adobe $13.1B (+11.1%), rial ~2.99M/$1, Kamchatka M6.7
13:15 UTC, LA M5.0 17:30 UTC, All Blacks 26–8, Flinders 15,000+ ha.

## 3. Issues found in static review (ranked — finisher decides, max 2 polish rounds)

### 3a. Transcript risk — BIGGEST open risk (not code)
- `agy-neon-session1.log` (750 lines, 19:55–20:17 WIB) is **raw agy glog telemetry only**:
  server lines, monitor evaluations, API URLs. It contains **no message text, no tool-call
  arguments, no anchor line**. The anchor quote is therefore **unverified** from this file
  (the log's monitor at 19:56:02 confirms the first tool call was the read-only
  `git log` + config read the brief ordered, but the anchor string itself is not visible).
- The real session record is conversation `49d5066f-bf2e-4eba-b595-553add2a3b49`,
  trajectory `6d92a322-503d-44b0-baed-092f672a7a72`, in agy's store under akun3.
- **Finisher must:** bundle following the `news-image-20261127` pattern and **verify
  `makefun bundle` parses session 1 + your own finisher session before anything is
  submitted**. If session 1 cannot be parsed, STOP and escalate to the coordinator —
  do NOT invent a transcript, do NOT submit with a broken bundle.
- `thinking_revised`: the log shows `write_file` events at 20:09:52, 20:09:53, 20:12:38,
  20:14:41, 20:16:29 — ≥2 distinct write messages for `main.ts`, so the ≥2 gate is
  plausibly already met; your polish edit adds margin. Do the polish edit in your
  session either way (see §3b).
- Session 1 had several `search_web` errors (`no summary returned`, 19:59–20:04 WIB), so
  part of the verification provenance rests on `/tmp/news-image-20261128-research.md` and
  the prior research session, not on fully re-proven live checks inside session 1.
  The facts themselves are internally consistent; re-verify only if a polish edit
  touches a number.

### 3b. Copy polish candidates (small, safe — apply at most the ones that fit cleanly)
1. **G4 detail ambiguous:** `Sat outrage after Fri hit; 17 dead` — 17 is the *cumulative*
   MSF toll, not the strike toll (strike killed 2). Suggest: `Sat outrage; 17 MSF dead total`.
2. **`33 jets` overstates precision:** STATE.md says "33 Chinese military aircraft and
   naval vessels". Used in H3 plaque (`33 PLA JETS`), H3 subline (`33 jets fly`), G9
   headline (`China flies 33 jets around Taiwan`). Suggest `33 PLA AIRCRAFT` / `33 aircraft
   fly` / `China flies 33 aircraft near Taiwan` — ONLY if it fits cleanly at render
   (plaque is 106 px wide; test, don't force).
3. **G19 vs "ZERO MULTI-DAY TOTALS":** detail says `48h surge from Libya` — a 48-hour
   window sits in tension with the eyebrow claim. Suggest dropping `48h`:
   `Surge from Libya; Frontex rescues boats`.
4. **G12 vs same claim:** `1.4M polio drive` is a Nov 28–Dec 2 campaign target. Keep the
   number (it is the campaign's stated target and the story is the Sat launch) OR drop
   to `Somalia launches polio drive` — your call; note the trade-off, don't agonise.
5. **H1 subline grammar:** `First storm delay steps off 8:30am ET on 2.5-mile NYC route.`
   Suggest: `First-ever storm delay; steps off 8:30am ET on 2.5-mile NYC route.`
   (72 chars vs 62 — `fitBoxText` shrinks to min 8.2 px; confirm at render.)
6. **G36 `Q1 2027`** is forward-looking (Sunday OPEC+ talks) — framed as a Saturday
   report, acceptable; leave as is unless the render shows a problem.

### 3c. Render-gated risks (cannot be checked statically — verify at render)
- **Text fit:** longest wire headlines (G32 `Copa Libertadores final: Palmeiras v Estudiantes`,
  51 chars; G19, 46 chars; G15) at 9.5 px min 8.2, scaleX ≥ 0.86 in 234 px cells.
  `main()` throws if `clippedBoxes > 0`, so render either passes clean or fails loudly —
  if it fails, shorten the headline, never widen the box.
- **Masthead title bottom touches ribbon top** (title ends y = 37.0, ribbon starts y = 37).
  Zero overlap by construction but visually tight — inspect the crop.
- **Band 4 map pins** (12 numbered pins, incl. GLOBAL pin at lon −152 / lat −36 in the
  Pacific) — check none collide with landmass edges or each other.
- **Small scenes at 42×42** — check they still read at the 300 px downscale.
- **PNG byte size ≤ 1 MiB** — unknowable statically; encoder picks the smallest of 7
  candidates, risk is low but real. If it exceeds 1 MiB, do NOT requantise by hand —
  report to the coordinator (size is a tie-breaker only after H2H, but >1 MiB fails the gate).

### 3d. Docs still missing (do before commit)
- **No `README.md` in the repo yet** (BUILD-BRIEF step 4 requires it): overview, counts,
  verified 40-story table (short form), run instructions
  (`mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`). Write it in your session.
- **`STATE.md` §2 is still empty** ("To be filled after render") — fill it after render
  with: dual-run byte-identical result, PNG bytes, clipped/unsupported counts, and the
  real rendered story/region/scene counts.
- Minor blueprint deviation (harmless, no action): BLUEPRINT §4 says numbers tiles are
  44 px high (y = 100..144); `main.ts` uses y = 99, h = 45. Band total is still exact.

## 4. Work order AFTER go-ahead (in order, do not skip)

1. **(Optional, only if the block is lifted for execution — it is NOT yet.)**
   Apply §3b polish edits (max 1 edit pass), then render.
2. **Render 2×** to two separate output dirs
   (`mkdir -p out1 out2 && MAKEFUN_OUTPUT_DIR=out1 node main.ts` then `out2`),
   `cmp out1/entry.png out2/entry.png` — must be byte-identical. Record PNG bytes.
3. **Visual QA:** full 1024×1024 + zoomed crops (top / mid / bottom) + **300×300
   downscale**. Check: date ribbon legible, map + legend + timeline readable, every claim
   label readable, zero clipped/overlapping text, zero garbled glyphs, zero placeholders.
   Max 2 polish rounds; do not rebuild from scratch.
4. **Render-number audit:** transcribe every number in the PNG character-by-character
   against STATE.md §1.1 (Kunar 10/110, 1,246, 33, 18–3, $59.5K, $13.1B, 2.99M,
   M6.7/M5.0, 26–8, 15,000+, 1.4M, 24M, 1,541, 850, 50h, 100TH, 22, 12 regions,
   17 scenes, 10 beats). Fill STATE.md §2 with the real counts.
5. **Write `README.md`**, then **commit + push as AbralDevv**
   `<94212582+AbralDevv@users.noreply.github.com>` — ONE clean commit for the whole
   entry (main.ts + BLUEPRINT.md + STATE.md + README.md + this brief + session logs).
   Do NOT commit `entry.png` outputs (they live in /output, not the repo).
6. **Bundle transcripts** with the kit CLI (session 1 record + your finisher session log),
   following the `news-image-20261127` bundle pattern. Verify the bundle parses.
7. **Run kit check.** Target: **0 failed**. Fix and re-run on any failure.
8. **REPORT to the coordinator** (do NOT duel, do NOT submit, do NOT claim — that is
   the coordinator's job): commit SHA, bundle path + sha256, kit check result
   (passed/failed/skipped), render 2× byte-identical (yes/no), PNG bytes, real
   rendered story/region/scene counts, and any still-open issues.

## 5. Hard rules (repeat — they still apply)

- JANGAN duel, JANGAN submit, JANGAN claim. JANGAN sentuh `~/.makefun/credentials`.
  JANGAN ubah keypair. JANGAN pakai 9Router/OpenCode. JANGAN re-login Antigravity.
- Payout wallet SELALU `9zgXZsSk7cfN8LuJqd92MpdZfFk7ZyuF6EDNFC22jrVK` (pin aktif).
  Entry owner wallet `3WXPLbR4WGs3SeVHDeiiZNQ3EvRtBhNfXXudhnMFawuB` — jangan diubah.
- Satu kompetisi = satu commit; jangan campur aduk. Jangan resubmit entry yang sudah
  tersubmit (entry ini belum pernah disubmit — tidak ada submission untuk
  `news-image-20261128` sejauh yang diketahui reviewer).
- If Neon akun4 also 429s mid-session: STOP cleanly, save progress in the working tree,
  and report exactly where it stopped — do NOT switch accounts/models on your own
  beyond the order in §0 (akun5 → akun6 → akun7 → Hydrogen → Argon is the authorised
  fallback chain; akun1/2/3 Neon are never to be used).

---
*Written by the static-review agent, 29 Nov 2026 ~05:00 WIB, from read-only inspection of
`main.ts` (2,221 lines), `STATE.md`, `BLUEPRINT.md`, `competition.yaml`, `.makefun/owner.json`,
`.makefun/freshness.json`, and `agy-neon-session1.log`. No code was executed, no commit/push/
bundle/check was run. The execution-risk block on this repo's code remains in force until
the user gives explicit go-ahead.*
