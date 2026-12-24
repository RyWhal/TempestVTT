/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        storm: {
          50: '#f0f7ff',
          100: '#e0efff',
          200: '#b9dfff',
          300: '#7cc5ff',
          400: '#36a8ff',
          500: '#0c8af0',
          600: '#006dcd',
          700: '#0057a6',
          800: '#004a89',
          900: '#003d71',
          950: '#00274a',
        },
        tempest: {
          50: '#eef3ff',
          100: '#dce7ff',
          200: '#bfd3ff',
          300: '#92b6ff',
          400: '#5c8cff',
          500: '#3a67f7',
          600: '#2c4ed1',
          700: '#243da6',
          800: '#213685',
          900: '#1f2f6a',
          950: '#0d1429',
        },
      },
      // Motion is kept to single elements (a card, a badge, a popover).
      // Nothing here moves the board or the whole screen.
      animation: {
        'roll-appear': 'roll-appear 0.3s ease-out',
        'pop-in': 'pop-in 0.16s ease-out',
        'drawer-in': 'drawer-in 0.2s ease-out',
        'rise-in': 'rise-in 0.22s ease-out',
        'fade-in': 'fade-in 0.18s ease-out',
        'badge-pop': 'badge-pop 0.28s ease-out',
        'dice-wobble': 'dice-wobble 0.5s ease-in-out infinite',
        'crit-glow': 'crit-glow 1.6s ease-out 1',
        'soft-pulse': 'soft-pulse 1.6s ease-in-out infinite',
      },
      keyframes: {
        'roll-appear': {
          '0%': {
            transform: 'scale(0.8)',
            opacity: '0',
            boxShadow: '0 0 20px rgba(92, 140, 255, 0.5)',
          },
          '50%': {
            transform: 'scale(1.05)',
          },
          '100%': {
            transform: 'scale(1)',
            opacity: '1',
            boxShadow: 'none',
          },
        },
        'pop-in': {
          '0%': { opacity: '0', transform: 'translateX(-6px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateX(0) scale(1)' },
        },
        'drawer-in': {
          '0%': { opacity: '0', transform: 'translateX(10px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'rise-in': {
          '0%': { opacity: '0', transform: 'translateY(8px) scale(0.97)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'badge-pop': {
          '0%': { transform: 'scale(0.4)' },
          '60%': { transform: 'scale(1.2)' },
          '100%': { transform: 'scale(1)' },
        },
        'dice-wobble': {
          '0%, 100%': { transform: 'rotate(-12deg)' },
          '50%': { transform: 'rotate(12deg)' },
        },
        'crit-glow': {
          '0%': { boxShadow: '0 0 0 0 rgba(251, 191, 36, 0.55)' },
          '100%': { boxShadow: '0 0 0 14px rgba(251, 191, 36, 0)' },
        },
        'soft-pulse': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.45' },
        },
      },
    },
  },
  plugins: [],
};
