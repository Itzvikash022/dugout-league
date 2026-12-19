# IPL Auction League: Implementation Prompt

Paste this into your coding agent (Claude Code, Cursor, etc.) together with the PRD and the existing UI repository. Everything below is written to the agent.

## 1. Role and goal

You are a senior full-stack engineer. Build the backend, realtime layer, data pipeline and frontend integration for the IPL Auction League described in the attached PRD. A UI already exists, built from that PRD. Make it fully functional using **MongoDB Atlas** as the only database. Do not use Firebase, Supabase or any other backend-as-a-service.

## 2. Ground rules

1. **The PRD is the source of truth for behaviour. The UI is a draft.** It was built from the PRD, so screens, actions and flows may differ from it, be missing things, or contain extras. Do not treat the UI as concrete. Do not restyle it.
2. **Audit first.** Before writing backend code, walk every screen and produce `docs/ui-audit.md` with: screen, data it shows, actions it offers, matching PRD feature, endpoints or socket events needed, and gaps. Where UI and PRD disagree, follow the PRD for behaviour and the UI for layout, and record the difference. If a PRD feature has no screen, add a minimal one in the same design language. If the UI has an extra feature the PRD lacks, keep it only if it is cheap and harmless, otherwise list it as a question.
3. **Keep components presentational.** Add a typed data layer (services and hooks) so components never touch Mongo or sockets directly. Replace mock data incrementally, screen by screen.
4. **Server authoritative.** The client is never trusted for money, timers, eligibility, or permissions.
5. **Everything configurable in the PRD stays configurable** (league settings, scoring rules).
6. **No paid services required.** Free tiers only.
7. **Decide, record, continue.** Write assumptions to `docs/decisions.md` and keep going. Stop and ask only for true blockers.
8. TypeScript strict mode, zod validation at every boundary (HTTP and socket), shared types between client and server, ESLint and Prettier, small commits.

## 3. Stack and architecture

Inspect the repo first. If the frontend is Next.js (App Router) with TypeScript, keep it. If it is another framework, keep it and add a Node server alongside.

- **Database:** MongoDB Atlas (the free M0 cluster is enough for friend groups). Use the official `mongodb` driver (or Mongoose, but pick one and stay consistent). Atlas runs as a replica set, so **multi-document transactions are available; use them** wherever money or ownership changes.
- **Server:** one long-running Node.js process (Express or Fastify custom server) that serves the web app, the REST API, and Socket.IO on the same origin. Reason: the auction needs persistent connections and a reliable clock, which serverless functions cannot provide. Deploy to a host that supports long-running processes (Render, Railway, Fly.io, or a small VPS) and check its current free-tier limits. If the host sleeps idle instances, the design in section 7 (deadline-based timers persisted in Mongo) must survive restarts.
- **Realtime:** Socket.IO with one room per league. If the socket drops, the client falls back to polling `GET /api/leagues/:id/auction/snapshot` every 2 seconds.
- **Auth:** Auth.js (NextAuth) with the MongoDB adapter. Providers: Google OAuth and email magic link over SMTP (any free SMTP or Resend free tier). Use httpOnly cookie sessions. Authenticate the socket handshake with the same session. If the framework is not Next.js, use an equivalent (Lucia or Passport) with the same behaviour.
- **Push notifications:** `web-push` with VAPID keys; store subscriptions in Mongo.
- **Jobs:** the ingestion module in section 9, triggerable three ways.
- **Tests:** Vitest or Jest for units and integration, Playwright for one or two end-to-end flows.

## 4. Delivery phases

Each phase must end with: app runs locally, tests pass, short notes on what to demo.

- **P0 Foundations.** Repo audit and `docs/ui-audit.md`, env config, Mongo connection singleton, index migrations, shared types, auth, leagues (create, join by link or code), memberships, league settings.
- **P1 Player pool and scoring.** CSV import, identity-mapping queue, the pure scoring function, rule config with versioning, rule editor API with preview, leaderboard computed from fixture stats.
- **P2 Ingestion.** Cricsheet module, CLI, in-app sync button, cron endpoint, GitHub Actions workflow, historical import, match feed, admin stat overrides.
- **P3 Auction Round 1.** Engine, sockets, lobby, bidding, skip vote, budgets, squads, spectator mode.
- **P4 Round 2, end vote, Main 11.** Unsold list, nominations, Round 2, End Auction vote, Main 11 selection and lock.
- **P5 Season experience.** Leaderboard, match feed, team and player pages, regret view, charts, head-to-head, recap.
- **P6 Extras.** Push and in-app notifications, share cards, audit log, export, league chat or comments.
- **P7 Hardening.** Concurrency tests, bot-simulated auction, dry run on a past IPL season, README and runbook.

