import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const data = (key) => JSON.parse(readFileSync('web/data/' + key + '.json', 'utf-8'))
const audit = data('audit'),
  ranks = data('citations')
const cases = [0, 1, 2].flatMap((y) =>
  audit
    .map((a, i) => [a, i])
    .filter(([a]) => a[2] === y)
    .slice(0, 20),
)
const contrasts = [
  ['date', 'Apollo 11 landed on the Moon in 1969.', 'Apollo 11 landed on the Moon in 1970.'],
  ['number', 'Mars has two moons.', 'Mars has three moons.'],
  ['location', 'The Taj Mahal was built in Agra, India.', 'The Taj Mahal was built in Mumbai, India.'],
  [
    'negation',
    'The Hubble Space Telescope launched in 1990.',
    'The Hubble Space Telescope never launched.',
  ],
  [
    'date',
    'The James Webb Space Telescope launched in 2021.',
    'The James Webb Space Telescope launched in 1991.',
  ],
  [
    'entity',
    'Buzz Aldrin landed on the Moon with Neil Armstrong.',
    'Michael Collins landed on the Moon with Neil Armstrong.',
  ],
  ['date', 'Apollo 8 launched in December 1968.', 'Apollo 8 launched in December 1988.'],
  ['location', 'Perseverance landed on Mars.', 'Perseverance landed on Venus.'],
  ['number', 'Mars is the fourth planet from the Sun.', 'Mars is the sixth planet from the Sun.'],
  ['negation', 'Chandrayaan-3 landed on the Moon.', 'Chandrayaan-3 never landed on the Moon.'],
]
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-gpu'],
})
try {
  const p = await browser.newPage()
  await p.goto('http://127.0.0.1:8096')
  p.on('console', (m) => {
    if (m.type() === 'log') console.log(m.text())
  })
  const [results, pairs] = await p.evaluate(
    async ([claims, tests]) => {
      const w = new Worker('worker.js')
      function apply(queries, scope) {
        return new Promise((resolve, reject) => {
          w.onerror = (e) => reject(Error(e.message))
          w.onmessage = ({ data: x }) => {
            if (x.error) reject(Error(x.error))
            if (x.message) console.log(x.message)
            if (x.results) resolve(x.results)
          }
          w.postMessage({ queries, config: { deep: true, scope } })
        })
      }
      return [await apply(claims, 'benchmark'), await apply(tests, 'all')]
    },
    [cases.map(([a]) => a[1]), contrasts.flatMap((a) => a.slice(1))],
  )
  const arg = (a) => (a ? a.indexOf(Math.max(...a)) : null)
  const rows = cases.map(([row, i], j) => {
    const r = results[j],
      p = r.probability
    assert.ok(p && p.every(Number.isFinite))
    return {
      id: row[0],
      python: arg(row[8]),
      browser: arg(p),
      error: Math.max(...p.map((v, k) => Math.abs(v - row[8][k]))),
      pythonCitation: ranks[i][0],
      browserCitation: r.hits[r.citation].id,
    }
  })
  const report = {
    browser: browser.version(),
    n: rows.length,
    labelAgreement: rows.filter((r) => r.python === r.browser).length,
    citationAgreement: rows.filter((r) => r.pythonCitation === r.browserCitation).length,
    maxDiff: Math.max(...rows.map((r) => r.error)),
    rows,
    contrasts: contrasts.map(([type, a, b], i) => ({
      type,
      a,
      b,
      labels: pairs.slice(2 * i, 2 * i + 2).map((r) => arg(r.probability)),
      abstain: pairs.slice(2 * i, 2 * i + 2).map((r) => r.abstain),
    })),
  }
  console.log(report.labelAgreement, report.citationAgreement, report.maxDiff)
  assert.ok(
    report.labelAgreement >= rows.length * 0.85 && report.citationAgreement >= rows.length * 0.85,
  )
  writeFileSync('web/data/replay.json', JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser.close()
}
