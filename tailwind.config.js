/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        paper: '#F3F1EA',
        ink: '#141613',
        signal: '#D6F25C',
        pine: '#1C4A34',
        win: '#1B7F4E',
        loss: '#A33B32'
      },
      fontFamily: {
        display: ['var(--font-display)', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace']
      },
      boxShadow: {
        phone: '0 30px 70px rgba(0, 0, 0, 0.45)'
      }
    },
  },
  plugins: [],
}
