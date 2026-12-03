import colors from 'tailwindcss/colors'

// 浅色主题：组件内沿用了「深色思维」的色阶写法（如 text-slate-100、bg-slate-800、text-indigo-300），
// 这里统一在色板层面做映射，避免逐个修改所有组件。
//  - slate 色阶整体反转（100 ↔ 900，800 ↔ 200 …），500 保持不变
//  - 强调色：300/400 文本加深，800/900/950 底色变为浅色淡底，500~700 不变（按钮保持醒目）
const s = colors.slate
const slate = {
  50: s[950],
  100: s[900],
  200: s[800],
  300: s[700],
  400: s[600],
  500: s[500],
  600: s[400],
  700: s[300],
  800: s[200],
  900: s[100],
  950: s[50],
}

const tone = (c) => ({
  ...c,
  200: c[800],
  300: c[700],
  400: c[600],
  800: c[200],
  900: c[100],
  950: c[50],
})

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        slate,
        indigo: tone(colors.indigo),
        emerald: tone(colors.emerald),
        amber: tone(colors.amber),
        red: tone(colors.red),
        purple: tone(colors.purple),
        blue: tone(colors.blue),
        surface: {
          50: '#ffffff',
          100: '#eef1f7',
          200: '#ffffff',
          300: '#f5f7fb',
        },
        accent: {
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
        },
      },
    },
  },
  plugins: [],
}
