"use client";

import { useEffect, useState } from "react";
import { Wifi } from "lucide-react";

interface LanQrCardProps {
  leagueCode?: string;
}

export function LanQrCard({ leagueCode }: LanQrCardProps) {
  const [data, setData] = useState<{
    enabled: boolean;
    joinUrl: string;
    qrDataUrl: string | null;
  } | null>(null);

  useEffect(() => {
    const q = leagueCode ? `?code=${encodeURIComponent(leagueCode)}` : "";
    fetch(`/api/lan/info${q}`)
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && json.enabled) setData(json);
      })
      .catch(() => {});
  }, [leagueCode]);

  if (!data?.enabled) return null;

  return (
    <div className="card p-4 flex flex-col sm:flex-row items-center gap-4 border-secondary/40">
      {data.qrDataUrl && (
        <img
          src={data.qrDataUrl}
          alt="Scan to join on Wi-Fi"
          width={112}
          height={112}
          className="h-28 w-28 rounded-md bg-white p-1"
        />
      )}
      <div className="space-y-1 text-center sm:text-left">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-secondary">
          <Wifi className="h-3.5 w-3.5" /> Local Network Mode Active
        </div>
        <div className="font-mono text-sm text-text-main break-all">{data.joinUrl}</div>
        <p className="text-xs text-text-dim">
          Friends on the same Wi-Fi can scan this QR code or open the URL above to join instantly.
        </p>
      </div>
    </div>
  );
}