## 5. Data model (MongoDB collections)

Auth.js adapter manages `users`, `accounts`, `sessions`, `verification_tokens`. Create all indexes in an idempotent migration script run on boot.

- **leagues:** `name`, `code` (unique), `ownerId`, `status` (SETUP, LOBBY, ROUND1, UNSOLD\_REVIEW, ROUND2, AUCTION\_CLOSED, SEASON, COMPLETE), `settings` (managers, squad min and max, budget, base price, bid ladder, timers, franchise order, player order, skip threshold, nomination limit, permission mode for rule edits, tiebreaker), `rulesVersion`, `paused`, timestamps.
- **memberships:** `leagueId`, `userId`, `role` (admin, manager, spectator), `teamName`, `teamColor`, `budgetRemaining`, `squadCount`, `ready`, `main11PlayerIds`, `main11LockedAt`. Unique on (`leagueId`, `userId`).
- **players** (league-scoped): `leagueId`, `name`, `franchise`, `role`, `nationality`, `basePrice`, `cricsheetId` (nullable), `mappingStatus` (mapped, needs\_review, unmatched), `active`. Index on (`leagueId`, `franchise`).
- **lots:** `leagueId`, `playerId`, `round` (1 or 2), `order`, `status` (QUEUED, LIVE, SOLD, UNSOLD, SKIPPED), `currentBid`, `currentBidderId`, `bidCount`, `endsAt`, `finalPrice`, `winnerId`, `version`. Partial unique index on `leagueId` where `status = LIVE`, so only one live lot exists per league.
- **bids:** `leagueId`, `lotId`, `userId`, `amount`, `at`, `clientBidId`. Unique on (`lotId`, `clientBidId`) for idempotency.
- **votes:** `leagueId`, `type` (skip, end), `subjectId`, `userId`, `choice`, `at`. Unique on (`type`, `subjectId`, `userId`).
- **nominations:** `leagueId`, `playerId`, `nominatedBy`, `at`. Unique on (`leagueId`, `playerId`).
- **squadPlayers:** `leagueId`, `userId`, `playerId`, `price`, `round`, `acquiredAt`. Unique on (`leagueId`, `playerId`).
- **matches** (global, shared by all leagues): `_id` = Cricsheet match id, `season`, `date`, `venue`, `teams`, `matchNumber`, `stage`, `outcome`, `sourceHash`, `version`, `ingestedAt`.
- **playerMatchStats** (global): `matchId`, `cricsheetPlayerId`, `name`, `team`, `played`, `runs`, `balls`, `fours`, `sixes`, `dismissed`, `dismissalKind`, `duck`, `wickets`, `legalBalls`, `runsConceded`, `maidens`, `dots`, `wides`, `noBalls`, `catches`, `stumpings`, `runOuts`, `overrides` (admin patch, audit logged). Unique on (`matchId`, `cricsheetPlayerId`).
- **scoringRules:** append-only history: `leagueId`, `version`, `rules` (map of rule key to `{ value, enabled }`), `changedBy`, `at`.
- **notifications**, **pushSubscriptions**, **auditLogs**, **ingestionRuns** (`trigger`, `startedAt`, `finishedAt`, `status`, `added`, `updated`, `errors`), **locks** (`_id`, `expiresAt`, TTL index), **meta** (holds a global `statsVersion` counter bumped by ingestion).

## 6. Authorization

- Middleware: `requireSession`, `requireMember(leagueId)`, `requireAdmin(leagueId)`. Apply the role matrix from PRD section 3.
- Sockets: only members can join a league room; every socket event re-checks membership and eligibility.
- Global ingestion affects all leagues, so allow the sync button for any league admin, rate-limited to one run at a time and a 2-minute minimum gap (enforced by the lock).
- Rate-limit bids and votes per user. Use helmet, same-origin CORS, and CSRF protection on cookie-authenticated mutations.

## 7. Auction engine

Implement an `AuctionService` with a single owner process per league. Methods: `startRound`, `placeBid`, `proposeSkip`, `castSkipVote`, `finalizeLot`, `nominate`, `startRound2`, `openEndVote`, `castEndVote`, `pause`, `resume`, `undoLastSale`, `endRound`.

