"use client";

import { useEffect, useState, use } from "react";
import { RefreshCw, Download, Eye, Save, Shield, Vote, ThumbsUp, ThumbsDown, X } from "lucide-react";
import { LeagueNav } from "@/components/LeagueNav";
import { apiFetch } from "@/lib/api";
import type { ScoringRulesMap } from "@/lib/types";

interface ProposalItem {
  _id: string;
  proposedBy: string;
  proposedByName: string;
  note?: string;
  status: string;
  yesCount: number;
  noCount: number;
  needed: number;
  managerCount: number;
  myVote: "yes" | "no" | null;
  expiresAt: string;
  preview?: {
    before: Array<{ teamName: string; rank: number; totalPoints: number }>;
    after: Array<{ teamName: string; rank: number; totalPoints: number }>;
  } | null;
}

export default function AdminPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [rules, setRules] = useState<ScoringRulesMap | null>(null);
  const [presets, setPresets] = useState<Record<string, ScoringRulesMap>>({});
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [permissionMode, setPermissionMode] = useState<"admin" | "majority">("admin");
  const [note, setNote] = useState("");
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [preview, setPreview] = useState<{
    before: Array<{ teamName: string; rank: number; totalPoints: number }>;
    after: Array<{ teamName: string; rank: number; totalPoints: number }>;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<{ _id: string; action: string; actorId: string; at: string }>>([]);
  const [runs, setRuns] = useState<Array<{ _id: string; trigger: string; status: string; added: number; updated: number; startedAt: string }>>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  async function load() {
    const [me, lg, r, propRes, a, ir] = await Promise.all([
      apiFetch<{ ok: boolean; user: { _id: string } | null }>(`/api/auth/me`),
      apiFetch<{ ok: boolean; league: { settings: { rulePermissionMode: "admin" | "majority" } }; myMembership: { role: string } }>(`/api/leagues/${id}`),
      apiFetch<{ ok: boolean; current: { rules: ScoringRulesMap }; presets: Record<string, ScoringRulesMap> }>(`/api/leagues/${id}/rules`),
      apiFetch<{ ok: boolean; proposals: ProposalItem[] }>(`/api/leagues/${id}/rules/proposals`),
      apiFetch<{ ok: boolean; logs: typeof auditLogs }>(`/api/leagues/${id}/audit`),
      apiFetch<{ ok: boolean; runs: typeof runs }>(`/api/admin/ingest/runs`),
    ]);
    setMyUserId(me.user?._id ?? null);
    if (lg.ok) {
      setPermissionMode(lg.league.settings.rulePermissionMode ?? "admin");
      setIsAdmin(lg.myMembership?.role === "admin");
    }
    if (r.ok) {
      setRules(r.current.rules);
      setPresets(r.presets ?? {});
    }
    if (propRes.ok) setProposals(propRes.proposals ?? []);
    if (a.ok) setAuditLogs(a.logs);
    if (ir.ok) setRuns(ir.runs);
  }

  useEffect(() => {
    load();
  }, [id]);

  async function handlePreview() {
    if (!rules) return;
    const res = await apiFetch<{ ok: boolean; before: NonNullable<typeof preview>["before"]; after: NonNullable<typeof preview>["after"] }>(
      `/api/leagues/${id}/rules/preview`,
      { method: "POST", body: JSON.stringify({ rules }) }
    );
    if (res.ok) setPreview({ before: res.before, after: res.after });
  }

  async function handleSaveRules() {
    if (!rules) return;
    const res = await apiFetch<{ ok: boolean; mode?: string; rulesVersion?: number; message?: string }>(`/api/leagues/${id}/rules`, {
      method: "PUT",
      body: JSON.stringify({ rules, note: note || (permissionMode === "majority" ? "Proposed rule update" : "Updated via Rule Editor") }),
    });
    if (res.ok) {
      setMsg(
        res.mode === "majority"
          ? res.message ?? "Rule proposal opened for majority vote!"
          : `Saved rules v${res.rulesVersion}! Leaderboard updated.`
      );
      setPreview(null);
      setNote("");
      load();
    } else {
      setMsg(res.message ?? "Save failed.");
    }
  }

  async function castVote(proposalId: string, choice: "yes" | "no") {
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/leagues/${id}/rules/proposals/${proposalId}/vote`, {
      method: "POST",
      body: JSON.stringify({ choice }),
    });
    setMsg(res.message);
    load();
  }

  async function withdraw(proposalId: string) {
    const res = await apiFetch<{ ok: boolean; message: string }>(`/api/leagues/${id}/rules/proposals/${proposalId}/withdraw`, {
      method: "POST",
    });
    setMsg(res.message);
    load();
  }

  async function triggerSync() {
    setSyncing(true);
    setMsg(null);
    const res = await apiFetch<{ ok: boolean; run?: { status: string; added: number; updated: number }; message?: string }>(
      `/api/admin/ingest`,
      { method: "POST", body: JSON.stringify({}) }
    );
    setMsg(
      res.ok && res.run
        ? `Sync ${res.run.status}: +${res.run.added} added, ${res.run.updated} updated.`
        : res.message ?? "Sync failed."
    );
    setSyncing(false);
    load();
  }

  function formatCountdown(expiresAt: string) {
    const diff = Math.max(0, new Date(expiresAt).getTime() - Date.now());
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    return diff === 0 ? "Expired" : `${h}h ${m}m left`;
  }

  return (
    <div className="min-h-screen bg-bg pb-20 md:pb-10">
      <LeagueNav leagueId={id} />
      <main className="mx-auto max-w-[1280px] px-4 py-6 md:px-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-4xl font-bold flex items-center gap-2">
              <Shield className="h-7 w-7 text-secondary" /> Rules & Admin Panel
            </h1>
            <p className="text-xs text-text-dim uppercase tracking-wider mt-0.5">
              Rule edit mode: <strong className="text-secondary">{permissionMode}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`/api/leagues/${id}/export?format=csv`} className="btn-secondary text-xs px-4 py-2 min-h-[38px]">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
            {isAdmin && (
              <button onClick={triggerSync} disabled={syncing} className="btn-sky text-xs px-4 py-2 min-h-[38px]">
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} /> Sync Cricsheet Now
              </button>
            )}
          </div>
        </div>

        {msg && <div className="rounded-md border border-secondary/40 bg-secondary/10 px-4 py-2.5 text-sm text-sky-200">{msg}</div>}

        {/* Rule Proposals Panel */}
        {proposals.length > 0 && (
          <div className="card p-5 space-y-4">
            <h2 className="font-display text-2xl font-bold flex items-center gap-2">
              <Vote className="h-5 w-5 text-tertiary" /> Scoring Rule Proposals
            </h2>
            <div className="space-y-3">
              {proposals.map((p) => (
                <div key={p._id} className="rounded-md bg-surface-low border border-outline-subtle p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className={`badge mr-2 ${p.status === "OPEN" ? "bg-secondary/20 text-secondary" : p.status === "PASSED" ? "bg-success-container text-green-300" : "bg-surface-mid text-text-dim"}`}>
                        {p.status}
                      </span>
                      <span className="font-semibold text-sm">Proposed by {p.proposedByName}</span>
                      {p.note && <span className="text-xs text-text-muted ml-2">— {p.note}</span>}
                    </div>
                    <div className="font-mono text-xs text-text-dim">
                      YES {p.yesCount}/{p.needed} · NO {p.noCount}
                      {p.status === "OPEN" && ` · ${formatCountdown(p.expiresAt)}`}
                    </div>
                  </div>

                  {p.preview && (
                    <div className="grid gap-3 sm:grid-cols-2 rounded bg-bg/60 p-3 border border-outline-subtle/60 text-xs">
                      <div>
                        <div className="uppercase text-text-dim font-semibold mb-1">Current</div>
                        {p.preview.before.map((r) => (
                          <div key={r.teamName} className="flex justify-between py-0.5">
                            <span>#{r.rank} {r.teamName}</span>
                            <span className="font-mono">{r.totalPoints.toFixed(1)}</span>
                          </div>
                        ))}
                      </div>
                      <div>
                        <div className="uppercase text-secondary font-semibold mb-1">If Passed</div>
                        {p.preview.after.map((r) => (
                          <div key={r.teamName} className="flex justify-between py-0.5">
                            <span>#{r.rank} {r.teamName}</span>
                            <span className="font-mono font-bold text-secondary">{r.totalPoints.toFixed(1)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {p.status === "OPEN" && (
                    <div className="flex flex-wrap items-center gap-2">
                      {p.myVote ? (
                        <span className="badge bg-surface-mid text-text-muted uppercase">You voted {p.myVote}</span>
                      ) : (
                        <>
                          <button onClick={() => castVote(p._id, "yes")} className="btn-sky text-xs px-3.5 py-1.5 min-h-[34px]">
                            <ThumbsUp className="h-3.5 w-3.5" /> Vote Yes
                          </button>
                          <button onClick={() => castVote(p._id, "no")} className="btn-secondary text-xs px-3.5 py-1.5 min-h-[34px]">
                            <ThumbsDown className="h-3.5 w-3.5" /> Vote No
                          </button>
                        </>
                      )}
                      {(p.proposedBy === myUserId || isAdmin) && (
                        <button onClick={() => withdraw(p._id)} className="btn-secondary text-xs px-3.5 py-1.5 min-h-[34px] text-primary">
                          <X className="h-3.5 w-3.5" /> Withdraw
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rule Editor */}
        {rules && (
          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-bold">Scoring Rules Editor</h2>
              <div className="flex flex-wrap gap-2">
                {Object.keys(presets).map((name) => (
                  <button
                    key={name}
                    onClick={() => setRules(presets[name])}
                    className="badge bg-surface-low border border-outline-subtle hover:border-secondary px-3 py-1.5 capitalize"
                  >
                    Preset: {name}
                  </button>
                ))}
              </div>
            </div>

            {permissionMode === "admin" && !isAdmin && (
              <div className="rounded-md border border-tertiary/40 bg-tertiary-container/30 px-4 py-2.5 text-sm text-yellow-200">
                Read-only view. Only the group admin can save rule changes.
              </div>
            )}

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(rules).map(([key, entry]) => (
                <div key={key} className="flex items-center justify-between gap-2 rounded-md bg-surface-low px-3 py-2 border border-outline-subtle">
                  <label className="flex items-center gap-2 text-xs font-medium flex-1">
                    <input
                      type="checkbox"
                      disabled={permissionMode === "admin" && !isAdmin}
                      checked={entry.enabled}
                      onChange={(e) =>
                        setRules({ ...rules, [key]: { ...entry, enabled: e.target.checked } })
                      }
                    />
                    <span>{entry.label}</span>
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={permissionMode === "admin" && !isAdmin}
                    className="input-field w-20 py-1 px-2 min-h-[32px] font-mono text-right text-xs disabled:opacity-60"
                    value={entry.value}
                    onChange={(e) =>
                      setRules({ ...rules, [key]: { ...entry, value: Number(e.target.value) } })
                    }
                  />
                </div>
              ))}
            </div>

            {(permissionMode === "majority" || isAdmin) && (
              <>
                <input
                  className="input-field max-w-md text-sm"
                  placeholder="Optional note for this rule change..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />

                <div className="flex flex-wrap gap-2 pt-1">
                  <button onClick={handlePreview} className="btn-secondary text-sm">
                    <Eye className="h-4 w-4" /> Preview Leaderboard Impact
                  </button>
                  <button onClick={handleSaveRules} className="btn-primary text-sm">
                    <Save className="h-4 w-4" />
                    {permissionMode === "majority" ? "Propose Rule Change" : "Save New Rule Version"}
                  </button>
                </div>
              </>
            )}

            {preview && (
              <div className="grid gap-4 sm:grid-cols-2 rounded-md bg-surface-low p-4 border border-outline-subtle">
                <div>
                  <h4 className="text-xs font-semibold uppercase text-text-dim mb-2">Before</h4>
                  {preview.before.map((r) => (
                    <div key={r.teamName} className="flex justify-between text-sm py-0.5">
                      <span>#{r.rank} {r.teamName}</span>
                      <span className="font-mono">{r.totalPoints.toFixed(1)}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <h4 className="text-xs font-semibold uppercase text-secondary mb-2">After (Preview)</h4>
                  {preview.after.map((r) => (
                    <div key={r.teamName} className="flex justify-between text-sm py-0.5">
                      <span>#{r.rank} {r.teamName}</span>
                      <span className="font-mono font-bold text-secondary">{r.totalPoints.toFixed(1)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Ingestion & Audit Logs */}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold">Ingestion Runs</h2>
            <div className="divide-y divide-outline-subtle text-xs font-mono">
              {runs.map((run) => (
                <div key={run._id} className="flex items-center justify-between py-2">
                  <span>{run.trigger.toUpperCase()} · {new Date(run.startedAt).toLocaleString()}</span>
                  <span className={run.status === "success" ? "text-success" : "text-tertiary"}>
                    {run.status} (+{run.added}/~{run.updated})
                  </span>
                </div>
              ))}
              {runs.length === 0 && <p className="py-4 text-text-dim font-sans">No ingestion runs yet.</p>}
            </div>
          </div>

          <div className="card p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold">Audit Log</h2>
            <div className="divide-y divide-outline-subtle text-xs max-h-64 overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log._id} className="flex items-center justify-between py-2">
                  <span className="font-mono text-secondary">{log.action}</span>
                  <span className="text-text-dim">{new Date(log.at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
