/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        soc: {
          bg: '#06090F',
          sidebar: '#080C14',
          panel: '#0B121E',
          card: '#0F1726',
          elevated: '#141E30',
          border: '#1B283D',
          borderBright: '#263956',
          muted: '#7B8CA6',
          subtle: '#4D5E78',
        },
        state: {
          safe: '#10B981',
          warning: '#F59E0B',
          danger: '#EF4444',
          error: '#F97316',
          offline: '#64748B',
          cyan: '#06B6D4',
        },
      },
    },
  },
  plugins: [],
};