**Clock.** Do not rely on in-memory timers alone. Every live lot stores `endsAt` (UTC) in Mongo. Run a sweeper every 500 ms that finds LIVE lots with `endsAt <= now` and finalizes them, and also schedule a `setTimeout` for precision. On each accepted bid, set `endsAt = max(endsAt, now + resetWindow)` (record this choice in decisions.md; the PRD says the timer resets to the short window). Send `serverNow` with every snapshot so clients compute an offset and render the countdown from `endsAt`.

**Bid validation (all must pass, enforced atomically).**

1. League is in ROUND1 or ROUND2, not paused; lot is LIVE and `now < endsAt`.
2. Bidder is a manager (not spectator), squad not full, and not already the highest bidder.
3. Amount equals the next valid increment from the ladder (or higher, if you allow jump bids; keep it configurable).
4. Budget rule: `budgetRemaining - amount >= max(0, minSquad - (squadCount + 1)) * minBasePrice`.
5. Write path: inside a transaction, compare-and-set the lot (`findOneAndUpdate` with `status: LIVE`, `currentBid: expectedCurrent`, `endsAt > now`), then insert the bid. If the compare fails, reject with the code `OUTBID` and send the fresh state. Two simultaneous bids must produce exactly one winner.
6. Return an ack of the form `{ ok, code, message }`; reasons use stable codes (`NOT_ELIGIBLE`, `OUTBID`, `BUDGET`, `TOO_LATE`, `INVALID_AMOUNT`).

**Finalize.** In one transaction: compare-and-set the lot from LIVE to SOLD or UNSOLD, then (if sold) decrement the winner’s `budgetRemaining`, increment `squadCount`, insert `squadPlayers`. A second finalize call must be a no-op. Managers whose squad becomes full are flagged as spectators for later lots.

**Flow control.**

- When Round 1 starts, pre-generate lots in franchise order, then player order within each franchise.
- After each result, wait the configured interstitial delay (default 3 seconds), then promote the next QUEUED lot to LIVE.
- If every manager is full, or no lots remain, end the round.
- Round 1 ends in UNSOLD\_REVIEW. The unsold list includes UNSOLD and SKIPPED lots.
- Nominations (PRD 6.4) fill a Round 2 queue. Starting Round 2 generates lots from nominations in franchise order. After Round 2, the league moves to AUCTION\_CLOSED, which is terminal for buying. There is no Round 3.
- **Skip vote:** allowed only while `bidCount == 0`; one vote per eligible manager; passes at the configured threshold; the lot then moves to SKIPPED.
- **End Auction vote:** passes only with unanimous yes votes from eligible managers; the result is irreversible and sets AUCTION\_CLOSED.
- **Pause and resume:** on resume, extend `endsAt` by the paused duration.
- **Undo last sale:** admin only, within 10 seconds; reverse the transaction, re-queue the lot as next, write an audit entry.

**Recovery.** On server boot, scan leagues in ROUND1 or ROUND2: finalize overdue LIVE lots, reschedule timers for the rest, and if the process was down for more than a few seconds, auto-pause the league and notify the admin. Add a test that kills and restarts the server mid-lot.

## 8. Scoring engine

- A pure module with no IO: `computePlayerMatchPoints(stats, rules) -> { total, breakdown }`. `breakdown` maps each rule key to the points it contributed (used by the player detail UI).
- Rule keys (all values editable and individually toggleable): `run`, `four`, `six`, `milestone25`, `milestone50`, `milestone75`, `milestone100`, `duck`, `dismissed`, `wicket`, `haul3`, `haul4`, `haul5`, `maiden`, `dotBall`, `wide`, `noBall`, `catch`, `stumping`, `runOut`, `playingXI`, `teamWin`, plus optional `strikeRateBand` and `economyBand`. Use the defaults from PRD 6.8.
- Milestones award the highest tier reached only (not cumulative); haul bonuses likewise. Record this in decisions.md.
- Aggregation: `computeLeagueStandings(league, players, stats, rules)` returns points per player per match, per team per match, and season totals. A squad player earns base points; a Main 11 player earns base points x 2 for that owner. Unowned players still get points (for the regret view).
- Memoize results in memory keyed by (`leagueId`, `rulesVersion`, `statsVersion`). At about 250 players and 74 matches this is cheap; do not build a persistent points cache unless profiling demands it.
- **Rule editor:** `POST /rules/preview` accepts a draft rule set and returns standings before and after without saving; `PUT /rules` appends a new version, bumps `rulesVersion`, writes an audit log entry, and broadcasts `leaderboard:updated`. Honor the league’s permission mode (admin only, or majority vote) and the freeze-at-season-start option.
- Required unit test: the PRD worked example (wicket = 25; Team 1 = 75, Team 2 = 75, unowned player = 25).

