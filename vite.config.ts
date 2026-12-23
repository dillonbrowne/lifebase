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
        // Large extras most people never open. They are kept after the first use instead.
        const extra = /\.(ttf|woff|wasm)$|-(cyrillic|greek|vietnamese)-/
        const first = new Set<string>()
        const add = (file: string) => {
          const chunk = bundle[file]
          if (first.has(file) || chunk?.type !== 'chunk') return
          if (chunk.facadeModuleId?.includes('/node_modules/mermaid/')) return
          first.add(file)
          for (const next of [...chunk.imports, ...chunk.dynamicImports]) add(next)
        }
        for (const item of Object.values(bundle))
          if (item.type === 'chunk' ? item.isEntry : !extra.test(item.fileName))
            if (item.type === 'chunk') add(item.fileName)
            else first.add(item.fileName)
        const assets = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.endsWith('.map'))
        // Phones and desktops each show one of the two covers.
        const later = [
          '/valley.webp',
          '/valley-small.webp',
          ...assets.filter((f) => !first.has(f)).map((f) => '/' + f),
        ]
        const files = [
          '/',
          '/manifest.webmanifest',
          '/mark.svg',
          '/icon-192.png',
          '/icon-512.png',
          ...assets.filter((f) => first.has(f)).map((f) => '/' + f),
        ]
        const worker = readFileSync('apps/service-worker.js', 'utf8')
        const version = createHash('sha256')
          .update(worker + JSON.stringify([files, later]))
          .digest('hex')
          .slice(0, 16)
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source:
            `const cacheName="lifebase-shell-${version}",shell=${JSON.stringify(files)},later=${JSON.stringify(later)};\n` +
            worker,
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
