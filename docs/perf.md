# Performance Report (`docs/perf.md`)

Measured on **Windows (local Node.js)** using `npx tsx src/scripts/benchAuction.ts` against a `MongoMemoryReplSet` (1-node replica set) so all database transactions, indexes, and bulk writes execute for real without touching production data.

## 1. Before vs After Auction Engine Benchmark

| Metric | Before (TX per bid + full snapshot broadcast) | After (`LiveAuctionState` + write-behind + deltas) | Target | Status |
|---|---:|---:|---:|---|
| **Bid ack latency (p50)** | 13.43 ms | **0.05 ms** | — | **268x faster** |
| **Bid ack latency (p95)** | 17.23 ms | **0.15 ms** | < 150 ms (cloud) / < 60 ms (LAN) | **115x faster** |
| **Bid ack latency (p99)** | 18.30 ms | **0.76 ms** | — | **24x faster** |
| **Snapshot rebuild (p50)** | 5.52 ms | **0.04 ms** | < 300 ms | **138x faster** |
| **Snapshot rebuild (p95)** | 10.49 ms | **0.25 ms** | < 300 ms | **42x faster** |
| **Socket payload per bid** | 6,505 bytes | **263 bytes** | Delta only | **24.7x smaller** |
| **50 simultaneous bids burst** | 283.05 ms (1 winner) | **0.67 ms** (1 winner) | 1 winner | **422x faster** |
| **Process RSS memory** | 120.7 MB | **107.2 MB** | — | **-13.5 MB** |

> Note on cloud Atlas RTT: Previously, each bid executed ~7 sequential MongoDB queries inside a transaction plus a 2-step snapshot rebuild (`users.find({})` scanning all users in the DB!). At 30–60 ms cloud RTT per round trip, that added **270–540 ms per bid** on top of server CPU. The in-memory `LiveAuctionState` removes **all** DB reads and writes from the bid ack path (0 DB round trips per bid ack).

## 2. Static Asset Optimization (`public/images/`)

Converted oversized PNG assets to 960px-wide WebP (quality 80) and deleted originals:

| Image | Before (PNG) | After (WebP) | Reduction |
|---|---:|---:|---:|
| `hero-stadium` | 1,683 KB | **72 KB** | -95.7% |
| `player-allrounder` | 1,434 KB | **57 KB** | -96.0% |
| `player-keeper` | 1,379 KB | **48 KB** | -96.5% |
| `player-bowler` | 1,313 KB | **59 KB** | -95.5% |
| `player-batter` | 1,236 KB | **48 KB** | -96.1% |
| **Total** | **7,045 KB** | **284 KB** | **-96.0%** |

## 3. Changes Implemented

### Instrumentation
- Request timing middleware (`src/server/perf.ts`) with `Server-Timing` header, slow-request warnings (>250 ms), and rolling p50/p95/p99 histograms per route.
- Admin-only `GET /api/admin/perf` endpoint exposing route latencies, bid ack latency, event-loop lag, memory usage, boot DB RTT, host/Atlas region, and last 20 slow Mongo commands.
- MongoDB `monitorCommands: true` logging commands slower than 50 ms.
- `perf_hooks.monitorEventLoopDelay` warning above 50 ms lag spikes.
- Boot DB ping RTT & region probe.
- Client `WebVitalsReporter` (`web-vitals`: LCP, INP, CLS, TTFB) and `?debug=1` `DebugOverlay` showing transport, RTT, bid ack latency, clock offset, and last 10 events.

