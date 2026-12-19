# IPL Auction League: Product Requirements Document

Working title. Version 1.0, draft for UI design. December 2026.

## 1. Overview

**What it is.** A mobile-first PWA where a small group of friends (default 6, configurable) run a private IPL-style auction using fake money, build squads from the real IPL player pool, and compete across the season. Real match performances are converted into points using an editable scoring system, and the friend whose squad scores the most wins.

**Core loop.** Create league, import player pool, run auction (Round 1, then Round 2 for unsold players), pick a locked Main 11, watch the season, check the daily leaderboard.

**What makes it different.**

- Points are always calculated from stored raw stats, so changing any scoring rule instantly re-scores the whole season, including past matches.
- Every player earns points whether or not anyone owns him, which powers the “regret” view of who you should have bought.
- A Main 11 earns 2x points, locked once chosen.

**Zero real money.** No payments, no wagering, no prizes handled by the app. It is a bragging-rights game.

## 2. Goals and Non-goals

**Goals**

1. Run a smooth, realtime, fair auction for 2 to 12 friends on phones.
2. Calculate and display accurate points after every IPL match with no manual data entry.
3. Make scoring rules fully editable with instant recalculation.
4. Deliver a fun daily ritual: match updates, leaderboard movement, regret and highlights.
5. Cost nothing to run for a friend group (free-tier infrastructure and free data).

**Non-goals (v1)**

- Real-money payments or betting.
- Public leagues, matchmaking, or strangers joining.
- Live ball-by-ball scoring (points update after a match ends).
- Trading players between teams after the auction.
- Native iOS/Android apps (PWA only).

## 3. Users and Roles

| Role | Description | Key permissions |
| --- | --- | --- |
| League Admin | Creator of the league (can be transferred) | Configure settings, import players, edit scoring rules, start/pause auction, resolve data issues |
| Manager | Each friend who owns a team | Bid, vote, nominate in Round 2, set Main 11, view everything |
| Spectator | Manager whose squad is full, or an invited viewer | View live auction and leaderboard only |

The admin is also a manager. Admin powers are always logged in an audit trail visible to everyone.

## 4. Glossary

- **Franchise:** a real IPL team (MI, RCB, CSK...). Players are grouped by franchise.
- **Team / Squad:** a friend’s fantasy team, built from auctioned players.
- **Pool:** all available players for the season (about 250).
- **Main 11:** 11 players from a squad chosen once; their points count 2x for that team.
- **Unsold list:** players who ended Round 1 without an owner.
- **Base points:** a player’s points before any Main 11 multiplier.

## 5. End-to-end Flow

1. Admin creates league and invites friends via link or code.
2. Admin imports the player pool (CSV) and configures settings.
3. All managers join the lobby and mark ready.
4. Auction Round 1 runs franchise by franchise.
5. The unsold list is shown; managers nominate unsold players into the Round 2 queue.
6. Auction Round 2 runs once; the auction then closes permanently.
7. Each manager picks and locks their Main 11.
8. Season starts. After each match, stats are ingested and the leaderboard updates.
9. After the final, the top team is declared champion and a season recap is generated.

## 6. Functional Requirements

### 6.1 Accounts and Leagues

- Sign in with email magic link or Google. Display name and avatar color/emoji, team name and logo (picked from presets).
- One person can be in multiple leagues; a league has a unique invite link and 6-character code.
- League settings (all editable by admin until the auction starts, then locked unless noted):
  - Number of managers (2 to 12, default 6).
  - Squad size (min and max, default 25 max, min 15).
  - Budget per team (default 100 Cr of fake money).
  - Base price per player (default 0.2 Cr, optional per-player override in CSV).
  - Bid increments (default ladder: 0.1 Cr up to 2 Cr, 0.25 Cr up to 5 Cr, 0.5 Cr above).
  - Bid timer (default 20 seconds, resets to 10 seconds on each new bid).
  - Franchise order and player order within a franchise.
  - Skip vote threshold (default: majority of eligible managers).
