/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          50: '#f7f8fa',
          100: '#eceff3',
          200: '#dde3ea',
          300: '#bac5d3',
          400: '#7f8ba1',
          500: '#596379',
          600: '#3e4759',
          700: '#2b3342',
          800: '#1b2330',
        },
        sage: {
          50: '#f0fdf4',
          100: '#dcfce7',
          400: '#4ade80',
          600: '#16a34a',
          700: '#15803d',
        },
      },
      fontFamily: {
        display: ['Sora', 'DM Sans', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
