import { act, esc } from './common.js'

const years = /\b(?:1[0-9]{3}|20[0-9]{2})(?:s)?\b/g
export function mentions(text) {
  const result = []
  for (const match of text.matchAll(years)) {
    const index = match.index
    // Avoid treating a digit group in a currency amount or an identifier as a year.
    if (
      /[$£€#]$|\d[,.]$/.test(text.slice(0, index)) ||
      /^[,.]\d/.test(text.slice(index + match[0].length))
    )
      continue
    result.push({ value: match[0], index })
  }
  return result
}
export function timeline(q, hits) {
  const claim = mentions(q)
  const entries = hits.flatMap(({ p }, i) => mentions(p[1]).map((m) => ({ ...m, p, i })))
  if (!entries.length) return ''
  entries.sort((a, b) => parseInt(a.value) - parseInt(b.value))
  return `<details class="secondOpinion timeline">
    <summary>Dates in context · ${entries.length} ${entries.length === 1 ? 'mention' : 'mentions'}</summary>
    <p class="small">These are possible years and decades in the retrieved text. Check which event each belongs to. They do not indicate when a source was published.</p>
    ${entries
      .map(({ value, index, p, i }) => {
        const start = Math.max(0, index - 54),
          end = index + value.length
        const row = `${start ? '…' : ''}${esc(p[1].slice(start, index))}<mark>${value}</mark>${esc(p[1].slice(end, end + 54))}${p[1].length > end + 54 ? '…' : ''}`
        const change =
          claim.length === 1 &&
          claim[0].value !== value &&
          value.endsWith('s') === claim[0].value.endsWith('s')
        return `<div class="yearRow"><span class="label">${value}${claim.some((c) => c.value === value) ? ' · In claim' : ''}</span>
      <p>${row}</p><div class="flex">${act('locate', esc(p[0]), 'book-open', 'textbtn', i)}${change ? act('tryYear', 'Try ' + value, 'pen-line', 'textbtn', value) : ''}</div></div>`
      })
      .join('')}</details>`
}
export function replaceYear(q, year) {
  const found = mentions(q)
  if (found.length !== 1 || !/^(?:1[0-9]{3}|20[0-9]{2})s?$/.test(year)) return q
  const { index, value } = found[0]
  return q.slice(0, index) + year + q.slice(index + value.length)
}
