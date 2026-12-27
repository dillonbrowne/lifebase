import assert from 'node:assert/strict'
import { studioControls } from './studio-controls.ts'
import { auditPage } from './accessibility.ts'

export async function trainingUI(page, api) {
  const context = page.context()
  const { button, nav } = studioControls(page)
  const player = page.locator('.trainPlayer')
  const saved = () => player.getByText('Saved', { exact: true }).waitFor()
  const local = () => player.getByText('Saved on device', { exact: true }).waitFor()
  const pass = crypto.randomUUID()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/#/object/workouts')
  await button('New workout').click()
  await page.locator('.recordForm').getByLabel('Title', { exact: true }).fill('Hotel strength')
  await button('Add exercise').click()
  await page.getByLabel('Find exercise').fill('Bench press')
  await page
    .getByRole('button', { name: /^Bench press / })
    .first()
    .click()
  await page.getByLabel('Load', { exact: true }).fill('42.5')
  await button('Apply set').click()
  await button('Duplicate').first().click()
  await button('Create workout').click()
  await page.waitForURL(/#\/page\//)
  await button('Start workout').click()
  await saved()
  await page.getByLabel('Reps', { exact: true }).fill('9')
  await button('Complete set 1').click()
  await saved()
  await button('Skip timer').waitFor()
  await button('Pause').click()
  await button('Resume workout').click()
  await saved()
  await button('Skip timer').click()
  await saved()
  await page.screenshot({ path: 'test-results/training-player.png' })
  assert.deepEqual(
    (await auditPage(page)).violations.map((v) => v.id),
    [],
  )
  assert(await player.evaluate((el) => el.scrollWidth <= el.clientWidth + 2))
  await player.getByText('Save for offline training').click()
  await page.getByLabel('Separate workout passphrase').fill(pass)
  await button('Save encrypted workout').click()
  await button('Remove synced device copy').waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await context.setOffline(true)
  await button('Complete set 2').click()
  await local()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByLabel('Workout passphrase', { exact: true }).fill(pass)
  await button('Unlock workout').click()
  await player.getByText(/2\/2 sets/).waitFor()
  await button('Finish workout').click()
  await player.getByText('Workout complete').waitFor()
  await local()
  await context.setOffline(false)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.reload()
  await nav('Settings')
  await button('Offline').click()
  await page.getByLabel('Workout passphrase', { exact: true }).fill(pass)
  await button('Unlock workout').click()
  await button('Sync workout').click()
  await saved()
  await button('Remove synced device copy').click()
  await player.waitFor({ state: 'hidden' })
  const sessions = (await api('workspace')).records.filter(
    (x) => x.kind === 'workout_log' && x.title === 'Hotel strength',
  )
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].data.status, 'Completed')
  assert.deepEqual(
    sessions[0].data.sets.rows.map((x) => [x.result, x.load, x.reps]),
    [
      ['Done', 42.5, 9],
      ['Done', 42.5, 8],
    ],
  )
  assert.equal(sessions[0].data.plan.rows[0].reps, 8)
  await page.goto('/#/object/workout_log')
  await page.getByText('Personal records', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Mobile workout authoring, timed sets, encrypted offline restart, reconciliation and history passed',
  )
}
