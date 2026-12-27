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
  await page.getByLabel('Tempo', { exact: true }).fill('3-1-1-0')
  assert(await button('Create workout').isDisabled())
  await button('Apply set').click()
  await button('Duplicate').first().click()
  await button('Create workout').click()
  await page.waitForURL(/#\/page\//)
  await button('Start workout').click()
  await saved()
  await button('Pace 8 reps · 0:40').click()
  await player.getByText(/^Rep \d+ · /).waitFor()
  await button('Skip timer').click()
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
  await page.getByText('Weekly training volume').click()
  await page
    .locator('.trainBar')
    .filter({ hasText: /^2 sets$/ })
    .waitFor()
  const download = page.waitForEvent('download')
  await button('Export working sets as CSV').click()
  const file = await download
  assert.equal(file.suggestedFilename(), 'working-sets.csv')
  assert.equal(await file.failure(), null)
  await page.goto('/#/object/training_programs')
  await button('Copy program and workouts').click()
  await page.getByText('Preview 18 sessions', { exact: true }).click()
  await button('Start program').click()
  await button('Schedule').click()
  await page.waitForURL(/#\/object\/training_schedule/)
  const training = page.getByRole('region', { name: 'Training', exact: true })
  await training.getByText(/0 of [123] this week/).waitFor()
  await page.screenshot({ path: 'test-results/training-schedule.png' })
  const records = (await api('workspace')).records
  const enrollments = records.filter((x) => x.kind === 'program_enrollments')
  assert.equal(enrollments.length, 1)
  assert.equal(
    records.filter((x) => x.parent === enrollments[0].id && x.kind === 'training_schedule').length,
    18,
  )
  await training.getByRole('button', { name: 'Start workout', exact: true }).click()
  await saved()
  await button('Show all sets').click()
  await button('Complete set 2').click()
  await saved()
  await button('Finish workout').click()
  await button('Finish').click()
  await player.getByText('Workout complete').waitFor()
  await saved()
  await player.getByRole('button', { name: 'Done', exact: true }).click()
  await training.getByText(/1 of [123] this week/).waitFor()
  await button('View session').click()
  await page.getByText('Connect this workout', { exact: true }).click()
  await button('Link to daily journal').click()
  await page
    .getByText(/^Linked to /)
    .first()
    .waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Mobile authoring, tempo, rest, offline restart and sync, CSV, enrollment, manual logging and journal link passed',
  )
}
