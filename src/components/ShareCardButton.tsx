"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";

interface ShareCardButtonProps {
  imageUrl: string;
  filename: string;
  title: string;
  label?: string;
}

export function ShareCardButton({ imageUrl, filename, title, label = "Share Card" }: ShareCardButtonProps) {
  const [busy, setBusy] = useState(false);

  async function handleShare() {
    setBusy(true);
    try {
      const resp = await fetch(imageUrl, { credentials: "include" });
      if (!resp.ok) throw new Error("Failed to generate share card");
      const blob = await resp.blob();
      const file = new File([blob], filename, { type: "image/png" });

      if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button onClick={handleShare} disabled={busy} className="btn-secondary text-sm px-4">
      <Share2 className="h-4 w-4" />
      {busy ? "Generating..." : label}
    </button>
  );
}
