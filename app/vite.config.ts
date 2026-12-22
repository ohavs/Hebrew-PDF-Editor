import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // The editor preview uses the engine's own font files
    fs: { allow: ['..'] },
  },
  build: { target: ['chrome111', 'safari16.4'] },
})
