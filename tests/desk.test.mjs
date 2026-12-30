import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { diff, esc, priority, sentences, resultLabel, sourceLink } from '../web/common.js'
const model = JSON.parse(readFileSync('web/data/triage.json', 'utf8'))
const e = vm.runInNewContext(
  readFileSync('web/engine.js', 'utf8') +
    '\n;({differentSubject,decide,Search,softmax,pieces,tokenize})',
)
test('Article scoring separates English sentences and prioritizes factual claims', () => {
  const results = sentences('That is great. Our unemployment rate rose by 15 percent in 2009.', model)
  assert.equal(results.length, 2)
  assert.ok(results[1].score > results[0].score)
  assert.ok(Number.isFinite(priority('constructor __proto__', model)))
})
test('Contradictions must concern the same numbered entity', () => {
  assert.equal(e.differentSubject('Apollo 11 landed.', ['Apollo 12', 'The next mission.']), true)
  assert.equal(
    e.differentSubject('Apollo 11 landed.', ['Apollo 12', 'Apollo 11 flew before this mission.']),
    false,
  )
  assert.equal(e.differentSubject('Apollo 11 launched in 1969.', ['Apollo 11', 'July 1969']), false)
})
test('Abstention is distinct from insufficient evidence', () => {
  assert.equal(resultLabel({ abstain: true }), 2)
  assert.equal(resultLabel({ abstain: true, probability: [0.5, 0.2, 0.3] }), 3)
  assert.equal(resultLabel({ probability: [0.1, 0.1, 0.8] }), 2)
})
test('Source links and edits never insert executable markup', () => {
  assert.equal(sourceLink(['X', 'test', 'javascript:alert(1)']), '')
  assert.ok(sourceLink(['Atlantic Ocean', 'content', 1]).includes('Atlantic_Ocean'))
  assert.ok(!esc('<svg onload="x">').includes('<'))
  assert.ok(!diff('abc', 'a<img>b')[1].includes('<img>'))
  assert.match(diff('1969', '1970')[1], /<mark>70/)
})
test('Hybrid scoring respects exclusions and isolated personal corpora', () => {
  const v = new Int8Array(768)
  v[0] = v[385] = 127
  const idx = new e.Search(
    [
      ['Mars', 'Satellites'],
      ['Venus', 'Planet'],
    ],
    v,
    { neg: [], stop: [] },
  )
  const query = Array(384).fill(0)
  query[0] = 1
  const a = idx.retrieve('Mars', query, new Set())
  assert.ok(a[0].s > a[1].s)
  assert.equal(idx.retrieve('Mars', query, new Set([0]))[0].id, 1)
  assert.equal(idx.retrieve('Mars', query, new Set(), true).length, 0)
})
test('Paired encoding keeps a delimiter and bounds long inputs', () => {
  const t = e.tokenize('x '.repeat(210), 'y '.repeat(280), { x: 111, y: 222 })
  assert.equal(t.tokens.length, 128)
  assert.equal(t.tokens[t.split - 1], 102)
  assert.equal(t.tokens.at(-1), 102)
})
test('Score transforms remain finite and normalized for extreme logits', () => {
  const p = e.softmax([1300, 1280, -1600])
  assert.equal(p.every(Number.isFinite), true)
  assert.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < 1e-10)
})

test('The extension passes only selected text in a single-use storage entry', async () => {
  const events = {}
  const listen = (key) => ({ addListener: (fn) => (events[key] = fn) })
  const tabs = [],
    stored = {}
  const chrome = {
    runtime: { onInstalled: listen('install'), getURL: (path) => 'chrome-extension://test/' + path },
    contextMenus: { create: () => {}, onClicked: listen('selection') },
    action: { onClicked: listen('action') },
    storage: {
      session: {
        set: async (entries) => Object.assign(stored, entries),
        remove: async (key) => delete stored[key],
      },
    },
    tabs: { create: async (tab) => tabs.push(tab) },
  }
  vm.runInNewContext(readFileSync('extension/background.js', 'utf8'), { chrome, crypto })
  events.install()
  const text = 'Sensitive selection? #1 & 2'
  await events.selection({ menuItemId: 'check', selectionText: text })
  const url = new URL(tabs[0].url)
  assert.equal(url.pathname, '/index.html')
  assert.match(url.hash, /^#selection-[0-9a-f-]+$/)
  assert.equal(stored[url.hash.slice(1)], text)
  chrome.tabs.create = async () => {
    throw new Error('Blocked')
  }
  await events.selection({ menuItemId: 'check', selectionText: 'another selection' })
  assert.deepEqual(Object.values(stored), [text])
})

import { mentions, replaceYear, timeline } from '../web/years.js'
import { reviewChoice } from '../web/review.js'
import { sensitivity } from '../web/report.js'

test('Date inspection keeps event context, ignores currency and escapes local excerpts', () => {
  const text = 'In the 1960s, production rose to $1950. From 1995 it cost £2000.'
  assert.deepEqual(
    mentions(text).map((x) => x.value),
    ['1960s', '1995'],
  )
  assert.equal(replaceYear('Arrived in 1970.', '1969'), 'Arrived in 1969.')
  assert.equal(replaceYear('Between 1980 and 1984', '1999'), 'Between 1980 and 1984')
  const markup = timeline('Industrial growth began in the 1970s.', [
    { p: ['<img>', '<script>1970s</script> and 1960s'] },
  ])
  assert.ok(!markup.includes('<script>') && !markup.includes('<img>'))
  assert.ok(markup.indexOf('1960s') < markup.indexOf('1970s'))
  assert.match(markup, /Try 1960s/)
})
test('Blind practice samples the chosen group and excludes the current case', () => {
  const rows = JSON.parse(readFileSync('web/data/audit.json', 'utf8'))
  const id = reviewChoice(rows, 'disagree', null, () => 0)
  const a = rows.find((x) => x[0] === id)
  const best = (p) => p.indexOf(Math.max(...p))
  assert.notEqual(best(a[5]), best(a[8]))
  assert.notEqual(
    reviewChoice(rows, 'disagree', id, () => 0),
    id,
  )
  assert.equal(reviewChoice([a], 'all', id), null)
})
test('Evidence removal handles an empty candidate set and compares the original class', () => {
  const html = sensitivity({
    probability: [0.92, 0.06, 0.02],
    hits: [
      { id: 1, p: ['A'] },
      { id: 2, p: ['B'] },
    ],
    trials: [
      { omitted: 1, result: { probability: [0.31, 0.64, 0.05] } },
      { omitted: 2, result: { hits: [] } },
    ],
  })
  assert.match(html, /2 of 2/)
  assert.match(html, /-61.0 pp/)
  assert.match(html, /No close passage/)
})
