import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Commissioner, Source_Code_Pro } from "next/font/google";
import { WebVitalsReporter } from "@/components/WebVitalsReporter";
import "./globals.css";

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-barlow-condensed",
});

const commissioner = Commissioner({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-commissioner",
});

const sourceCodePro = Source_Code_Pro({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-source-code-pro",
});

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
    <html
      lang="en"
      className={`dark ${barlowCondensed.variable} ${commissioner.variable} ${sourceCodePro.variable}`}
    >
      <body className="min-h-screen bg-bg text-text-main antialiased">
        <WebVitalsReporter />
        {children}
      </body>
    </html>
  );
}
