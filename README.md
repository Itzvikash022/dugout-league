# Dugout League

Private, mobile-first IPL-style fantasy auction PWA built with **Next.js 15 (App Router)**, **Express + Socket.IO** single custom Node server, and **MongoDB Atlas** (zero Firebase/Supabase, zero paid services required).

## Quick Start (Local)

1. Copy `.env.example` to `.env` and fill in `MONGODB_URI` (MongoDB Atlas M0 free tier or local replica set) and `AUTH_SECRET`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run index migrations and seed the demo league (`DEMO26`):
   ```bash
   npm run migrate
   npm run seed
   ```
4. Start the dev server (Next.js + REST API + Socket.IO on one origin):
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`. In dev mode without SMTP, magic sign-in links display right on `/auth` and log to the server console.

## Key Scripts

- `npm run dev` — Run custom server in dev mode (`tsx watch server.ts`)
- `npm run build` — Build Next.js client + compile server TypeScript (`dist/server.js`)
- `npm start` — Run compiled production server
- `npm test` — Run unit + MongoMemoryReplSet integration tests (`vitest`)
- `npm run test:e2e` — Run Playwright E2E flow against an in-memory replica set (requires `npm i -D @playwright/test && npx playwright install chromium` once)
- `npm run migrate` — Idempotently create all MongoDB indexes
- `npm run seed` — Seed demo league `DEMO26` with sample players & matches
- `npm run seed:dryrun` — Seed `DRY26` league with the real IPL 2026 squads extracted from Cricsheet
- `npm run ingest` — Run Cricsheet incremental ingestion (`-- --history` for all seasons, `-- --force` to re-parse)
- `npm run ingest -- --replay --season 2026 --until 5` — Chronologically replay IPL 2026 matches up to match number or `YYYY-MM-DD` date (optional `--archive <path>`)
- `npm run replay:reset` — Wipe replayed matches/stats (refuses to run unless DB name contains `dryrun` or `test`)
- `npm run simulate:auction` — Run 6-bot end-to-end auction verifying all invariants

## WhatsApp Share Cards (`next/og`)

Member-authenticated server-side PNG cards (1080×1080):
- `/api/share/leaderboard/:leagueId`
- `/api/share/team/:leagueId/:userId`
- `/api/share/recap/:leagueId`

All cards include `"Updated after the match"` and the last Cricsheet sync timestamp.

## Cricsheet Ingestion (3 Triggers, Shared Mongo Lock)

1. **GitHub Actions (recommended, free):** Add `MONGODB_URI` to your repository Secrets (`Settings -> Secrets and variables -> Actions`). The workflow at `.github/workflows/ingest.yml` runs every 3 hours and supports manual `workflow_dispatch`.
2. **In-app Admin Sync button:** League admins can trigger sync from `/leagues/[id]/admin` (rate-limited to 1 run every 2 minutes).
3. **External Cron endpoint:** `POST /api/cron/ingest` with header `Authorization: Bearer <CRON_SECRET>`.

## Deploying (Free Tier)

Deploy as a **long-running Node.js service** (Render, Railway, Fly.io, or small VPS) so Socket.IO and the auction timer stay alive:
- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm start`
- Health check: `GET /healthz` (also aliased at `GET /api/healthz`)

### Wake-up & Free-Tier Hosting (Render)

1. Set the repository variable `APP_URL` in GitHub (`Settings -> Secrets and variables -> Actions -> Variables`) to your public Render URL (e.g. `https://dugout-league.onrender.com`).
2. Before an auction starts, run the **wake-app** workflow manually from the GitHub Actions tab (`.github/workflows/wake-app.yml`). It pings `${APP_URL}/healthz` with a 90s timeout + retries to warm up a sleeping free instance.
3. Optional: set `KEEPALIVE_URL` on Render to your public URL (never `localhost`). While at least one league is in `LOBBY`, `ROUND1`, `UNSOLD_REVIEW`, or `ROUND2`, the server pings `${KEEPALIVE_URL}/healthz` every 10 minutes. When no auction is active, it stays silent so you do not burn free instance hours.
4. **Caveats:** Render free workspaces include about **750 free instance hours per month** (shared across services). Render may also restart free instances at any time; our deadline-based timers (`endsAt` in MongoDB) and boot recovery (`recoverOnBoot`) handle mid-auction restarts safely.

## Runbook

- **Stuck auction:** Server runs a 500ms sweeper for overdue lots. Admins can click **Pause -> Resume** or **End Round** inside `/leagues/[id]/auction`.
- **Bad match stats:** Open `/leagues/[id]/admin` (or `POST /api/leagues/:id/overrides`) to apply an audit-logged stat override. Overrides automatically persist across future re-ingestions.
- **Unmapped players:** Open `/leagues/[id]/pool`, locate players with status `unmatched` / `needs_review`, select the matching Cricsheet ID, and click **Assign**.

## Local Network Mode (Same Wi-Fi Auction)

When friends are in the same room, one person can host the auction on a laptop over local Wi-Fi with sub-10ms round-trips and zero dependency on the internet or cloud DB:

1. **Start local MongoDB replica set (transactions require a replica set):**
   ```bash
   npm run lan:db
   ```
   *(Requires Docker Desktop on Windows/macOS/Linux. Alternatively run local `mongod --replSet rs0` and execute `rs.initiate()` in `mongosh`.)*
2. **Build and start in LAN Mode:**
   ```bash
   npm run build
   LAN_MODE=1 MONGODB_URI=mongodb://127.0.0.1:27017/ipl_auction_league?replicaSet=rs0 npm start
   ```
   *(On PowerShell: `$env:LAN_MODE="1"; $env:MONGODB_URI="mongodb://127.0.0.1:27017/ipl_auction_league?replicaSet=rs0"; npm start`)*
   - Override auto-detected IP with `LAN_HOST=192.168.1.x` if needed.
   - The terminal displays the join URL and a scannable QR code.
3. **Firewall & Wi-Fi tips (Windows):**
   - Allow inbound TCP port `3000` in Windows Defender Firewall on your Private network.
   - Keep the host laptop plugged in and disable sleep during the auction.
   - Verify connectivity from phones at `http://<LAN_IP>:3000/lan-check` (if blocked, disable AP/client isolation on the router or use a mobile hotspot).
   - Optional HTTPS for SW/PWA/Push on phones: install `mkcert`, generate certs via `npm run lan:https`, install the root CA on phones, and set `LAN_HTTPS_CERT` / `LAN_HTTPS_KEY`.
4. **Move the league to Atlas after the auction:**
   ```bash
   npm run league:export -- <LEAGUE_CODE> auction-export.json
   MONGODB_URI="<ATLAS_URI>" npm run league:import -- auction-export.json --dry-run
   MONGODB_URI="<ATLAS_URI>" npm run league:import -- auction-export.json
   ```

## Documentation

- `docs/perf.md` — Performance baseline, after-optimization benchmarks, and hosting notes
- `docs/ui-audit.md` — Full screen-by-screen audit against Stitch mockups and PRD
- `docs/decisions.md` — Architecture and behaviour decisions