- Rule: a manager must always retain enough budget to fill the minimum squad at base price. The server blocks any bid that would break this.

### 6.2 Player Pool

- Import via CSV: name, franchise, role (Batter, Bowler, All-rounder, Wicketkeeper), nationality (optional), base price (optional), Cricsheet player ID (optional).
- Admin can add, edit, remove, or replace a player (for mid-season replacements) with an audit entry.
- Player cards show name, franchise, role, photo placeholder, past-season stats, and base price.
- **Identity mapping:** each pool player must map to a Cricsheet identifier. The app auto-matches by name; unmatched or ambiguous players appear in an admin “needs mapping” queue. New debutants with no history are mapped when their first match appears.

### 6.3 Auction Room (Round 1)

**Order of play.** Franchises run in the configured order (for example MI, then RCB, then CSK). All players of a franchise are auctioned one by one before moving to the next. A progress bar shows the franchise, the player number, and how many remain.

**Per-player sequence.**

1. Player is shown with stats and base price; timer starts.
2. Eligible managers place bids using a one-tap “Bid” button at the next valid increment.
3. Each new bid resets the timer to the short window and logs to the bid feed.
4. When the timer ends: highest bidder wins (**Sold**) and the price is deducted; no bids means **Unsold**.

**Skip vote.** Any eligible manager can propose skipping the current player. All eligible managers see a vote prompt. If the threshold is met, the player moves straight to the Unsold list. Each manager can vote once per player. A skip can only be proposed before the first bid.

**Eligibility.**

- Managers with a full squad become spectators automatically; their bid controls are removed and they cannot vote.
- Managers cannot bid beyond their reserved-safe budget (see 6.1).
- The current highest bidder cannot outbid themselves.

**Host controls (admin).** Pause and resume, undo the last Sold result within 10 seconds (with a visible audit entry), extend timer, remove a disconnected manager’s bid on request, end Round 1 early.

**Realtime and reliability.**

- Server is the single source of truth for timer, bids, and budgets. Clients only display state.
- Reconnecting clients resync immediately to current state.
- Bids use optimistic locking so simultaneous bids resolve deterministically (first received wins).
- If the admin disconnects, the auction auto-pauses after 60 seconds unless another manager is promoted.

**Live UI elements.** Current player card, big countdown, current bid and bidder, bid history, all teams’ remaining budget and squad count, your squad, upcoming players, activity log (Sold, Unsold, Skipped), and role-balance indicator.

### 6.4 Unsold List and Round 2

- After Round 1 completes, the app shows the **Unsold list** (including skipped players), filterable by role and franchise.
- Any manager with open squad slots can **nominate** unsold players into the Round 2 queue (a nomination limit per manager is configurable, default 10). Nominations are visible to all, and a player nominated by anyone enters the queue once.
- The admin starts Round 2 after a nomination window (default: until all managers confirm “done nominating” or a time limit passes).
- Round 2 runs with the same bidding rules, but only for queued players, in queue order (by franchise order, then nomination order).
- **Round 2 is final.** Players still unsold afterwards stay unowned for the whole season. There is no Round 3.
- If the queue is empty, Round 2 is skipped.

### 6.5 Ending the Auction Early

- Any manager can open an **End Auction** vote at any point after Round 1 starts, or in the gap before Round 2.
- It passes only if every eligible (non-full) manager agrees. If passed, the auction is permanently closed and no further buying is possible.
- A confirmation dialog states clearly that it is irreversible.

### 6.6 Squads

- Squad page: list of owned players with purchase price, role, franchise, and season points.
- Remaining budget, slots left, role mix chart.
- A squad can be below the maximum size; the minimum only matters for budget reservation during the auction.

### 6.7 Main 11

