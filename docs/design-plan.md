# Dugout League — Design Plan (Two-Pass Process)

## Pass 1: Initial Plan

### Audience & Job
Private IPL fantasy auction for a tight group of friends, played mostly on phones on auction night. Energetic and tactile during the live auction; calm, fast, and scannable everywhere else.

### Compact Color Token System
| Token | Hex | Role |
|---|---|---|
| `canvas` | `#0E1116` | Deep slate stadium-night ground (dark mode) / `#F6F7F9` (light mode) |
| `surface` | `#161B22` | Elevated surface for lists, drawers, and inputs |
| `ink` | `#F0F4F8` | Primary text (WCAG AA+ on `canvas` & `surface`) |
| `ink-muted` | `#9CA8B8` | Secondary text, metadata, captions |
| `accent-pitch` | `#16A34A` | Pitch green — live status, confirmed actions, won lots |
| `accent-flood` | `#F59E0B` | Floodlight amber — current bid, countdown caution, overseas tag |
| `accent-wick` | `#EF4444` | Wicket crimson — urgency (<5s timer), outbid alert, primary Bid CTA |

Each franchise page layers its own accent color (`MI #0078D4`, `RCB #E11D48`, `CSK #EAB308`, `KKR #9333EA`, `SRH #F97316`, `RR #EC4899`, `DC #2563EB`, `PBKS #DC2626`, `GT #0D9488`, `LSG #06B6D4`) on generated monogram crests and active tab indicators.

### Typefaces (Self-Hosted via Fontsource)
- **Display:** `Barlow Condensed` (600, 700) — auction bid amounts, player names on spotlight, section titles.
- **Body / UI:** `Commissioner` (400, 500, 600, 700) — calm sentence-case interface copy, line lengths under 75ch.
- **Numbers / Tabular:** `Source Code Pro` (500, 600, 700) with `tabular-nums` strictly for money (`Cr`), timers, and points.

### Layout Concept (ASCII Wireframes)

**Login (Continue Flow)**
```
+-----------------------------------+
|  [DL] Dugout League               |
|                                   |
|  Sign in to your group            |
|  [ Email or username          ]   |
|  [ Continue                   ]   |
|  (expands to Display name or PIN) |
+-----------------------------------+
```

**Teams Grid (10 Franchises)**
```
+-----------------------------------+
| Teams              [Search CtrlK] |
| +---------------+ +-------------+ |
| | [MI] Mumbai   | | [RCB] Blr   | |
| | 24 · 7 OS     | | 25 · 8 OS   | |
| | [==|===|==|=] | | [==|==|===] | |
| +---------------+ +-------------+ |
+-----------------------------------+
```

**Auction Room (Showpiece)**
```
+-----------------------------------+
| [MI][RCB][CSK]... 12/24 left      |
|-----------------------------------|
|  [Crest]  Player Name    ( 12s )  |
|  Batter · Overseas · Base 0.20 Cr |
|                                   |
|       ₹ 4.50 Cr                   |
|   Leading: Team A  (7 bids)       |
|                                   |
|  Team budgets [bars...]           |
|  Recent bids [sliding feed...]    |
|-----------------------------------|
|  [   PLACE BID · ₹ 4.75 Cr   ]    | <-- sticky bottom thumb CTA
+-----------------------------------+
```

**Pending Season / Leaderboard**
```
+-----------------------------------+
|  [Inline SVG stump/stadium art]   |
|  Season starts 27 Mar 2027        |
|  97d : 14h : 22m remaining        |
|  Unlocks: Board, Matches, Points  |
|-----------------------------------|
|  Preview standings (all at 0.0)   |
|  #1 Team A   0.0 pts              |
|  #2 Team B   0.0 pts              |
+-----------------------------------+
```

### Core Principles
1. **Spend boldness in one place:** The live auction room is dramatic and kinetic; lists, settings, and forms stay calm and flat.
2. **One-thumb mobile first:** Bottom tab bar (Home, Auction, Teams, Squad, More) and sticky bottom Bid button on phones.
3. **Zero external assets:** Self-hosted Fontsource fonts, generated monogram crests, inline SVG icons and illustrations.
4. **Honest states:** Pending season data shows a designed countdown + preview layout, never broken or blank screens.
5. **Fast by construction:** Animate only `transform` and `opacity`; respect `prefers-reduced-motion`; `tabular-nums` on every price and score.

---

## Pass 2: Review & Revisions Against Generic Defaults

| Check | Finding | Revision Made |
|---|---|---|
| Near-black + single acid accent? | Initial draft risked feeling like generic crimson-on-black | Added structured multi-hue cricket palette: slate canvas (`#0E1116`), floodlight amber (`#F59E0B`) for money/bid highlights, pitch green (`#16A34A`) for live/won, crimson reserved strictly for urgency & primary Bid CTA. |
| Identical rounded cards everywhere? | Leaderboard/pool/settings previously wrapped every row in a bordered rounded box | Replaced stacked card boxes with clean hairline-separated rows on open surfaces, reserving cards strictly for interactive tiles (Teams grid) and the auction spotlight. |
| Tracked ALL-CAPS labels above headings? | Old UI used uppercase tracked labels on every section | Switched section headings and copy to plain, sentence-case language (`Place bid`, `Bid placed`, `Season starts in`). |
| Monospace for every small label? | Old UI overused `font-mono` on non-numeric text | Restricted `Source Code Pro` strictly to currency (`Cr`), countdown timers, and numeric table columns. |
| Arrows appended to buttons? | Old UI appended `→` on buttons/links | Removed decorative arrows; rely on clear active button labels. |
| External logos/images? | Official team logos would break offline rule & licensing | Built `<FranchiseCrest />` SVG/monogram component themed per franchise accent color. |
