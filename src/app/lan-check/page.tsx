"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Wifi, CheckCircle2, AlertTriangle, ArrowLeft } from "lucide-react";

interface LanInfoResp {
  ok: boolean;
  enabled: boolean;
  host: string;
  port: number;
  protocol: string;
  url: string;
  httpsConfigured: boolean;
}

export default function LanCheckPage() {
  const [info, setInfo] = useState<LanInfoResp | null>(null);
  const [httpRttMs, setHttpRttMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSecure, setIsSecure] = useState<boolean>(false);

  async function runCheck() {
    setError(null);
    setIsSecure(window.isSecureContext);
    try {
      const t0 = performance.now();
      const ping = await fetch("/api/lan/ping", { cache: "no-store" });
      if (!ping.ok) throw new Error(`HTTP ${ping.status}`);
      await ping.json();
      setHttpRttMs(Math.round((performance.now() - t0) * 10) / 10);

      const infoResp = await fetch("/api/lan/info", { cache: "no-store" });
      const infoJson = (await infoResp.json()) as LanInfoResp;
      setInfo(infoJson);
    } catch (err) {
      setError((err as Error).message || "Could not reach server.");
    }
  }

  useEffect(() => {
    runCheck();
  }, []);

  return (
    <div className="min-h-screen bg-bg px-4 py-10">
      <div className="mx-auto max-w-lg space-y-5">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-main">
          <ArrowLeft className="h-4 w-4" /> Back to Home
        </Link>

        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Wifi className="h-6 w-6 text-secondary" />
            <h1 className="font-display text-3xl font-bold">LAN Connectivity Check</h1>
          </div>

          {error ? (
            <div className="rounded-md border border-primary/40 bg-primary/15 p-3 text-sm text-red-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Unreachable: {error}</span>
            </div>
          ) : (
            <div className="rounded-md border border-success/40 bg-success-container/40 p-3 text-sm text-green-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Server reachable on this network!</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-low p-4 font-mono text-sm border border-outline-subtle">
            <span className="text-text-muted">HTTP RTT:</span>
            <span className="text-right font-bold text-tertiary">{httpRttMs !== null ? `${httpRttMs} ms` : "…"}</span>
            <span className="text-text-muted">LAN Mode:</span>
            <span className="text-right text-text-main">{info?.enabled ? "ENABLED" : "OFF (Cloud)"}</span>
            <span className="text-text-muted">Join URL:</span>
            <span className="text-right text-secondary truncate">{info?.url ?? "…"}</span>
            <span className="text-text-muted">Secure Context:</span>
            <span className="text-right text-text-main">{isSecure ? "YES (HTTPS/localhost)" : "NO (Plain HTTP)"}</span>
          </div>

          {!isSecure && (
            <p className="text-xs text-text-dim">
              Plain HTTP over Wi-Fi works normally for live bidding. Service worker caching, PWA install, and Web Push are automatically disabled until HTTPS is enabled (<code>npm run lan:https</code>).
            </p>
          )}

          <p className="text-xs text-text-dim">
            If friends cannot open this page on the same Wi-Fi, check Windows Firewall rules for port{" "}
            <code>{info?.port ?? 3000}</code> and disable AP/client isolation on the router (use a phone hotspot if needed).
          </p>

          <button onClick={runCheck} className="btn-secondary w-full">
            Re-test Connection
          </button>
        </div>
      </div>
    </div>
  );
}
