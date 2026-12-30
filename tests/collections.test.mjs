import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { measure } from '../web/climate.js'
import { splitPages, passages, fileSource, wikiSources } from '../web/documents.js'
import { sourceLink, sourceTag } from '../web/common.js'

test('four readers agree with the saved metrics on all five folds and the pooled sample', async () => {
  const { audit, metrics, folds } = JSON.parse(await readFile('web/data/adaptation.json'))
  for (const [i, key] of ['frozen', 'first', 'text', 'adapted'].entries()) {
    const stats = measure(audit, i)
    assert.deepEqual(stats.cm, metrics[key].confusion)
    assert.equal(stats.accuracy, metrics[key].accuracy)
    assert.ok(Math.abs(stats.macro - metrics[key].macro) < 1e-9)
    for (const [fold, report] of folds.entries()) {
      const slice = audit.filter((r) => r[0] === fold)
      assert.equal(slice.length, report.test)
      assert.ok(Math.abs(measure(slice, i).macro - report.macro[key]) < 1e-9)
    }
  }
})

test('passages preserve page numbers, delimiters and bounded chunks', () => {
  const text = 'A'.repeat(1011)
  const chunks = splitPages(['', 'The first page.\n A second sentence.', text])
  assert.deepEqual(chunks[0], { page: 2, body: 'The first page. A second sentence.' })
  assert.ok(chunks.slice(1).every((c) => c.page === 3 && c.body.length <= 400))
  assert.equal(
    chunks
      .slice(1)
      .map((c) => c.body)
      .join(''),
    text,
  )
  assert.throws(() => splitPages([' \n ', ' ']), /OCR/)
  assert.throws(() => splitPages(['w'.repeat(160001)]), /160,000/)
  assert.throws(() => splitPages(['w'.repeat(155000)]), /360/)
})

test('file fingerprints use original bytes, independently of name or whitespace normalization', async () => {
  const importFile = (f) => fileSource(f, () => {}, new AbortController().signal)
  const text = 'This is a\n  source.'
  const doc = await importFile(new File([text], 'Public_minutes.MD'))
  assert.equal(doc.title, 'Public minutes')
  assert.equal(doc.key, createHash('sha256').update(text).digest('hex'))
  assert.equal(doc.chunks[0].body, 'This is a source.')
  assert.equal(doc.key, (await importFile(new File([text], 'other.txt'))).key)
  await assert.rejects(importFile(new File([], 'empty.md')), /empty/)
  await assert.rejects(importFile({ size: 12 * 1024 * 1024 + 1, name: 'large.pdf' }), /12 MB/)
  await assert.rejects(importFile(new File([text], 'no.html')), /PDF/)
})

test('Wikipedia results need recorded revisions and the cutoff excludes undated and disabled files', () => {
  const article = { title: 'Some article', lastrevid: 15, extract: 'Useful text.', index: 2 }
  const found = wikiSources({
    query: {
      pages: [
        article,
        { ...article, lastrevid: 'abc' },
        { ...article, lastrevid: 0 },
        { ...article, lastrevid: 77, index: 1 },
      ],
    },
  })
  assert.deepEqual(
    found.map((b) => b.revision),
    [77, 15],
  )
  const books = [
    { ...found[0], enabled: true },
    {
      key: 'file',
      type: 'pdf',
      title: 'Record',
      enabled: true,
      date: '2012-12-15',
      chunks: splitPages(['', 'Page two.']),
    },
    { ...found[1], enabled: false },
  ]
  const [wiki, pdf] = passages(books)
  assert.match(sourceLink(wiki.p), /oldid=77"/)
  assert.equal(sourceLink(pdf.p), '')
  assert.match(sourceTag(pdf.p), /Page 2/)
  assert.deepEqual(passages(books, '2012-12-14'), [])
  assert.deepEqual(passages(books, '2012-12-15'), [pdf])
  assert.equal(sourceLink([...wiki.p.slice(0, 5), { type: 'wiki', revision: -1 }]), '')
})
