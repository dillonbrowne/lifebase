import { isolated } from './isolated.mjs'
await isolated(() => import('./modules-ui.mjs'))