### Backend & Database
- **In-memory `LiveAuctionState` (`src/server/auctionService.ts`):** Synchronous bid validation and commit serialized per league via an async queue/mutex (`runSerialized`). Zero DB reads on the bid hot path.
- **Write-behind batch persistence:** Queued bids and coalesced lot updates flush via `bulkWrite` (`w: 1`) at most every 200 ms.
- **Durability boundaries:** `SOLD`/`UNSOLD`, budget/squad updates, round transitions, pause/resume, undo, and votes flush pending bids first and commit synchronously in a MongoDB transaction before announcing.
- **Crash recovery:** `recoverOnBoot()` reconciles the bid log, rebuilds memory, auto-pauses active auctions with downtime > 5s, and surfaces `recoveryWarning` to the admin.
- **Memory-only sweeper:** Replaced the 500 ms MongoDB polling sweeper with a pure in-memory check (zero per-tick DB reads).
- **Compact realtime deltas:** `auction:bid` (~263 B) and batched `auction:sold` / `auction:unsold` (including `budgetUpdates`) replace full 6.5 KB snapshots. Full snapshots are sent only on join, reconnect, or version gap.
- **Socket.IO tuning:** `transports: ["websocket", "polling"]`, `pingInterval: 10000`, `pingTimeout: 5000` (~15s dead-connection detection), `perMessageDeflate: { threshold: 1024 }`.
- **LRU session cache (`src/lib/lru.ts`):** 60-second TTL cache for session-to-user lookups, invalidated on logout and profile updates.
- **HTTP compression & keep-alive:** `compression({ threshold: 1024 })` and tuned `keepAliveTimeout` / `headersTimeout`.
- **DB pooling & indexes:** `minPoolSize: 5`, `maxPoolSize: 25`, `compressors: ["zlib"]`, added indexes on `lots({ leagueId, status })`, `bids({ leagueId, lotId, at })`, `playerMatchStats({ matchId, isSuperOver })`.
- **Caching & ETag:** Added `Cache-Control: private, max-age=15, stale-while-revalidate=60` and weak ETags (`304`) to `/leagues/:id/standings` and `/leagues/:id/matches`. Pre-warms standings cache after ingestion and rule changes.
- **Worker-thread ingestion (`src/ingest/worker.ts` + `workerRunner.ts`):** Offloads Cricsheet zip download, unzip, and JSON parsing off the main server event loop. Lazy-loaded on demand.

### Frontend
- Isolated `<AuctionCountdown />` component ticks locally without re-rendering the auction room page.
- Zustand selector store (`useAuctionStore`) applies deltas by version, drops stale events, and triggers snapshot resync on version gaps.
- Memoized `MemberList` and `BidHistoryList` components in the auction room.
- Optimistic bid button with instant pending state, double-tap guard, haptic feedback, and nack revert.
- Route-level `loading.tsx` skeleton for `/leagues/[id]`.
- Lazy-loaded `DebugOverlay` via `next/dynamic`.
- Service worker (`public/sw.js`) upgraded to versioned stale-while-revalidate for static shell assets; never caches `/api/` or `/socket.io`. Gracefully skipped in insecure HTTP LAN mode.

### Optional Local Network Mode (`LAN_MODE=1`)
- `src/server/lan.ts`: binds to `0.0.0.0`, auto-detects private IPv4 (ignoring virtual adapters, `LAN_HOST` override), prints terminal QR code + exposes `/api/lan/info` & `<LanQrCard />`.
- `docker-compose.lan.yml` + `npm run lan:db` for local single-node MongoDB replica set.
- `POST /api/lan/join`: quick device join with league code + display name in `LAN_MODE=1`.
- `/lan-check` diagnostic page measuring HTTP RTT and verifying reachability.
- `npm run league:export` & `npm run league:import [--dry-run]` for lossless ID-preserving transfer between LAN and Atlas.

## 4. Hosting & Region Recommendation

- **Users in India:** Co-locate both the Node.js server and MongoDB Atlas in **Mumbai (`ap-south-1`)** or **Singapore (`ap-southeast-1`)**.
  - Render/Railway Singapore + Atlas `ap-south-1` (Mumbai) adds ~30–40 ms cross-region RTT; co-locating both in Singapore (`ap-southeast-1`) or both in Mumbai (`ap-south-1`) keeps DB RTT around **1–5 ms**.
- **What could not be measured in this local environment:**
  - Live production Lighthouse mobile scores (LCP/INP/CLS) under 4G/4x CPU throttling on a deployed URL and real phone.
  - Cloud Atlas cluster region and live cross-region RTT (not encoded in `mongodb+srv://` URI; check Atlas UI).
  - Live Render/cloud CPU & memory during a 6-bot auction (local benchmark RSS was **107.2 MB**).
