import { layouts } from '../contracts'
import { library } from '../module-sdk/library'
import { defaults } from './seed'

export { objects } from './seed'
export { defaults, layouts, library }
export const catalog = [
  {
    name: 'Core workspace',
    summary: 'Ready when you first sign in.',
    id: 'core',
    manifest: { objects: defaults },
  },
  ...library,
]
