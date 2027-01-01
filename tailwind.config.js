/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#14532D',
          light: '#166534',
          dark: '#0F3D21',
        },
        accent: {
          DEFAULT: '#C5A880',
          light: '#D4C0A0',
          dark: '#A88C66',
        },
        background: '#F8FAF9',
        card: '#FFFFFF',
        border: '#E5E7EB',
        text: {
          primary: '#111827',
          secondary: '#6B7280',
        },
        status: {
          not_submitted: { bg: '#FEF2F2', text: '#991B1B' },
          submitted: { bg: '#F0FDF4', text: '#166534' },
          verified: { bg: '#EFF6FF', text: '#1E40AF' },
          overdue: { bg: '#FFFBEB', text: '#92400E' },
          queried: { bg: '#FEF3C7', text: '#92400E' },
          cleared: { bg: '#F0FDF4', text: '#166534' },
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      spacing: {
        'sidebar': '260px',
      }
    },
  },
  plugins: [],
}