import type { Metadata, Viewport } from "next";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/commissioner/400.css";
import "@fontsource/commissioner/500.css";
import "@fontsource/commissioner/600.css";
import "@fontsource/commissioner/700.css";
import "@fontsource/source-code-pro/500.css";
import "@fontsource/source-code-pro/600.css";
import "@fontsource/source-code-pro/700.css";
import { WebVitalsReporter } from "@/components/WebVitalsReporter";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dugout League",
  description: "Private IPL-style fantasy auction room, locked Main 11, editable scoring engine, and live season leaderboard.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#0B0F17",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-bg text-text-main antialiased">
        <WebVitalsReporter />
        {children}
      </body>
    </html>
  );
}
