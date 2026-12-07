import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ['"Instrument Sans"', 'system-ui', 'sans-serif'],
        display: ['"Instrument Serif"', 'Georgia', 'serif'],
        editorial: ['"Instrument Serif"', 'Georgia', '"Times New Roman"', 'serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
          inset: "hsl(var(--card-inset))",
        },
        // Editorial palette, matched to Diamondz Tokenize (owner, 2026-12-03)
        ed: {
          bg: "#F2EEE7",
          surface: "#F2EEE7",
          surface2: "#E9E3D8",
          line: "#D3CABD",
          ink: "#1D1B18",
          muted: "#7A7166",
          brand: "#2E4F3F",
          accent: "#2E4F3F",
          soft: "#E9E3D8",
          softline: "#D3CABD",
          warnbg: "#FAF0DA",
          warn: "#7A5300",
        },
        // 2026-12 redesign palette (approved mockups)
        c4c: {
          deep: "#0B3B2E",
          deeper: "#072820",
          panel: "#11493A",
          line: "#1E6150",
          mint: "#2DF4A1",
          ink: "#0B2A21",
          sub: "#3E5A50",
          ground: "#F4F7F2",
          link: "#0E6B48",
          border: "#D5E2DA",
          soft: "#EEF5F0",
          pale: "#CFE6DA",
          muted: "#9FD2BC",
          amber: "#F2B544",
          bar: "#2DB57E",
        },
        // Brand tokens (Figma design system)
        surface: {
          hero: "hsl(var(--surface-hero))",
          deep: "hsl(var(--surface-deep))",
        },
        track: "hsl(var(--track))",
        "on-dark": "hsl(var(--text-on-dark))",
        inverse: "hsl(var(--text-inverse))",
        badge: {
          bg: "hsl(var(--badge-bg))",
          fg: "hsl(var(--badge-fg))",
        },
        mint: {
          DEFAULT: "hsl(var(--mint))",
          300: "hsl(155 90% 70%)",
          400: "hsl(155 90% 57%)",
          500: "hsl(158 82% 45%)",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        emerald: {
          50: "hsl(160 60% 95%)",
          100: "hsl(160 55% 90%)",
          200: "hsl(160 55% 80%)",
          300: "hsl(160 55% 65%)",
          400: "hsl(160 60% 50%)",
          500: "hsl(160 84% 39%)",
          600: "hsl(160 84% 30%)",
          700: "hsl(160 84% 25%)",
          800: "hsl(160 84% 20%)",
          900: "hsl(160 84% 15%)",
        },
        gold: {
          50: "hsl(45 95% 95%)",
          100: "hsl(45 95% 88%)",
          200: "hsl(45 95% 75%)",
          300: "hsl(45 93% 65%)",
          400: "hsl(45 93% 58%)",
          500: "hsl(42 93% 52%)",
          600: "hsl(38 95% 45%)",
          700: "hsl(35 95% 38%)",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xl: "calc(var(--radius) + 4px)",
        "2xl": "calc(var(--radius) + 8px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "float": {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
        "pulse-glow": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.6" },
        },
        "shimmer": {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "float": "float 6s ease-in-out infinite",
        "pulse-glow": "pulse-glow 2s ease-in-out infinite",
        "shimmer": "shimmer 2s linear infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
