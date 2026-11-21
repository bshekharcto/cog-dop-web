/** @type {import("tailwindcss").Config} */
module.exports = {
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        red: { DEFAULT: 'rgb(var(--ip-red-rgb) / <alpha-value>)', deep: 'rgb(var(--ip-red-deep-rgb) / <alpha-value>)', wash: 'rgb(var(--ip-red-wash-rgb) / <alpha-value>)' },
        gold: { DEFAULT: 'rgb(var(--ip-gold-rgb) / <alpha-value>)', wash: 'rgb(var(--ip-gold-wash-rgb) / <alpha-value>)', ink: 'rgb(var(--ip-gold-ink-rgb) / <alpha-value>)' },
        ink: { DEFAULT: 'rgb(var(--ink-rgb) / <alpha-value>)', 2: 'rgb(var(--ink-2-rgb) / <alpha-value>)', muted: 'rgb(var(--ink-muted-rgb) / <alpha-value>)' },
        line: { DEFAULT: 'rgb(var(--line-rgb) / <alpha-value>)', strong: 'rgb(var(--line-strong-rgb) / <alpha-value>)', soft: 'rgb(var(--line-soft-rgb) / <alpha-value>)' },
        canvas: 'rgb(var(--canvas-rgb) / <alpha-value>)',
        surface: 'rgb(var(--surface-rgb) / <alpha-value>)',
        good: { DEFAULT: 'rgb(var(--good-rgb) / <alpha-value>)', wash: 'rgb(var(--good-wash-rgb) / <alpha-value>)' },
        warn: { DEFAULT: 'rgb(var(--warn-rgb) / <alpha-value>)', wash: 'rgb(var(--warn-wash-rgb) / <alpha-value>)' },
        bad: { DEFAULT: 'rgb(var(--bad-rgb) / <alpha-value>)', wash: 'rgb(var(--bad-wash-rgb) / <alpha-value>)' },
        info: { DEFAULT: 'rgb(var(--info-rgb) / <alpha-value>)', wash: 'rgb(var(--info-wash-rgb) / <alpha-value>)' },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', '"IBM Plex Sans Devanagari"', 'system-ui', 'Segoe UI', 'sans-serif'],
        deva: ['"IBM Plex Sans Devanagari"', '"IBM Plex Sans"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(28,31,38,.05), 0 1px 3px rgba(28,31,38,.04)',
        pop: '0 12px 32px rgba(28,31,38,.16)',
      },
    },
  },
  plugins: [],
};
