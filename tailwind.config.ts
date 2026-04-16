import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "media",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ["var(--font-display)", "Baloo 2", "sans-serif"],
        body: ["var(--font-body)", "Nunito", "sans-serif"],
      },
      colors: {
        ink: "var(--ink)",
        "ink-secondary": "var(--ink-secondary)",
        paper: "var(--paper)",
        surface: "var(--surface)",
        "surface-raised": "var(--surface-raised)",
        accent: "var(--accent)",
        "accent-hover": "var(--accent-hover)",
        "accent-subtle": "var(--accent-subtle)",
        secondary: "var(--secondary)",
        "secondary-subtle": "var(--secondary-subtle)",
        mute: "var(--mute)",
        border: "var(--border)",
        "border-hover": "var(--border-hover)",
        danger: "var(--danger)",
        "danger-subtle": "var(--danger-subtle)",
        success: "var(--success)",
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        full: "var(--radius-full)",
      },
      boxShadow: {
        toy: "0 2px 8px -2px hsl(var(--shadow-color) / 0.08), 0 1px 2px -1px hsl(var(--shadow-color) / 0.06)",
        "toy-md": "0 4px 16px -4px hsl(var(--shadow-color) / 0.1), 0 2px 4px -2px hsl(var(--shadow-color) / 0.06)",
        "toy-lg": "0 8px 28px -6px hsl(var(--shadow-color) / 0.12), 0 4px 8px -4px hsl(var(--shadow-color) / 0.06)",
        lift: "0 6px 20px -4px hsl(var(--shadow-color) / 0.14), 0 2px 6px -2px hsl(var(--shadow-color) / 0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
