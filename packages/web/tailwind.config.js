/** @type {import('tailwindcss').Config} */
import tailwindcssAnimate from 'tailwindcss-animate'

export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    // xl 与 lib/viewport.ts 的 SCALE_BREAKPOINT 保持一致（1100）。
    // 缩放区间内所有断点都为真，布局因此与 1440 设计稿一致。
    screens: {
      sm: '640px',
      md: '768px',
      lg: '1024px',
      xl: '1100px',
      '2xl': '1536px',
    },
    extend: {
      colors: {
        surface: 'var(--surface)',
        'surface-muted': 'var(--surface-muted)',
        'surface-subtle': 'var(--surface-subtle)',
        'surface-hover': 'var(--surface-hover)',
        'surface-tint': 'var(--surface-tint)',
        'surface-badge': 'var(--surface-badge)',
        line: 'var(--border)',
        'line-strong': 'var(--border-strong)',
        ink: 'var(--text-primary)',
        'ink-2': 'var(--text-secondary)',
        'ink-3': 'var(--text-tertiary)',
        brand: '#635BFF',
        'brand-2': '#8B7BFF',
        clean: '#12B76A',
        warning: '#F79009',
        broken: '#E65A7E',
      },
      fontFamily: {
        sans: [
          'Inter',
          'Segoe UI',
          'system-ui',
          '-apple-system',
          'PingFang SC',
          'Microsoft YaHei',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        xl: '12px',
        '2xl': '16px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,0.04)',
        lift: '0 18px 40px -18px rgba(16,24,40,0.28)',
        brand: '0 10px 30px -10px rgba(99,91,255,0.55)',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        float: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-4px)' },
        },
        pulseSoft: {
          '0%,100%': { opacity: '0.55' },
          '50%': { opacity: '1' },
        },
        dash: {
          to: { strokeDashoffset: '0' },
        },
      },
      animation: {
        shimmer: 'shimmer 2.4s linear infinite',
        float: 'float 5s ease-in-out infinite',
        pulseSoft: 'pulseSoft 2.6s ease-in-out infinite',
        dash: 'dash 1.1s ease-out forwards',
      },
    },
  },
  plugins: [tailwindcssAnimate],
}
