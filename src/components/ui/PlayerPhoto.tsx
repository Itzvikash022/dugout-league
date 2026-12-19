"use client";

import { useState } from "react";
import { roleImage } from "@/lib/api";

interface PlayerPhotoProps {
  name: string;
  role?: string;
  className?: string;
}

export function playerPhotoSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Automatically loads a local player photo from /players/<slug>.webp when present,
 * falling back cleanly to the bundled role illustration.
 */
export function PlayerPhoto({ name, role, className = "" }: PlayerPhotoProps) {
  const [fallback, setFallback] = useState(false);
  const src = fallback ? roleImage(role) : `/players/${playerPhotoSlug(name)}.webp`;

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      onError={() => {
        if (!fallback) setFallback(true);
      }}
      className={className}
    />
  );
}
