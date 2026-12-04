import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { localFiles } from './scripts/local-files-vite.mjs'

export default defineConfig({
  base: './',
  plugins: [react(), localFiles()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 1024 * 1024,
    outDir: '.tmp/dist-build',
    emptyOutDir: true,
  },
})
