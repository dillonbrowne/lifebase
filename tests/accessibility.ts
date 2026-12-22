import { AxeBuilder } from '@axe-core/playwright'
import type { Page } from 'playwright'

/** Keep full best-practice audits for the broad Studio and account walks. */
export function auditPage(page: Page, scope: 'wcag' | 'all' = 'wcag') {
  const audit = new AxeBuilder({ page })
  if (scope === 'wcag') audit.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
  return audit.analyze()
}
