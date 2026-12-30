import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const site = process.env.SITE || 'http://127.0.0.1:8096/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-gpu'],
})
const errors = [],
  requests = []
try {
  const p = await browser.newPage({
    hasTouch: true,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  await p.addInitScript({ path: 'node_modules/axe-core/axe.min.js' })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + r.url())
  })
  p.setDefaultTimeout(150000)
  await p.route('**/*', (r) => {
    const req = r.request()
    requests.push(req.url())
    if (req.method() !== 'GET' || !req.url().startsWith(site)) {
      errors.push('Unexpected request ' + req.url())
      return r.abort()
    }
    return r.continue()
  })
  const act = (key) =>
    p
      .locator('[data-act="' + key + '"]')
      .first()
      .click()
  const ready = (sel) => p.waitForSelector(sel)
  const goto = async (hash, sel) => {
    await p.goto(site + hash)
    await ready(sel)
  }
  const fit = async (label) => {
    for (const width of [360, 390, 768, 1440]) {
      await p.setViewportSize({ width, height: 900 })
      await p.evaluate(() => document.fonts.ready.then(() => true))
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (width === 390) {
        const violations = await p.evaluate(async () => {
          const result = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
          })
          return result.violations.map(({ id, nodes }) => [id, nodes[0].target, nodes[0].failureSummary])
        })
        assert.deepEqual(
          violations,
          [],
          label + ' accessibility violations: ' + JSON.stringify(violations),
        )
      }
      assert.ok(over <= 1, label + ' overflows by ' + over + ' at ' + width)
    }
  }
  await goto('#desk', '#verify')
  assert.ok(!requests.some((q) => q.includes('runtime/')))
  await fit('home')
  await p.locator('#theme').click()
  await p.reload()
  await ready('.night #input')
  await p.locator('#theme').click()
  await p.locator('#verify').click()
  await ready('.analysis')
  assert.ok(!requests.some((q) => /audit|citations\.json|replay/.test(q)))
  assert.match(await p.locator('.sheet h2').innerText(), /Apollo 11/)
  assert.match(await p.locator('.verdict').textContent(), /Supported/)
  await fit('investigation')
  await p.locator('.secondOpinion:not(.timeline) summary').click()
  assert.equal(await p.locator('.secondOpinion meter').count(), 6)
  await act('stress')
  await ready('#sensitivity')
  await fit('passage trials')
  assert.equal(await p.locator('#sensitivity .trial').count(), 3)
  const trialsDownload = p.waitForEvent('download')
  await act('download')
  const { trials } = JSON.parse(await readFile(await (await trialsDownload).path())).results[0]
  assert.equal(new Set(trials.map((t) => t.omitted)).size, 3)
  for (const t of trials) assert.ok(!t.result.hits.some((h) => h.id === t.omitted))
  await act('trial')
  await ready('[data-act=reset]')
  await act('backrun')
  await ready('#sensitivity')
  console.log('Verified both readers, three independent exclusions and saved trial evidence')
  await p.locator('[data-id=graph]').click()
  await p.locator('.node').last().click()
  assert.equal(await p.locator('.node[aria-pressed=true]').count(), 1)
  await act('alter')
  await p.locator('#changed').fill('Apollo 11 landed on the Moon in 1970.')
  await act('compare')
  await ready('.comparison')
  assert.match(await p.locator('.verdict').textContent(), /Refuted/)
  await p.locator('.timeline summary').click()
  await act('tryYear')
  assert.notEqual(await p.locator('#changed').inputValue(), 'Apollo 11 landed on the Moon in 1970.')
  await p.keyboard.press('Escape')
  await act('remove')
  await ready('[data-act=reset]')
  await act('reset')
  await p.waitForSelector('dialog', { state: 'hidden' })
  assert.equal(await p.locator('[data-act=reset]').count(), 0)
  await act('save')
  const downloaded = p.waitForEvent('download')
  await act('download')
  const report = JSON.parse(await readFile(await (await downloaded).path()))
  assert.equal(report.results[0].q, 'Apollo 11 landed on the Moon in 1970.')
  await goto('#saved', '[data-act=open]')
  await act('open')
  await ready('.analysis')
  await goto('#saved', '[data-act=delete]')
  await act('delete')
  await act('confirm')
  await ready('.empty')
  console.log('Verified changed claim, ablation, restoration and local storage')
  await goto('#desk', '#verify')
  await p.setViewportSize({ width: 390, height: 844 })
  await p.locator('[data-act=mode][data-id="1"]').tap()
  await p
    .locator('#input')
    .fill('Mars has two moons. The Taj Mahal was built in Agra, India. This was incredible!')
  await p.locator('#verify').tap()
  await ready('.candidateList')
  const sentences = p.locator('.candidateList button')
  assert.equal(await sentences.count(), 3)
  for (let j = 0; j < 3; j++)
    if (((await sentences.nth(j).getAttribute('aria-pressed')) === 'true') !== j < 2)
      await sentences.nth(j).tap()
  await act('checkArticle')
  await ready('.switches')
  assert.equal(await p.locator('.switch').count(), 2)
  await p.locator('.switch').last().tap()
  assert.match(await p.locator('h1').innerText(), /Taj Mahal/)
  await fit('article')
  await act('remove')
  await ready('[data-act=backrun]')
  await act('backrun')
  await ready('.switches')
  assert.match(await p.locator('h1').innerText(), /Taj Mahal/)
  await goto('#desk', '#verify')
  await p.locator('[data-act=mode][data-id="0"]').click()
  await act('settings')
  await p.locator('[data-act=choose][data-id="0"]').click()
  await act('sources')
  for (const [name, date] of [
    ['<img src=x onerror=alert(1)>', '1980-04-12'],
    ['Later', '2001-01-11'],
  ]) {
    await p.fill('#noteTitle', name)
    await p.fill('#noteBody', 'Sapphire Museum opened in Kyoto in 1969.')
    await p.fill('#noteDate', date)
    await act('addNote')
  }
  await p.fill('#cutoff', '1981-01-01')
  await act('apply')
  await p.fill('#input', 'Sapphire Museum opened in Kyoto in 1969.')
  await act('verify')
  await ready('.analysis')
  assert.equal(await p.locator('.hit, .node').count(), 1)
  assert.match(await p.locator('.sheet h2').innerText(), /onerror/)
  assert.equal(await p.locator('.sheet img').count(), 0)
  await act('remove')
  await ready('.evidence .empty')
  await goto('#archive', '#search')
  await p.fill('#search', 'satellite')
  await fit('archive')
  console.log('Verified article mode, personal sources, time filtering and escaped markup')
  await goto('#research', '#threshold')
  await fit('benchmarks')
  assert.match(await p.locator('#queues').innerText(), /924 errors/)
  await p.selectOption('#objective', 'joint_errors')
  assert.match(await p.locator('#queues').innerText(), /1153 errors/)
  await p.locator('#budget').fill('0')
  assert.equal(await p.locator('.queue').count(), 3)
  assert.match(await p.locator('#queues').innerText(), /1983 errors/)
  await p.locator('#threshold').fill('100')
  assert.match(await p.locator('#selective').textContent(), /0 retained/)
  await p.locator('[data-cell="21"]').click()
  await ready('[data-act=inspect]')
  assert.match(await p.locator('.pager').innerText(), /541/)
  await act('inspect')
  await ready('#modal .entry')
  await p.keyboard.press('Escape')
  await p.selectOption('#result', 'rescued')
  assert.match(await p.locator('.pager').innerText(), /645/)
  await fit('audit')
  await p.selectOption('#result', 'disagree')
  assert.match(await p.locator('.pager').innerText(), /1885/)
  await p.selectOption('#result', 'confident')
  assert.match(await p.locator('.pager').innerText(), /of 56\b/i)
  await goto('#review/85066', '[data-guess]')
  await fit('blind review')
  assert.equal(await p.locator('.answerRow').count(), 0)
  await p.locator('[data-guess="0"]').click()
  await ready('.answerRow')
  assert.equal(await p.locator('.answerRow').count(), 3)
  await fit('blind review feedback')
  await p.selectOption('#practiceMode', 'disagree')
  await act('nextReview')
  await p.waitForURL((u) => u.hash !== '#review/85066')
  await ready('[data-guess]')
  assert.match(await p.locator('#tally').innerText(), /1 answered/)
  await act('resetReview')
  assert.match(await p.locator('#tally').innerText(), /only in this tab/)
  await goto('#method', '.prose')
  await fit('method')
  assert.deepEqual(errors, [])
  console.log('Verified evaluation, audit filters, four viewport widths and same-origin requests')
} finally {
  await browser.close()
}
