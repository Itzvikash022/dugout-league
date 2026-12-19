"use client";

import { useEffect } from "react";

export function WebVitalsReporter() {
  useEffect(() => {
    // Gracefully register Service Worker only in secure contexts (HTTPS or localhost).
    // Plain HTTP LAN mode disables SW/PWA/Push automatically.
    if (typeof window !== "undefined" && "serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    // Collect Web Vitals (LCP, INP, CLS, TTFB) without blocking initial load
    import("web-vitals")
      .then(({ onCLS, onINP, onLCP, onTTFB }) => {
        const log = (metric: { name: string; value: number; rating: string }) => {
          const isDebug =
            typeof window !== "undefined" &&
            new URLSearchParams(window.location.search).get("debug") === "1";
          if (isDebug) {
            console.info(`[WebVital] ${metric.name}: ${metric.value.toFixed(1)} (${metric.rating})`);
          }
          if (typeof window !== "undefined") {
            const win = window as unknown as { __webVitals?: Record<string, number> };
            win.__webVitals = { ...(win.__webVitals ?? {}), [metric.name]: Math.round(metric.value * 10) / 10 };
          }
        };
        onCLS(log);
        onINP(log);
        onLCP(log);
        onTTFB(log);
      })
      .catch(() => {});
  }, []);

  return null;
}
