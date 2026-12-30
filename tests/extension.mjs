import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const dir = resolve('dist/desk')
const context = await chromium.launchPersistentContext('', {
  executablePath: process.env.CHROMIUM_PATH,
  channel: process.env.CHROMIUM_PATH ? undefined : 'chromium',
  headless: true,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--disable-gpu', '--disable-extensions-except=' + dir, '--load-extension=' + dir],
})
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const id = new URL(worker.url()).host
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const claim = 'Apollo 11 landed on the Moon in 1970.'
  await worker.evaluate(async (text) => {
    await chrome.storage.session.set({ 'selection-test': text })
  }, claim)
  await page.goto('chrome-extension://' + id + '/index.html#selection-test')
  assert.equal(await page.locator('#input').inputValue(), claim)
  assert.deepEqual(await worker.evaluate(() => chrome.storage.session.get('selection-test')), {})
  await page.locator('#verify').click()
  await page.waitForSelector('.analysis, [data-act=retry]', { timeout: 150000 })
  assert.equal(
    await page.locator('[data-act=retry]').count(),
    0,
    await page.locator('#modal').textContent(),
  )
  assert.match(await page.locator('.verdict').textContent(), /Refuted/)
  assert.deepEqual(errors, [])
  console.log('Verified the unpacked extension, one-use selection storage and local inference')
} finally {
  await context.close()
}
