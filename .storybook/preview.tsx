import type { Preview } from '@storybook/react-vite'
import '@fontsource-variable/inter'
import '@fontsource-variable/source-serif-4'
import '../apps/studio/style.css'
import { PromptHost } from '../packages/ui'
const preview: Preview = {
  globalTypes: {
    theme: { toolbar: { title: 'Theme', items: ['Light', 'Dark', 'System'], dynamicTitle: true } },
    density: {
      toolbar: { title: 'Density', items: ['Compact', 'Comfortable', 'Spacious'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'Light', density: 'Comfortable' },
  decorators: [
    (Story, ctx) => {
      document.documentElement.dataset.theme = ctx.globals.theme
      document.documentElement.dataset.density = ctx.globals.density
      return (
        <>
          <Story />
          <PromptHost />
        </>
      )
    },
  ],
  parameters: { a11y: { test: 'error' }, backgrounds: { disable: true } },
}
export default preview
