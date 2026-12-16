/** @type {import('tailwindcss').Config} */
const defaultTheme = require("tailwindcss/defaultTheme");

module.exports = {
  content: ["./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Creato Display"', ...defaultTheme.fontFamily.sans],
        jura: ['"Jura"', ...defaultTheme.fontFamily.sans],
        creato: ['"Creato Display"', ...defaultTheme.fontFamily.sans],
      },
      colors: {
        primary: {
          DEFAULT: "#24a1dd",
          bold: "#1a729d",
          subtle: "#e9f6fc",
        },
        ld: {
          primary: "#24a1dd",
          "primary-bold": "#1a729d",
          "primary-subtle": "#e9f6fc",
          "gray-bg": "#f3f4f6",
          "gray-border": "#e0e0e0",
          "gray-dark": "#141414",
          "gray-muted": "rgba(48, 48, 48, 0.85)",
        },
      },
    },
  },
  plugins: [],
  corePlugins: {
    preflight: false,
  },
};
