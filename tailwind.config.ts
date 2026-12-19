import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: "#0B0F17",
        "surface-dim": "#070A10",
        "surface-lowest": "#131A26",
        "surface-low": "#182130",
        "surface-mid": "#1E293B",
        "surface-high": "#253247",
        "surface-highest": "#30405A",
        "surface-variant": "#2C1820",
        primary: "#FF4D4D",
        "primary-container": "#DC2626",
        "on-primary": "#1A0002",
        secondary: "#38BDF8",
        "secondary-container": "#0369A1",
        "on-secondary": "#082F49",
        tertiary: "#FBBF24",
        "tertiary-container": "#92400E",
        success: "#22C55E",
        "success-container": "#14532D",
        "outline-subtle": "#2D3B52",
        "outline-strong": "#64748B",
        "text-main": "#F1F5F9",
        "text-muted": "#CBD5E1",
        "text-dim": "#94A3B8",
      },
      fontFamily: {
        display: ["var(--font-barlow-condensed)", "Barlow Condensed", "sans-serif"],
        sans: ["var(--font-commissioner)", "Commissioner", "system-ui", "sans-serif"],
        mono: ["var(--font-source-code-pro)", "Source Code Pro", "monospace"],
      },
      borderRadius: {
        sm: "8px",
        md: "12px",
        lg: "16px",
        xl: "24px",
        pill: "9999px",
      },
    },
  },
  plugins: [],
};

export default config;
