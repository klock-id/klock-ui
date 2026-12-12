import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: '/console/',
  plugins: [react(), tailwindcss()],
  // One KLOCK_ namespace across klock-core and klock-ui; host secrets without
  // the prefix stay server-side.
  envPrefix: 'KLOCK_',
  server: { port: 5173, strictPort: true },
})
