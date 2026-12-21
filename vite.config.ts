import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  cacheDir: 'node_modules/.vite/studio',
  plugins: [react(), tailwind()],
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4310' } },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 850,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'math', test: /node_modules\/katex\// },
            { name: 'syntax', test: /node_modules\/(lowlight|highlight\.js)\// },
          ],
        },
      },
    },
  },
})