## 9. Cricsheet ingestion

Build one shared module, `src/ingest/`, exposing `runIngestion({ trigger, force, matchIds })`. All triggers call it.

**The three triggers.**

1. **GitHub Actions** runs `npm run ingest`, a CLI that connects straight to Atlas using the `MONGODB_URI` repository secret. No website needs to be running.
2. **In-app Sync button** for admins: `POST /api/admin/ingest` starts a run on the long-running server and returns a `runId`; the UI polls `GET /api/admin/ingest/:runId` (or listens on a socket event) for progress and shows the result and last sync time.
3. **Cron endpoint** for any external pinger: `POST /api/cron/ingest` with header `Authorization: Bearer <CRON_SECRET>`.

All three share a Mongo lock so only one run executes at a time, and each records an `ingestionRuns` document with its trigger.

**Run steps.**

1. Acquire the lock (TTL 10 minutes); if held, return `already_running`.
2. Download the IPL archive from `https://cricsheet.org/downloads/ipl_male_json.zip`. Check the Cricsheet downloads page for a recently-added archive and use it for incremental runs if one exists; otherwise use the full archive and skip matches already stored.
3. Unzip in memory or to a temp directory; process only `<matchId>.json` files.
4. Compute a hash for each file; skip if the stored `sourceHash` matches (idempotent); if the hash changed, treat it as a correction, replace that match’s stats, and note it in the run log.
5. For each match, in a transaction: upsert `matches`, then bulk upsert `playerMatchStats`.
6. Resolve unmapped league players to Cricsheet ids (see below), bump `meta.statsVersion`, create post-match notifications, and emit `leaderboard:updated` to affected leagues.
7. Release the lock, finalize the `ingestionRuns` record.

**Parsing rules (verify each against real sample files and cover them with fixtures).**

- Player identity: use `info.registry.people` (name to Cricsheet id).
- Played: anyone in `info.players` for either team, plus anyone who batted, bowled, or fielded (covers Impact Players).
- Batting: runs and balls from `runs.batter`; wides do not count as balls faced. Dismissal from `wickets[]` (`player_out`, `kind`). Duck means dismissed having faced at least one ball with 0 runs.
- Bowling: legal balls exclude wides and no-balls. Runs conceded = batter runs + wides + no-balls (not byes or leg byes). Dot ball = legal ball with zero runs conceded. Maiden = a complete over of six legal balls with zero runs conceded by that bowler.
- Wickets credited to the bowler: bowled, caught, caught and bowled, lbw, stumped, hit wicket. Not credited: run out, retired hurt, retired out, obstructing the field.
- Fielding: catches from `fielders` on caught dismissals (caught and bowled credits the bowler), stumpings, run-outs; ignore substitute fielders.
- Super overs: parse separately and exclude from stats unless a league setting enables them.
- Match result: team win bonus from `info.outcome.winner`; no result or abandoned scores nothing. Add a setting for super-over winners.
- Team and franchise names change over time (for example Bangalore vs Bengaluru); keep a normalization map.

**Player mapping.** Imported pool players start with `cricsheetId = null`. Match by normalized name against the registry (and last-name plus franchise as a tiebreaker). Anything ambiguous or unmatched appears in the admin mapping queue with a one-click assign. Debutants are matched when their first match is ingested.

**Historical import:** `npm run ingest -- --history` imports all seasons once so player cards can show past stats.

**Admin overrides:** an endpoint and form to patch a player’s stats for a match; stored in `overrides`, always audit logged, and reapplied if the match is re-ingested.

**Sample GitHub Actions workflow** (`.github/workflows/ingest.yml`):

```yaml
name: ingest-ipl-stats
on:
  schedule:
    - cron: '0 */3 * * *'
  workflow_dispatch:
jobs:
  ingest:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npm run ingest
        env:
          MONGODB_URI: ${{ secrets.MONGODB_URI }}
```

Document in the README how to set the secret and how to switch to the cron-endpoint approach (a `curl` step with `CRON_SECRET`) instead.