- Each manager picks exactly 11 players from their own squad, once.
- Optional league constraints (off by default): minimum one wicketkeeper, minimum number of bowlers.
- Players in the Main 11 earn **2x** base points for their owner; the other squad players earn 1x.
- **Lock rules:** the choice is final once confirmed, with an explicit confirmation step. It must be done before the first match; if not confirmed by then, the app auto-selects the 11 highest-priced players and locks them.
- Because points are recomputed from stored stats, the multiplier applies to every match played, not only future ones.
- A Main 11 is private until all managers have locked or the season starts (configurable), then public.

### 6.8 Scoring Engine

**Principle:** store raw stats per player per match; compute points with a pure function of stats and the current rule set. Never store points as the source of truth.

**Formula.** Base points = sum over scoring rules of (stat value x rule value). Team points for a match = sum over squad players of base points, multiplied by 2 for Main 11 players. Season points = sum over matches.

**Worked example.** Wicket = 25. Players a, c, d take 1 wicket and b takes 3. Team 1 owns a and c, with c in the Main 11: 25 + 50 = 75. Team 2 owns b (not Main 11): 75. d is unowned: 25 points, shown only in the regret view.

**Default rule set (all editable):**

| Category | Rule | Default |
| --- | --- | --- |
| Batting | Per run | 1 |
| Batting | Four (bonus) | 1 |
| Batting | Six (bonus) | 2 |
| Batting | 25 / 50 / 75 / 100 run milestones | 2 / 8 / 12 / 16 |
| Batting | Duck (dismissed for 0) | -2 |
| Batting | Dismissed (got out) | -1 |
| Batting | Strike rate bonus/penalty (min 10 balls) | optional, off |
| Bowling | Wicket | 25 |
| Bowling | 3 / 4 / 5 wicket haul bonus | 4 / 8 / 16 |
| Bowling | Maiden over | 12 |
| Bowling | Dot ball | 1 |
| Bowling | Wide | -1 |
| Bowling | No-ball | -2 |
| Bowling | Economy bonus/penalty (min 2 overs) | optional, off |
| Fielding | Catch / stumping / run out | 8 / 12 / 8 |
| General | Playing XI (including Impact Player) | 4 |
| General | Team won bonus (for players who played) | 4 |

**Rule editor.**

- Each rule has a numeric value and an on/off toggle; new rule types can be added from a catalog.
- Presets: Balanced (default), Batter-friendly, Bowler-friendly, Custom.
- **Preview before saving:** shows the leaderboard before and after the change.
- Changes apply to the whole league and all matches immediately.
- Permission mode (league setting): admin only, or majority vote of managers. Option to freeze rules at season start.
- Full change history with who, when, and the old and new values.

**Edge cases.** Abandoned or no-result matches score nothing. Super over stats are excluded by default (toggle). Rain-shortened matches score normally. Run-outs never credit the bowler. Bowlers’ wickets exclude run outs. Impact Player substitutes who play count as playing the match.

### 6.9 Data Ingestion (Cricsheet)

- A scheduled job (GitHub Actions, every few hours during the season) downloads the IPL archive from Cricsheet and finds matches not yet stored.
- For each new match it parses deliveries and writes raw per-player stats (runs, balls, 4s, 6s, dismissal type, wickets, maidens, dots, wides, no-balls, catches, stumpings, run-outs, playing XI, match result).
- Idempotent by match ID: re-running never duplicates. If Cricsheet publishes a correction, the match is re-parsed and replaced, and the leaderboard updates with a visible note.
- Historical seasons are imported once so past stats are available on player cards.
- Admin tools: manual re-sync button, ingestion log, an override form to patch a player’s stats for a match when data is wrong or missing (audit logged), and the unmapped-player queue.
- Data lag: Cricsheet is a free archive and results appear after the match, not live. The UI should say “Updated after the match” and show the last sync time.

### 6.10 Leaderboard and Season Views

