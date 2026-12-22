import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

export default defineConfig({
  cacheDir: 'node_modules/.vite/studio',
  plugins: [
    react(),
    tailwind(),
    {
      name: 'lifebase-shell',
      apply: 'build',
      enforce: 'post',
      generateBundle(_, bundle) {
        const files = [
          '/',
          '/manifest.webmanifest',
          '/mark.svg',
          '/icon-192.png',
          '/icon-512.png',
          '/valley.webp',
          ...Object.keys(bundle)
            // The barcode decoder is large and only needed online, when someone scans.
            .filter((f) => f.startsWith('assets/') && !/\.(map|wasm)$/.test(f))
            .map((f) => '/' + f),
        ]
        const worker = readFileSync('apps/service-worker.js', 'utf8')
        const version = createHash('sha256')
          .update(worker + JSON.stringify(files))
          .digest('hex')
          .slice(0, 16)
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source:
            `const cacheName="lifebase-shell-${version}",shell=${JSON.stringify(files)};\n` + worker,
        })
      },
    },
  ],
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4310' } },
  build: {
    outDir: 'dist',
    license: { fileName: 'third-party.txt' },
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
