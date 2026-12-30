import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const site = process.env.SITE || 'http://127.0.0.1:8096/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-gpu'],
})
const issues = [],
  remote = []
try {
  const pdf = await browser.newPage()
  await pdf.setContent(
    '<article style="break-after:page">History of the museum. Its collections are divided into three sections.</article><article>Sapphire Museum opened in Kyoto in 1969. It has two floors.</article>',
  )
  const bytes = await pdf.pdf({ format: 'A4' })
  await pdf.close()
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(60000)
  p.on('pageerror', (e) => issues.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 120))
  })
  await p.route('**/*', async (route) => {
    const r = route.request(),
      u = new URL(r.url())
    if (r.method() === 'GET' && r.url().startsWith(site)) return route.continue()
    if (r.method() === 'GET' && u.origin === 'https://en.wikipedia.org' && u.pathname === '/w/api.php') {
      remote.push(r.url())
      assert.equal(u.searchParams.get('gsrsearch'), 'Apollo 11')
      assert.ok(!r.headers().referer && !r.headers().cookie)
      if (process.env.LIVE_WIKI) return route.continue()
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          query: {
            pages: [
              {
                index: 1,
                lastrevid: 12345,
                title: 'Apollo 11',
                extract: 'Apollo 11 landed on the Moon in 1969.',
              },
            ],
          },
        },
      })
    }
    issues.push(r.url())
    return route.abort()
  })
  const act = (k) =>
    p
      .locator('[data-act="' + k + '"]')
      .first()
      .click()
  const fit = async () => {
    for (const width of [360, 390, 768, 1440]) {
      await p.setViewportSize({ width, height: 844 })
      await p.evaluate(() => document.fonts.ready.then(() => true))
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'overflow ' + width,
      )
    }
  }
  const attach = async (file) => {
    await p.setInputFiles('#pickFile', file)
    await p.waitForFunction(() => !document.querySelector('#browseFiles').disabled)
    console.log('Upload status', (await p.innerText('#sourceStatus')).slice(0, 140))
  }
  await p.goto(site + '#files')
  await p.waitForSelector('#pickFile', { state: 'attached' })
  await fit()
  const file = { name: 'Museum.pdf', mimeType: 'application/pdf', buffer: bytes }
  await attach(file)
  assert.equal(await p.locator('.sourceFile').count(), 1)
  await p.locator('.sourceFile summary').click()
  assert.match(await p.innerText('.previewText'), /Page 2/)
  assert.match(
    await p.innerText('.fingerprint'),
    new RegExp(createHash('sha256').update(bytes).digest('hex')),
  )
  await p.fill('[data-published]', '1995-01-20')
  await attach(file)
  assert.match(await p.innerText('#sourceStatus'), /already/)
  await attach({
    name: 'library.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('<img onerror=alert(1)> London has several museums.'),
  })
  await p.locator('.sourceFile summary').last().click()
  assert.equal(await p.locator('.previewText img').count(), 0)
  await p.locator('[data-enable]').last().uncheck()
  await fit()
  await p.click('#useCollection')
  await p.waitForSelector('#input')
  await act('settings')
  await p.click('[data-act=choose][data-id="0"]')
  await p.fill('#input', 'Sapphire Museum opened in Kyoto in 1969.')
  await act('verify')
  await p.waitForSelector('.analysis', { timeout: 160000 })
  assert.equal(await p.locator('.hit').count(), 2)
  assert.match(await p.innerText('.sourceHeader'), /Page 2/i)
  await act('context')
  assert.match(await p.innerText('#modal'), /collections are divided/)
  await p.keyboard.press('Escape')
  await act('save')
  assert.match(await p.innerText('#modal'), /unencrypted/)
  await p.keyboard.press('Escape')
  const downloaded = p.waitForEvent('download')
  await act('download')
  const report = JSON.parse(await readFile(await (await downloaded).path()))
  assert.equal(report.results[0].hits[report.results[0].citation].p[5].page, 2)
  assert.equal(report.config.custom.length, 2)
  await fit()
  assert.deepEqual(remote, [])
  assert.ok(!(await p.evaluate(() => JSON.stringify(localStorage).includes('Sapphire Museum'))))
  console.log('Verified private file retrieval, pagination, source hash and report export')
  await p.goto(site + '#wikipedia')
  await p.waitForSelector('#topic')
  await p.fill('#topic', 'Apollo 11')
  await p.click('#lookup button')
  await p.waitForFunction(() => !document.querySelector('#lookup button').disabled)
  console.log('Wikipedia status', await p.innerText('#sourceStatus'))
  assert.ok(await p.locator('[data-add]').count())
  const result = p.locator('[data-add]').first()
  await result.click()
  assert.ok(await result.isDisabled())
  await p.locator('[data-delete]').last().click()
  assert.ok(await result.isEnabled())
  await result.click()
  await p.locator('[data-enable]').first().uncheck()
  await fit()
  await p.click('#useCollection')
  await p.fill('#input', 'Apollo 11 landed on the Moon in 1969.')
  await act('verify')
  await p.waitForSelector('.analysis', { timeout: 160000 })
  assert.match(
    await p.locator('.sourceHeader a').getAttribute('href'),
    /^https:\/\/en\.wikipedia\.org\/w\/index\.php\?oldid=\d+$/,
  )
  assert.equal(remote.length, 1)
  assert.deepEqual(issues, [])
  console.log('Verified explicit Wikipedia lookup and revision attribution')
} finally {
  await browser.close()
}