- **Standings:** rank, team, season points, points from the last match, movement arrow, and gap to the leader. Tiebreaker: most Main 11 points, then most wickets (configurable).
- **Match day feed:** one card per match with the result, top fantasy scorers, biggest team gainers and losers, and a post-match leaderboard.
- **Team page:** squad table, points per player (base and 2x applied), points per match, best and worst buy, points per Cr spent.
- **Player page:** season and match-by-match stats, point breakdown by rule, owner (or Unowned), price paid.
- **Charts:** points race over matches, cumulative gap to leader, points by category (batting, bowling, fielding).
- **Head-to-head:** compare any two teams by category and player.
- **Season recap:** after the final, a shareable summary with champion, MVP, best bargain, biggest flop, and the regret list.

### 6.11 Regret View

- Shows unowned players ranked by season points, with “would have been your rank if you owned him”.
- Per team: “the ones who got away”, their top unsold or other-team players by points, and a what-if total.
- Also shows each manager’s costliest underperformers.

### 6.12 Notifications

- PWA push, plus an in-app inbox. Users can mute categories.
- Auction: your turn to bid soon, outbid, lobby starting, Round 2 nominations open, End Auction vote opened.
- Season: post-match leaderboard update, rank changes, rule changes, ingestion corrections, Main 11 deadline reminder.
- A daily digest at a chosen time.

### 6.13 Social and Fun

- Reactions to bids and sold results, a lightweight league chat or comment feed on match cards, and shareable image cards (leaderboard, team, recap) for WhatsApp.
- Optional trash-talk badges (for example “Biggest Spender”, “Bargain Hunter”) computed automatically.

### 6.14 Admin and Audit

- Audit log of all admin actions, rule changes, score overrides, player edits, and auction undo.
- League export (JSON/CSV) of squads, prices, points.
- Transfer admin role, remove or replace an inactive manager before the auction.

## 7. Screen Inventory (for UI design)

**Onboarding and league**

1. Landing and sign in
2. Create league (settings wizard)
3. Join league (code/link)
4. League home (status-aware: setup, lobby, auction, season)
5. Lobby (ready check, member list, settings summary)
6. Player pool (searchable list, filters, import CSV, mapping queue)

**Auction** 7. Live auction room (mobile and tablet layouts) 8. Bid history and activity sheet 9. All teams panel (budgets and squads) 10. Skip vote and End Auction vote modals 11. Unsold list and Round 2 nomination screen 12. Auction complete summary

**Squad** 13. My squad 14. Main 11 picker (with lock confirmation) 15. Other team’s squad (read-only)

**Season** 16. Leaderboard 17. Match day feed and match detail 18. Player detail with point breakdown 19. Regret view 20. Head-to-head 21. Charts and recap

**Settings and admin** 22. Scoring rules editor with preview 23. Rule history 24. Admin panel (ingestion log, overrides, unmapped players, audit log) 25. Notifications settings and inbox 26. Profile and team customization

**Key states to design:** empty states, loading skeletons, offline banner, reconnecting banner, error toasts, spectator mode in auction, countdown urgency (last 5 seconds), sold and unsold celebrations, locked-rules badge, dark mode.

## 8. Auction State Machine

- League: SETUP, LOBBY, ROUND1, UNSOLD\_REVIEW, ROUND2, AUCTION\_CLOSED, SEASON, COMPLETE.
- Player lot: QUEUED, LIVE, SOLD, UNSOLD, SKIPPED.
- Transitions: ROUND1 ends when all lots are resolved or all managers are full; UNSOLD\_REVIEW leads to ROUND2 or straight to AUCTION\_CLOSED if the queue is empty; ROUND2 ends into AUCTION\_CLOSED; End Auction vote can jump to AUCTION\_CLOSED from ROUND1 or UNSOLD\_REVIEW.
- AUCTION\_CLOSED is terminal for buying and cannot be reopened.

## 9. Data Model (high level)

