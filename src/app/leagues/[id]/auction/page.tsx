"use client";

import { memo, useEffect, useRef, useState, use } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Pause, Play, RotateCcw, SkipForward, Clock, Wifi, WifiOff, AlertTriangle, Square } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { AuctionCountdown } from "@/components/AuctionCountdown";
import { PlayerPhoto } from "@/components/ui/PlayerPhoto";
import { useLeagueSocket } from "@/hooks/useLeagueSocket";
import { apiFetch, franchiseBadgeColor, formatCr } from "@/lib/api";
import { getNextValidBid, getMaxSafeBid } from "@/lib/auctionMath";
import type { AuctionSnapshot } from "@/lib/types";

const DebugOverlay = dynamic(
  () => import("@/components/DebugOverlay").then((m) => m.DebugOverlay),
  { ssr: false }
);

const MemberList = memo(function MemberList({
  members,
  maxSquad,
}: {
  members: AuctionSnapshot["members"];
  maxSquad: number;
}) {
  return (
    <div className="space-y-2">
      {members.map((m) => (
        <div
          key={m.userId}
          className="flex items-center justify-between rounded-md bg-surface-low px-3 py-2.5 text-sm border border-outline-subtle"
        >
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.teamColor }} />
            <div>
              <div className="font-semibold leading-tight">{m.teamName}</div>
              <div className="text-[11px] text-text-dim">
                {m.squadCount}/{maxSquad} players
                {m.isSpectator ? " · Full" : ""}
              </div>
            </div>
          </div>
          <span className="font-mono font-semibold text-secondary tabular-nums">
            {formatCr(m.budgetRemaining)}
          </span>
        </div>
      ))}
    </div>
  );
});

const BidHistoryList = memo(function BidHistoryList({
  bids,
}: {
  bids: AuctionSnapshot["recentBids"];
}) {
  if (bids.length === 0) {
    return <p className="text-sm text-text-dim">No bids on this player yet.</p>;
  }
  return (
    <div className="space-y-1.5 max-h-52 overflow-y-auto">
      {bids.map((b) => (
        <div
          key={b._id}
          className="flex items-center justify-between rounded-md bg-surface-low px-3 py-2 text-sm"
        >
          <span className="font-semibold">{b.teamName}</span>
          <span className="font-mono font-bold text-tertiary">{formatCr(b.amount)}</span>
        </div>
      ))}
    </div>
  );
});

