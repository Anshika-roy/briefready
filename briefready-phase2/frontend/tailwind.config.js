/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        navy: {
          50: '#eef1fa',
          100: '#dce2f5',
          700: '#1f2958',
          800: '#161e44',
          900: '#0f1636',
          950: '#0a0f26',
        },
        brand: {
          50: '#eff4ff',
          100: '#dbe6fe',
          500: '#3b63f6',
          600: '#274ee8',
          700: '#1f3ec2',
        },
        teal: {
          50: '#effcf9',
          500: '#0d9488',
          600: '#0f766e',
        },
        lavender: {
          50: '#f5f3ff',
          100: '#ece9fe',
          200: '#ddd6fe',
        },
      },
      boxShadow: {
        card: '0 1px 3px rgba(15, 22, 54, 0.05), 0 1px 2px rgba(15, 22, 54, 0.03)',
        soft: '0 8px 30px rgba(15, 22, 54, 0.06)',
      },
    },
  },
  plugins: [],
}