## 10. API surface (REST, JSON, zod-validated)

Treat this as a starting list and align it with the UI audit.

- **Leagues:** create, get, update settings (until the auction starts), join by code, list members, set ready, transfer admin, rotate invite code.
- **Players:** list and filter, import CSV (with dry-run preview and error report), add, edit, remove, replace, mapping queue and assign.
- **Auction:** snapshot, start Round 1, unsold list, nominate and un-nominate, start Round 2, admin pause, resume, undo, end round. (Bids and votes go over sockets, with REST fallbacks that call the same service.)
- **Squads:** my squad, any squad, set and lock Main 11.
- **Rules:** get current and history, preview, update.
- **Season:** standings, match list and match detail, team detail, player detail with per-rule breakdown, regret view, head-to-head, charts data, recap.
- **Admin:** ingestion trigger and status, stat overrides, audit log, export.
- **Notifications:** list, mark read, register or remove push subscription, preferences.
- **Health:** `GET /healthz`.

## 11. Socket events

- **Client to server (with acks):** `auction:bid`, `auction:skip:propose`, `auction:vote`, `auction:nominate`, `auction:endvote:open`, `auction:endvote:cast`, admin controls.
- **Server to client:** `auction:snapshot` (full state with `serverNow`; sent on join and reconnect), `auction:lot`, `auction:bid`, `auction:sold`, `auction:unsold`, `auction:skipVote`, `auction:state`, `member:update`, `leaderboard:updated`, `notification`.
- Emit only to the league room. Keep payloads small and always include a version number so clients can ignore stale messages.

## 12. Season computations

All derived from stored stats and current rules, never stored as truth:

- Standings with the configured tiebreaker, per-match deltas, rank movement.
- Regret view: unowned players by points, plus what-if totals per team and each manager’s costliest underperformers.
- Value metrics: points per credit spent, best bargain, biggest flop.
- Charts: cumulative points race, gap to leader, points by category.

## 13. Notifications

In-app inbox plus web push for the events listed in PRD 6.12. Respect per-user preferences. Deliver the post-match update after each ingestion that adds matches, and a daily digest at the user’s chosen time (use a small scheduler in the server process).

## 14. Quality, security, observability

- Structured logging (pino), request IDs, a `/healthz` check, and error reporting to logs only (no paid tools).
- Never expose other managers’ private data (for example an unlocked Main 11 when the league hides it).
- Sanitize all user-provided text (team names, chat).
- Atlas indexes are created by the migration script; document the backup approach (Atlas free-tier limits apply).

## 15. Testing and simulation

- **Unit:** scoring (including the PRD worked example), every parsing rule using real Cricsheet fixtures (include a match with a super over, a rain-affected match, wides and no-balls, a run-out, a maiden over, and an Impact Player).
- **Integration:** 50 simultaneous bids on one lot yield exactly one winner and correct budgets; double finalize is a no-op; budget reserve blocks overspending; skip vote only before the first bid; End Auction needs unanimity; Round 2 only contains nominated players and runs once; Main 11 cannot change after lock; server restart mid-lot recovers.
- **Simulation:** `npm run simulate:auction` runs a full 6-bot auction (with random bid behaviour) end to end and asserts the invariants (no player owned twice, budgets never negative, squad sizes within limits).
- **Dry run:** load a completed past IPL season as if it were live, feed matches in order through ingestion, and verify standings against hand-calculated results for at least three matches.
- **E2E (Playwright):** sign in, create league, join with a second user, bid, and see the leaderboard update.

## 16. Environment and deployment

Provide `.env.example` with: `MONGODB_URI`, `AUTH_SECRET`, `AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAIL_SERVER`, `EMAIL_FROM`, `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Include npm scripts: `dev`, `build`, `start`, `test`, `migrate`, `seed`, `ingest`, `simulate:auction`. The `seed` script creates a demo league with a sample player pool and fixture stats so every screen can be exercised without live data.

## 17. Definition of done

- Every acceptance criterion in PRD section 15 passes.
- `docs/ui-audit.md` and `docs/decisions.md` exist and are current.
- All three ingestion triggers work and share one lock.
- A README covers local setup, Atlas setup, deployment, GitHub Actions secret setup, and the runbook for common problems (stuck auction, bad stats, unmapped players).
- Final message to me: list what was built per phase, what differs from the PRD or UI and why, open questions, and suggested UI improvements discovered during integration.