export default function AuctionRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { snapshot, connected, clockOffsetMs, emitWithAck, refreshSnapshot } = useLeagueSocket(id);
  const [me, setMe] = useState<{ _id: string } | null>(null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [bidding, setBidding] = useState(false);
  const [optimisticAmount, setOptimisticAmount] = useState<number | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    apiFetch<{ ok: boolean; user: { _id: string } | null }>("/api/auth/me").then((r) => setMe(r.user));
  }, []);

  function showToast(text: string, ok = true) {
    setToast({ text, ok });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }

  const lot = snapshot?.currentLot ?? null;
  const player = lot?.player ?? null;
  const myMember = snapshot?.members.find((m) => m.userId === me?._id) ?? null;
  const isAdmin = myMember?.role === "admin";
  const isSpectator = myMember?.isSpectator ?? true;
  const isHighestBidder = Boolean(lot && me && lot.currentBidderId === me._id);

  const nextBid =
    lot && snapshot
      ? getNextValidBid(
          lot.currentBid,
          lot.bidCount,
          player?.basePrice ?? snapshot.league.settings.defaultBasePrice,
          snapshot.league.settings.bidLadder
        )
      : 0;

  const maxSafe =
    myMember && snapshot
      ? getMaxSafeBid(myMember.budgetRemaining, myMember.squadCount, snapshot.league.settings)
      : 0;

  const canBid =
    !isSpectator &&
    !isHighestBidder &&
    !snapshot?.league.paused &&
    lot?.status === "LIVE" &&
    nextBid <= maxSafe + 0.001;

  async function placeBid() {
    if (!lot || bidding || !canBid) return;
    setBidding(true);
    setOptimisticAmount(nextBid);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(25);
    }
    const clientBidId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ack = connected
      ? await emitWithAck("auction:bid", {
          lotId: lot._id,
          amount: nextBid,
          clientBidId,
          expectedCurrent: lot.currentBid,
        })
      : await apiFetch<{ ok: boolean; code: string; message: string }>(`/api/leagues/${id}/auction/bid`, {
          method: "POST",
          body: JSON.stringify({
            lotId: lot._id,
            amount: nextBid,
            clientBidId,
            expectedCurrent: lot.currentBid,
          }),
        });
    setOptimisticAmount(null);
    showToast(ack.message, ack.ok);
    if (!ack.ok) refreshSnapshot();
    setBidding(false);
  }

  async function voteSkip() {
    if (!lot) return;
    const ack = await emitWithAck("auction:skip:propose", { lotId: lot._id, choice: "yes" });
    showToast(ack.message, ack.ok);
    refreshSnapshot();
  }

  async function openEndVote() {
    setConfirmEndOpen(false);
    const ack = await emitWithAck("auction:endvote:open", {});
    showToast(ack.message, ack.ok);
    refreshSnapshot();
  }

  async function castEndVote(choice: "yes" | "no") {
    const ack = await emitWithAck("auction:endvote:cast", { choice });
    showToast(ack.message, ack.ok);
    refreshSnapshot();
  }

  async function adminAction(path: string, label: string) {
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/leagues/${id}/auction/${path}`, {
      method: "POST",
    });
    showToast(res.message || label, res.ok);
    refreshSnapshot();
  }

  const highestTeam = snapshot?.members.find((m) => m.userId === lot?.currentBidderId)?.teamName ?? null;
  const displayBid =
    optimisticAmount !== null
      ? optimisticAmount
      : lot && player
      ? lot.bidCount === 0
        ? player.basePrice
        : lot.currentBid
      : 0;

  return (
    <div className="min-h-screen bg-bg pb-24 md:pb-10">
      <LeagueNav leagueId={id} leagueName={snapshot?.league.name} leagueStatus={snapshot?.league.status} />

      <main className="mx-auto max-w-[1280px] px-4 py-5 md:px-6 space-y-5">
        {/* Connection & Progress Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${connected ? "bg-success-container text-green-300" : "bg-primary/20 text-red-300"}`}>
              {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {connected ? "LIVE SOCKET" : "RECONNECTING (2s poll)"}
            </span>
            {snapshot?.league.paused && (
              <span className="badge bg-tertiary-container text-yellow-200">PAUSED</span>
            )}
            {isSpectator && (
              <span className="badge bg-surface-mid text-text-muted border border-outline-subtle">
                SPECTATOR MODE
              </span>
            )}
            {snapshot?.progress.franchise && (
              <span className="font-mono text-xs text-text-muted">
                Franchise {snapshot.progress.franchise} ({snapshot.progress.franchiseIndex}/{snapshot.progress.totalFranchises}) ·{" "}
                {snapshot.progress.completedInRound}/{snapshot.progress.totalInRound} done · {snapshot.progress.remainingInRound} left
              </span>
            )}
          </div>

          {["ROUND1", "ROUND2", "UNSOLD_REVIEW"].includes(snapshot?.league.status ?? "") && !isSpectator && (
            <button
              onClick={() => setConfirmEndOpen(true)}
              className="badge bg-surface-low border border-outline-subtle text-text-muted hover:text-primary px-3 py-1.5"
            >
              <AlertTriangle className="h-3.5 w-3.5" /> End Auction Vote
            </button>
          )}
        </div>

        {/* Recovery Warning Banner */}
        {snapshot?.recoveryWarning && (
          <div className="rounded-md border border-tertiary/50 bg-tertiary-container/40 px-4 py-3 text-sm text-yellow-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{snapshot.recoveryWarning}</span>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div
            className={`rounded-md border px-4 py-2.5 text-sm font-semibold ${
              toast.ok
                ? "border-success/40 bg-success-container/60 text-green-200"
                : "border-primary/40 bg-primary/15 text-red-200"
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Active End Auction Vote Banner */}
        {snapshot?.endVote.active && (
          <div className="card border-primary/50 bg-surface-variant p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-xl font-bold text-primary">End Auction Vote Active</h3>
              <p className="text-xs text-text-muted">
                Requires unanimous YES from all eligible managers ({snapshot.endVote.yesCount}/{snapshot.endVote.needed}). Irreversible!
              </p>
            </div>
            {!isSpectator && !snapshot.endVote.userChoice && (
              <div className="flex gap-2">
                <button onClick={() => castEndVote("yes")} className="btn-primary text-sm px-4 py-2">Vote YES (Close)</button>
                <button onClick={() => castEndVote("no")} className="btn-secondary text-sm px-4 py-2">Vote NO</button>
              </div>
            )}
          </div>
        )}

        {/* Non-live states */}
        {snapshot && !["ROUND1", "ROUND2"].includes(snapshot.league.status) && (
          <div className="card p-8 text-center space-y-4">
            <h2 className="font-display text-3xl font-bold">
              Auction Status: {snapshot.league.status.replace("_", " ")}
            </h2>
            <div className="flex flex-wrap justify-center gap-3">
              {snapshot.league.status === "LOBBY" && (
                <Link href={`/leagues/${id}/lobby`} className="btn-primary">Go to Lobby</Link>
              )}
              {snapshot.league.status === "UNSOLD_REVIEW" && (
                <Link href={`/leagues/${id}/unsold`} className="btn-primary">Nominate Unsold Players (Round 2)</Link>
              )}
              {["AUCTION_CLOSED", "SEASON", "COMPLETE"].includes(snapshot.league.status) && (
                <Link href={`/leagues/${id}/squad`} className="btn-sky">Pick & Lock Main 11</Link>
              )}
            </div>
          </div>
        )}

        {/* Main Auction Grid */}
        {snapshot && ["ROUND1", "ROUND2"].includes(snapshot.league.status) && (
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Spotlight Card */}
            <div className="lg:col-span-8 space-y-5">
              <div className="card p-5 md:p-7 space-y-6">
                {lot && player ? (
                  <>
                    <div className="flex flex-col sm:flex-row gap-5 items-start sm:items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="h-24 w-24 md:h-28 md:w-28 rounded-xl border border-outline-subtle bg-gradient-to-b from-surface-mid to-surface-low overflow-hidden flex items-end justify-center shrink-0">
                          <PlayerPhoto
                            name={player.name}
                            role={player.role}
                            className="h-full w-full object-contain object-bottom"
                          />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <span className={`badge border ${franchiseBadgeColor(player.franchise)}`}>
                              {player.franchise}
                            </span>
                            <span className="badge bg-surface-mid text-text-muted">{player.role}</span>
                            <span className="badge bg-secondary/15 text-secondary">ROUND {lot.round}</span>
                          </div>
                          <h1 className="font-display text-4xl md:text-5xl font-bold leading-none">
                            {player.name}
                          </h1>
                          <p className="mt-1.5 font-mono text-xs text-text-dim">
                            Base price: {formatCr(player.basePrice)} · {player.nationality || "IPL"}
                          </p>
                        </div>
                      </div>

                      {/* Isolated Countdown Timer */}
                      <AuctionCountdown
                        endsAt={lot.endsAt}
                        paused={snapshot.league.paused}
                        clockOffsetMs={clockOffsetMs}
                      />
                    </div>

                    {/* Current Bid */}
                    <div className="rounded-lg bg-surface-low border border-outline-subtle p-5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-text-dim">
                          {optimisticAmount !== null
                            ? "Sending Bid..."
                            : lot.bidCount === 0
                            ? "Opening Price"
                            : "Current Highest Bid"}
                        </div>
                        <div
                          className={`font-mono text-4xl font-bold tabular-nums transition-opacity ${
                            optimisticAmount !== null ? "text-tertiary/70" : "text-tertiary"
                          }`}
                        >
                          {formatCr(displayBid)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-semibold uppercase tracking-wider text-text-dim">Leading Team</div>
                        <div className="font-display text-2xl font-bold text-text-main">
                          {highestTeam ?? "No bids yet"}
                        </div>
                        <div className="text-xs text-text-dim font-mono">{lot.bidCount} bid(s)</div>
                      </div>
                    </div>

                    {/* Action Controls */}
                    {!isSpectator && (
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          onClick={placeBid}
                          disabled={!canBid || bidding}
                          className="btn-primary flex-1 min-w-[200px] text-lg py-4 font-display tracking-wide"
                        >
                          {bidding
                            ? "Submitting Bid..."
                            : isHighestBidder
                            ? "You Lead This Bid"
                            : nextBid > maxSafe
                            ? `Over Safe Budget (${formatCr(maxSafe)} max)`
                            : `Place Bid · ${formatCr(nextBid)}`}
                        </button>

                        {lot.bidCount === 0 && (
                          <button onClick={voteSkip} className="btn-secondary">
                            <SkipForward className="h-4 w-4" />
                            Skip Vote ({snapshot.skipVote.yesCount}/{snapshot.skipVote.needed})
                          </button>
                        )}
                      </div>
                    )}

                    {/* My Budget Strip */}
                    {myMember && (
                      <div className="flex flex-wrap justify-between gap-2 text-xs font-mono text-text-muted pt-1 border-t border-outline-subtle">
                        <span>My Purse: <strong className="text-text-main">{formatCr(myMember.budgetRemaining)}</strong></span>
                        <span>Safe Max Bid: <strong className="text-secondary">{formatCr(maxSafe)}</strong></span>
                        <span>Squad: <strong className="text-text-main">{myMember.squadCount}/{snapshot.league.settings.maxSquad}</strong></span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="py-16 text-center text-text-muted">
                    Preparing next lot...
                  </div>
                )}

                {/* Admin Controls */}
                {isAdmin && (
                  <div className="flex flex-wrap gap-2 pt-3 border-t border-outline-subtle">
                    <button
                      onClick={() => adminAction(snapshot.league.paused ? "resume" : "pause", "Toggled pause")}
                      className="btn-secondary text-xs px-3.5 py-2 min-h-[38px]"
                    >
                      {snapshot.league.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      {snapshot.league.paused ? "Resume" : "Pause"}
                    </button>
                    <button
                      onClick={() => adminAction("extend", "Extended")}
                      className="btn-secondary text-xs px-3.5 py-2 min-h-[38px]"
                    >
                      <Clock className="h-3.5 w-3.5" /> +10s
                    </button>
                    <button
                      onClick={() => adminAction("undo", "Undone")}
                      className="btn-secondary text-xs px-3.5 py-2 min-h-[38px]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Undo Last Sale
                    </button>
                    <button
                      onClick={() => adminAction("end-round", "Round ended")}
                      className="btn-secondary text-xs px-3.5 py-2 min-h-[38px] text-primary"
                    >
                      <Square className="h-3.5 w-3.5" /> End Round
                    </button>
                  </div>
                )}
              </div>

              {/* Bid History */}
              <div className="card p-5 space-y-3">
                <h2 className="font-display text-2xl font-bold">Bid Feed</h2>
                <BidHistoryList bids={snapshot.recentBids} />
              </div>
            </div>

            {/* Right Sidebar: Teams, Upcoming, Activity */}
            <div className="lg:col-span-4 space-y-5">
              <div className="card p-5 space-y-3">
                <h2 className="font-display text-2xl font-bold">All Teams</h2>
                <MemberList members={snapshot.members} maxSquad={snapshot.league.settings.maxSquad} />
              </div>

              <div className="card p-5 space-y-3">
                <h2 className="font-display text-xl font-bold">Up Next</h2>
                <div className="space-y-1.5">
                  {snapshot.upcomingLots.map((u) => (
                    <div key={u._id} className="flex items-center justify-between text-sm text-text-muted">
                      <span className="truncate">{u.player?.name ?? "Player"}</span>
                      <span className="font-mono text-xs text-text-dim">{u.player?.franchise}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card p-5 space-y-3">
                <h2 className="font-display text-xl font-bold">Recent Activity</h2>
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {snapshot.recentActivity.map((a) => (
                    <div key={a._id} className="flex items-center justify-between text-xs py-1 border-b border-outline-subtle/50">
                      <span className="truncate max-w-[160px] font-medium">{a.playerName}</span>
                      <span
                        className={`font-mono font-semibold ${
                          a.status === "SOLD" ? "text-success" : "text-text-dim"
                        }`}
                      >
                        {a.status === "SOLD" ? `${a.winnerTeam} · ${formatCr(a.finalPrice)}` : a.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <DebugOverlay />

      {/* End Auction Confirmation Modal */}
      {confirmEndOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="card max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-3xl font-bold text-primary">End Auction Permanently?</h3>
            <p className="text-sm text-text-muted">
              This opens a vote requiring <strong>unanimous YES</strong> from every eligible manager. Once passed, the auction closes permanently and cannot be reopened.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmEndOpen(false)} className="btn-secondary">Cancel</button>
              <button onClick={openEndVote} className="btn-primary">Open Vote</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
