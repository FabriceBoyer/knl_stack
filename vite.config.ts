import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative URLs: the same build works at "/" (Docker) and "/knl_stack/" (GitHub Pages).
  base: './',
  define: { __BUILD_DATE__: JSON.stringify(new Date().toISOString()) },
  plugins: [react()],
  test: { include: ['tests/**/*.test.ts'] },
})
