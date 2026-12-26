import assert from 'node:assert/strict'

/** The features page has to stay complete, quick to scan and easy to move around. */
export async function checkFeatures(page, { address, markdown, audit }) {
  const items = page.locator('.feature-grid > div')
  const open = async (width, height, hash = '') => {
    await page.setViewportSize({ width, height })
    // A new hash alone would keep the page, with its panels as they were.
    await page.goto('about:blank')
    await page.goto(address + hash)
    await page.evaluate(() => document.fonts.ready)
  }

  await open(1440, 900)
  const listed = await items.evaluateAll((all) =>
    all.map((item) => [...item.children].map((part) => part.textContent.trim())),
  )
  for (const [label, text] of listed)
    assert(markdown.includes(`| ${label} | ${text} |`), `${label} missing from the Markdown copy`)
  assert.match(await page.locator('.intro p').innerText(), new RegExp(`^All ${listed.length} features`))

  for (const [width, columns] of [
    [1440, 3],
    [768, 2],
    [390, 1],
  ]) {
    await open(width, 900)
    const { across, long } = await items.evaluateAll((all) => ({
      across: new Set(all.map((item) => Math.round(item.getBoundingClientRect().left))).size,
      long: all
        .map((item) => item.querySelector('dd'))
        .filter((text) => text.offsetHeight > 2.5 * parseFloat(getComputedStyle(text).lineHeight))
        .map((text) => text.textContent),
    }))
    assert.equal(across, columns, `${width}px feature columns`)
    assert.deepEqual(long, [], `${width}px descriptions over two lines`)
  }

  await open(1440, 800)
  const nav = page.getByRole('navigation', { name: 'Feature areas' })
  const areas = await nav.getByRole('link').all()
  assert.equal(areas.length, await page.locator('.features section').count(), 'One link for each area')
  for (const link of areas) {
    const id = (await link.getAttribute('href')).slice(1)
    await link.click()
    const { top, header, list } = await page.evaluate(
      (id) => ({
        top: document.querySelector(`#${id} h2`).getBoundingClientRect().top,
        header: document.querySelector('.nav__bar').getBoundingClientRect().bottom,
        list: document.querySelector('.features > nav').getBoundingClientRect().toJSON(),
      }),
      id,
    )
    // The last area is too short to reach the top of the window.
    assert(top >= header && top < 800, `${id} heading is hidden after its link is used`)
    assert(list.bottom > header + 200, `Area list scrolled away at ${id}`)
  }

  for (const [panel, content] of [
    ['#sync details', 'table'],
    ['#collections', '[data-collection="recipes"]'],
  ]) {
    await open(390, 844)
    const inside = page.locator(panel).locator(content)
    assert(await inside.isHidden(), `${panel} starts closed`)
    await page.locator(`${panel} summary`).click()
    await inside.waitFor()
    await audit(`${panel} open`)
  }
  // Links to one module are older than the panel that now holds it.
  await open(1440, 900, '#module-kitchen')
  await page.locator('[data-collection="recipes"]').waitFor()
}
