export const $ = (s, el = document) => el.querySelector(s)
export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (a) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[a],
  )
export const icon = (name) =>
  `<svg class="ico" aria-hidden="true"><use href="assets/icons.svg#${name}"/></svg>`
export const pct = (x, d = 1) => (100 * x).toFixed(d) + '%'
export const labels = ['Supported', 'Refuted', 'Insufficient evidence', 'Needs review']
export const maxIndex = (p) => p.indexOf(Math.max(...p))
export const badge = (i) =>
  `<span class="pill tone${i}">${icon(['circle-check', 'circle-x', 'circle-dashed', 'circle-alert'][i])}${labels[i]}</span>`
export const resultLabel = (r) => (r.probability ? (r.abstain ? 3 : maxIndex(r.probability)) : 2)
export const act = (action, label, ico = '', cls = 'textbtn', id = '') =>
  `<button type="button" class="${cls}" data-act="${action}" data-id="${esc(id)}">${ico ? icon(ico) : ''}${label}</button>`
export const head = (tag, title, desc = '') =>
  `<div class="pagehead"><div class="kicker">${tag}</div><h1>${title}</h1>${desc ? `<p class="intro">${desc}</p>` : ''}</div>`
let timer
export function toast(s) {
  $('#toast').textContent = s
  clearTimeout(timer)
  timer = setTimeout(() => ($('#toast').textContent = ''), 4000)
}
export function modal(title, body) {
  $('#modal').innerHTML = `<h2 id="modalTitle">${esc(title)}</h2>${body}`
  if (!$('#dialog').open) $('#dialog').showModal()
}
const cache = new Map()
export async function json(name) {
  if (!cache.has(name))
    cache.set(
      name,
      fetch(name + '.json')
        .then((r) => {
          if (!r.ok) throw Error('Missing file ' + name)
          return r.json()
        })
        .catch((e) => {
          cache.delete(name)
          throw e
        }),
    )
  return cache.get(name)
}
export function sourceLink(p) {
  if (p[4] === 'collection') {
    const m = p[5]
    if (m.type !== 'wiki' || !Number.isSafeInteger(m.revision) || m.revision <= 0) return ''
    return `<a class="out" target="_blank" rel="noopener noreferrer" href="https://en.wikipedia.org/w/index.php?oldid=${m.revision}">View revision ${icon('external-link')}</a>`
  }
  if (p[4] === 'private') return ''
  const wiki = typeof p[2] === 'number'
  const link = wiki
    ? 'https://en.wikipedia.org/wiki/' + encodeURIComponent(p[0].replaceAll(' ', '_'))
    : p[2]
  if (!link?.startsWith('https://')) return ''
  return `<a class="out" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${wiki ? 'Current page' : esc(p[3])} ${icon('external-link')}</a>`
}
export function sourceTag(p) {
  if (p[4] === 'collection') {
    const m = p[5]
    const title =
      m.type === 'wiki'
        ? 'Wikipedia · Rev. ' + m.revision
        : m.type === 'pdf'
          ? 'PDF · Page ' + m.page
          : 'Local file'
    return title + ' · Passage ' + m.part + (p[3] ? ' · ' + p[3] : '')
  }
  return p[4] === 'private'
    ? 'Personal source · ' + (p[3] || 'Undated')
    : typeof p[2] === 'number'
      ? 'Wikipedia · FEVER sentence ' + p[2]
      : 'Editorial summary · ' + p[3]
}
export function read(k, fallback = null) {
  try {
    return JSON.parse(localStorage.getItem('st2:' + k)) ?? fallback
  } catch {
    return fallback
  }
}
export function write(k, data) {
  try {
    localStorage.setItem('st2:' + k, JSON.stringify(data))
    return true
  } catch {
    toast('Storage unavailable. Download a copy to keep your work.')
    return false
  }
}
export function download(name, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
export function diff(a, b) {
  // Preserve the shared prefix and suffix, including edits inside a date.
  let start = 0,
    end = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a[a.length - end - 1] === b[b.length - end - 1])
    end++
  return [a, b].map(
    (t) =>
      esc(t.slice(0, start)) +
      '<mark>' +
      esc(t.slice(start, t.length - end)) +
      '</mark>' +
      esc(t.slice(t.length - end)),
  )
}
export function priority(s, model) {
  const words = (s.toLowerCase().match(/[a-z]+|[0-9]+|[%$?]/g) || []).map((w) =>
    /^\d+$/.test(w) ? '#' : w,
  )
  const features = [
    ...words,
    ...words.slice(1).map((w, i) => words[i] + ' ' + w),
    ...[4, 8, 12, 16, 22, 30, 45].filter((n) => words.length > n).map((n) => 'len>' + n),
  ]
  const counts = new Map()
  for (const t of features) if (Object.hasOwn(model.terms, t)) counts.set(t, (counts.get(t) || 0) + 1)
  let mag = 0,
    sum = 0
  for (const [t, n] of counts) {
    const [idf, weight] = model.terms[t],
      x = (1 + Math.log(n)) * idf
    mag += x * x
    sum += x * weight
  }
  return 1 / (1 + Math.exp(-model.intercept - sum / (Math.sqrt(mag) || 1)))
}
export function sentences(text, model) {
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
  return Array.from(segmenter.segment(text), ({ segment, index }) => ({
    s: segment.trim(),
    index,
    score: priority(segment, model),
  })).filter((r) => r.s)
}
