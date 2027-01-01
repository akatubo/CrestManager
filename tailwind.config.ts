import type { Config } from "tailwindcss";

/**
 * The design colours. Tailwind's own names point at them too, so every screen
 * uses one set: blue and violet are the brand teal, and green, amber and red
 * only ever mean paid, due soon and overdue.
 */
const teal = { 50: "#F1F7F9", 100: "#DCEBF0", 200: "#BBD7E0", 300: "#8FBBC9", 400: "#5A96AA", 500: "#36768D", 600: "#215D73", 700: "#1B4D60", 800: "#173F4F", 900: "#12323F", 950: "#0B212A" };
const neutral = { 50: "#F5F8F9", 100: "#EDF2F4", 200: "#DAE2E6", 300: "#BCC8CF", 400: "#768A95", 500: "#586973", 600: "#50616C", 700: "#3A4A54", 800: "#283842", 900: "#1B2A33", 950: "#111C23" };
const green = { 50: "#F1F9F4", 100: "#E4F3EA", 200: "#BFE2CD", 300: "#8ECBA6", 400: "#55A87B", 500: "#2E8F60", 600: "#1F7A50", 700: "#1A6B45", 800: "#165A3A", 900: "#124A30", 950: "#0A2E1D" };
const amber = { 50: "#FEF8EA", 100: "#FDF0D5", 200: "#F8DDA6", 300: "#EFC46F", 400: "#D99A2B", 500: "#B87410", 600: "#9C5F05", 700: "#8A5200", 800: "#744500", 900: "#5F3900", 950: "#452A00" };
const red = { 50: "#FEF4F3", 100: "#FCE9E7", 200: "#F6C8C4", 300: "#EC9C96", 400: "#DD655C", 500: "#CF3B32", 600: "#BE2D24", 700: "#B3261E", 800: "#961F18", 900: "#7A1913", 950: "#4A0E0A" };

export default {
  content: ["./client/index.html", "./client/src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ['"Public Sans"', "system-ui", "sans-serif"],
        display: ['"Bricolage Grotesque"', '"Public Sans"', "system-ui", "sans-serif"],
      },
      colors: {
        brand: teal, teal, blue: teal, indigo: teal, violet: teal, purple: teal,
        slate: neutral, gray: neutral,
        green, emerald: green,
        amber, yellow: amber, orange: amber,
        red, rose: red,
        clay: "var(--clay)",
        background: "var(--background)",
        foreground: "var(--foreground)",
        card: {
          DEFAULT: "var(--card)",
          foreground: "var(--card-foreground)",
        },
        popover: {
          DEFAULT: "var(--popover)",
          foreground: "var(--popover-foreground)",
        },
        primary: {
          DEFAULT: "var(--primary)",
          foreground: "var(--primary-foreground)",
        },
        secondary: {
          DEFAULT: "var(--secondary)",
          foreground: "var(--secondary-foreground)",
        },
        muted: {
          DEFAULT: "var(--muted)",
          foreground: "var(--muted-foreground)",
        },
        accent: {
          DEFAULT: "var(--accent)",
          foreground: "var(--accent-foreground)",
        },
        destructive: {
          DEFAULT: "var(--destructive)",
          foreground: "var(--destructive-foreground)",
        },
        border: "var(--border)",
        input: "var(--input)",
        ring: "var(--ring)",
        chart: {
          "1": "var(--chart-1)",
          "2": "var(--chart-2)",
          "3": "var(--chart-3)",
          "4": "var(--chart-4)",
          "5": "var(--chart-5)",
        },
        sidebar: {
          DEFAULT: "var(--sidebar-background)",
          foreground: "var(--sidebar-foreground)",
          primary: "var(--sidebar-primary)",
          "primary-foreground": "var(--sidebar-primary-foreground)",
          accent: "var(--sidebar-accent)",
          "accent-foreground": "var(--sidebar-accent-foreground)",
          border: "var(--sidebar-border)",
          ring: "var(--sidebar-ring)",
        },
      },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
