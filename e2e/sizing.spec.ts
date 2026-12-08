/// <reference lib="dom" />
/**
 * The Sizing tab over the fixture catalogue: a row opens its card beside the list with the size pad;
 * a pick saves that card's size alone and never moves on; J moves on; the foot adds the sizes at the
 * picked level; a lane only hides rows.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { parseItem } from '../shared/files.ts'
import type { CatalogueSnapshot } from '../shared/types.ts'
import { FIXTURE_DIR, fixtureItems, writeFixture } from './fixtureCatalogue.ts'

test.describe.configure({ mode: 'serial' })

/** A size button by its label (each also carries its key number). */
const pick = (page: import('@playwright/test').Page, label: string) => page.locator('.size-pick').filter({ has: page.locator('.size-pick-label', { hasText: new RegExp(`^${label}$`) }) })
const onDisk = (id: string) => parseItem(readFileSync(join(FIXTURE_DIR, 'stories', `${id}.md`), 'utf8'))

test.beforeEach(async ({ page, request }) => {
  writeFixture()
  await expect
    .poll(async () => {
      const snap = (await (await request.get('/api/catalogue')).json()) as CatalogueSnapshot
      const items = Object.values(snap.items).map((r) => r.data)
      return items.length === fixtureItems().length && items.every((i) => !i.size)
    })
    .toBe(true)
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/#/sizing')
})

test('a pick saves the open card only, stays on it, and the total follows; J moves on', async ({ page }) => {
  const puts: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/')) puts.push(`${r.method()} ${new URL(r.url()).pathname}`)
  })
  await page.locator('.sizing-row[data-id="FT-01.2"]').click()
  const sheet = page.locator('.dock.right .sheet.docked')
  await expect(sheet.locator('h2')).toHaveText('Feature 1.2')
  // Its stories are links, each opening in the panel here.
  await expect(sheet.locator('.section', { has: page.locator('.section-head', { hasText: /^Stories/ }) }).locator('.link-row')).toHaveCount(3)
  await expect(page.locator('.size-pad-pos')).toHaveText('2 of 8')

  await pick(page, '3').click()
  await expect.poll(() => onDisk('FT-01.2').size).toBe('3d')
  await expect(page.locator('.sizing-total-num')).toHaveText('3')
  await expect(page.locator('.sizing-row[data-id="FT-01.2"] .size-chip')).toHaveText('3d')
  await expect(page.locator('.sizing-row[data-id="EP-01"] .size-sub')).toHaveText('3 d')
  // Nothing moved on.
  await page.waitForTimeout(500)
  await expect(sheet.locator('h2')).toHaveText('Feature 1.2')

  await page.locator('body').press('j')
  await expect(sheet.locator('h2')).toHaveText('Feature 1.3')
  await page.locator('body').press('5')
  await expect.poll(() => onDisk('FT-01.3').size).toBe('5d')
  await expect(page.locator('.sizing-total-num')).toHaveText('8')
  await expect(page.locator('.sizing-progress')).toContainText('2 of 8 features sized')
  await page.locator('body').press('k')
  await expect(sheet.locator('h2')).toHaveText('Feature 1.2')

  await page.locator('.size-pad button', { hasText: 'Clear' }).click()
  await expect.poll(() => onDisk('FT-01.2').size).toBeNull()
  await expect(page.locator('.sizing-total-num')).toHaveText('5')
  expect(puts).toEqual(['PUT /api/items/FT-01.2', 'PUT /api/items/FT-01.3', 'PUT /api/items/FT-01.2'])
  expect(onDisk('EP-01').size).toBeNull()
})

test('T-shirt sizes count by size and add up in days; the typed box takes the unit', async ({ page }) => {
  await page.locator('[role=radiogroup][aria-label="In"] button', { hasText: 'T-shirt' }).click()
  await page.locator('.sizing-row[data-id="FT-01.1"]').click()
  await pick(page, 'M').click()
  await expect.poll(() => onDisk('FT-01.1').size).toBe('M')
  await expect(page.locator('.sizing-total-num')).toHaveText('3')
  await expect(page.locator('.sizing-counts')).toContainText('M 1')

  await page.locator('[role=radiogroup][aria-label="In"] button', { hasText: 'Hours' }).click()
  await page.locator('.sizing-row[data-id="FT-01.2"]').click()
  await page.locator('.size-other input').fill('6')
  await page.locator('.size-other input').press('Enter')
  await expect.poll(() => onDisk('FT-01.2').size).toBe('6h')
  await expect(page.locator('.sizing-total-num')).toHaveText('30')
  await expect(page.locator('.sizing-total-unit')).toHaveText('hours')
})

test('a lane hides the rows with no stories in it, and the level decides what is sized', async ({ page }) => {
  await page.locator('[role=radiogroup][aria-label="Size"] button', { hasText: 'Stories' }).click()
  await expect(page.locator('.sizing-row.story')).toHaveCount(24)
  await page.locator('select[aria-label="Lane"]').selectOption('MVP')
  await expect(page.locator('.sizing-row.story')).toHaveCount(8)
  await expect(page.locator('.sizing-row.story .size-chip.empty')).toHaveCount(8)
  await expect(page.locator('.sizing-progress')).toContainText('0 of 8 stories sized')
})

test("a story link in the card opens that story in the panel, still on Sizing", async ({ page }) => {
  await page.locator('.sizing-row[data-id="FT-01.2"]').click()
  const sheet = page.locator('.dock.right .sheet.docked')
  await sheet.locator('.link-list .link-row', { hasText: 'Story 1.2.1' }).click()
  await expect(sheet.locator('h2')).toHaveText('Story 1.2.1')
  await expect(page).toHaveURL(/#\/sizing\?item=US-01\.2\.1/)
  await expect(page.locator('.sizing-row.chosen')).toHaveAttribute('data-id', 'US-01.2.1')
})
