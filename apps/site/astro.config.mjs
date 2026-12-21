import { defineConfig } from 'astro/config'
import react from '@astrojs/react'

const target = new URL(process.env.SITE_URL ?? 'http://localhost:4321/')
export default defineConfig({
  site: target.origin,
  base: target.pathname,
  trailingSlash: 'always',
  output: 'static',
  integrations: [react()],
  devToolbar: { enabled: false },
})
