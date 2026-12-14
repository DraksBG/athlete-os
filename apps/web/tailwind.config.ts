import type { Config } from "tailwindcss";

/**
 * AthleteOS Tailwind config — see docs/DESIGN.md §3 for token semantics.
 * Colors map to CSS custom properties so the design system is the single
 * source of truth.
 */
const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: {
          DEFAULT: "hsl(var(--background-base) / <alpha-value>)",
          surface: "hsl(var(--background-surface) / <alpha-value>)",
          elevated: "hsl(var(--background-elevated) / <alpha-value>)",
        },
        foreground: {
          DEFAULT: "hsl(var(--text-primary) / <alpha-value>)",
          muted: "hsl(var(--text-muted) / <alpha-value>)",
          secondary: "hsl(var(--text-secondary) / <alpha-value>)",
        },
        border: {
          DEFAULT: "hsl(var(--border-subtle) / <alpha-value>)",
          strong: "hsl(var(--border-strong) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent-primary) / <alpha-value>)",
          secondary: "hsl(var(--accent-secondary) / <alpha-value>)",
          tertiary: "hsl(var(--accent-tertiary) / <alpha-value>)",
        },
        status: {
          prime: "hsl(var(--status-prime) / <alpha-value>)",
          good: "hsl(var(--status-good) / <alpha-value>)",
          caution: "hsl(var(--status-caution) / <alpha-value>)",
          recovery: "hsl(var(--status-recovery) / <alpha-value>)",
          risk: "hsl(var(--status-risk) / <alpha-value>)",
        },
      },
      borderRadius: {
        card: "var(--radius-card)",
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
