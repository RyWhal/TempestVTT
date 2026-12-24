import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Test configuration lives in vitest.config.ts.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