- **users**, **leagues** (settings JSON, state), **memberships** (role, team name, budget remaining)
- **players** (pool entry: name, franchise, role, base price, cricsheet\_id, status)
- **auction\_lots** (player, round, order, status, final price, winner)
- **bids** (lot, manager, amount, server timestamp)
- **votes** (type: skip or end, subject, manager, choice)
- **nominations** (round 2 queue entries)
- **squad\_players** (membership, player, price, is\_main\_11)
- **matches** (cricsheet match ID, date, teams, result, ingested\_at, version)
- **player\_match\_stats** (raw stat columns per player per match)
- **scoring\_rules** (league, rule key, value, enabled) and **rule\_changes** (history)
- **points\_cache** (league, rules version, player, match, points) for fast reads, invalidated on rule change
- **notifications**, **audit\_log**, **ingestion\_runs**

## 10. Non-functional Requirements

- **Performance:** bid acknowledged in under 300 ms; leaderboard recomputed in under 2 seconds after a rule change for 250 players and 74+ matches.
- **Reliability:** server-authoritative auction, automatic reconnection, no lost bids.
- **Security:** row-level access limited to league members; all bid and budget validation on the server; invite codes can be rotated.
- **Accessibility:** WCAG AA contrast, large tap targets (at least 44px), reduced-motion option, screen-reader labels for timer and bids.
- **Compatibility:** latest iOS Safari and Android Chrome, installable PWA, works on desktop.
- **Cost:** runs on free tiers (hosting, database with realtime, scheduled jobs).
- **Privacy:** minimal personal data (email, display name); account deletion supported.

## 11. Proposed Technical Approach

- Frontend: Next.js PWA with service worker and web push.
- Backend: Supabase (Postgres, Auth, Realtime) with server-side functions for bid validation and the auction clock.
- Ingestion: GitHub Actions scheduled workflow reading Cricsheet JSON.
- Hosting: Vercel free tier.
- Scoring: a single shared pure function used by ingestion previews, the rule editor preview, and leaderboard computation.

## 12. Milestones

1. **M1: Foundations.** Auth, leagues, player CSV import, scoring engine with dummy stats, leaderboard.
2. **M2: Auction.** Lobby, realtime Round 1, skip vote, squad page.
3. **M3: Round 2 and Main 11.** Unsold list, nominations, End Auction vote, Main 11 lock.
4. **M4: Real data.** Cricsheet ingestion, mapping queue, historical import, match feed.
5. **M5: Polish.** Rule editor with preview, regret view, charts, notifications, share cards, recap.
6. **M6: Dry run.** Test the full flow using a past IPL season’s data before the real season.

## 13. Success Metrics

- Auction completes without manual intervention in 95% of leagues.
- Leaderboard updates within a day of every match for the full season.
- At least 80% of managers open the app on match days.
- Zero scoring disputes caused by data errors that the admin cannot fix through overrides.

## 14. Assumptions and Open Questions

- Defaults for budget, squad size, increments, timers, and scoring values are proposals and are all league-configurable.
- The 2027 squads are not known yet, so the pool must be imported manually once franchises finalize squads.
- Cricsheet’s publishing lag during the live season should be tested early.
- To confirm: should skip votes need a majority or unanimity, and should the Main 11 be hidden from other managers until locked by everyone?
- To confirm: should super over and playoff matches score the same as league matches (default: yes for playoffs, no for super overs)?

## 15. Acceptance Criteria Highlights

- A 6-person auction completes Round 1 across all franchises with correct budgets and no double-sold players.
- A manager with a full squad cannot bid and sees spectator mode.
- Skip vote passing moves a player to Unsold; Round 2 contains only nominated players and runs exactly once.
- End Auction passes only with unanimous consent from eligible managers and cannot be undone.
- Main 11 cannot be edited after confirmation.
- Changing wicket points from 25 to 30 updates every team’s total and the history without re-ingesting any match.
- The worked example in section 6.8 produces exactly 75 for Team 1 and 75 for Team 2.
- An unowned player’s points appear in the regret view and in no team’s total.
