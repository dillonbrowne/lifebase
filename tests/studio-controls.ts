import type { Page } from 'playwright'

/** Interact with Studio through the accessible names used by keyboard and screen reader users. */
export function studioControls(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const nav = (name: string) => page.locator('aside').getByRole('button', { name, exact: true }).click()
  async function switchToStudio() {
    await page.locator('.app[data-mode="user"]').waitFor()
    await page.locator('aside .profile').click()
    await button('Switch to Studio mode').click()
    await page.locator('.app[data-mode="studio"]').waitFor()
    await button('Close').click()
    await page.locator('.modal').waitFor({ state: 'detached' })
  }
  async function choose(name: string, option: string) {
    await page.getByRole('combobox', { name, exact: true }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  async function pick(name: string, title: string) {
    await page.getByRole('button', { name }).click()
    const input = page.getByRole('combobox', { name: `Search ${name}`, exact: true })
    await input.fill(title)
    await page.getByRole('option', { name: title, exact: true }).waitFor()
    await input.press('Enter')
    await input.waitFor({ state: 'hidden' })
  }
  return { button, nav, choose, pick, switchToStudio }
}
