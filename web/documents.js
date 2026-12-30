import { $, esc, icon, modal, sourceLink, sourceTag } from './common.js'
const maxText = 160000
const maxPassages = 360
const maxSources = 6

export function splitPages(pages) {
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
  const chunks = []
  let total = 0
  for (let i = 0; i < pages.length; i++) {
    const text = pages[i].replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim()
    total += text.length
    if (total > maxText)
      throw Error('This source has more than 160,000 characters. Import a shorter excerpt.')
    let part = ''
    const flush = () => {
      if (part) chunks.push({ page: i + 1, body: part })
      part = ''
    }
    for (const { segment } of segmenter.segment(text)) {
      let sentence = segment.trim()
      if (part.length + sentence.length + 1 > 290) flush()
      while (sentence.length > 400) {
        const cut = sentence.lastIndexOf(' ', 390)
        const end = cut > 150 ? cut : 390
        chunks.push({ page: i + 1, body: sentence.slice(0, end) })
        sentence = sentence.slice(end).trimStart()
      }
      if (sentence) part += (part ? ' ' : '') + sentence
    }
    flush()
    if (chunks.length > maxPassages)
      throw Error('Over 360 passages. Split this document before importing it.')
  }
  if (!chunks.length) throw Error('No readable text found. Scanned pages need OCR before import.')
  return chunks
}
async function readPdf(bytes, progress, signal) {
  const pdf = await import('./runtime/pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc = new URL('./runtime/pdf.worker.min.mjs', import.meta.url).href
  signal.throwIfAborted()
  const task = pdf.getDocument({
    data: bytes,
    isEvalSupported: false,
    enableXfa: false,
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
    maxImageSize: 0,
    stopAtErrors: true,
  })
  const cancel = () => task.destroy().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const doc = await task.promise
    if (doc.numPages > 64) throw Error('This PDF exceeds 64 pages. Import a shorter excerpt.')
    const pages = []
    let size = 0
    for (let n = 1; n <= doc.numPages; n++) {
      signal.throwIfAborted()
      progress(`Extracting page ${n} of ${doc.numPages}…`)
      const page = await doc.getPage(n)
      const { items } = await page.getTextContent()
      const text = items.map((i) => i.str || '').join(' ')
      pages.push(text)
      size += text.length
      page.cleanup()
      if (size > maxText) throw Error('This PDF has more than 160,000 characters.')
    }
    return pages
  } catch (e) {
    if (e.name === 'PasswordException')
      throw Error('This PDF requires a password. Import an unlocked copy.')
    if (e.name === 'InvalidPDFException')
      throw Error('This PDF could not be read. Check that the file is valid.')
    throw e
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!signal.aborted) await task.destroy()
  }
}
export async function fileSource(file, progress, signal) {
  if (!file || !/\.(pdf|txt|md)$/i.test(file.name)) throw Error('Choose a PDF, TXT or Markdown file.')
  if (file.size > 12 * 1024 * 1024) throw Error('Each file must be 12 MB or smaller.')
  if (!file.size) throw Error('This file is empty.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const sha = await crypto.subtle.digest('SHA-256', bytes)
  const digest = Array.from(new Uint8Array(sha), (b) => b.toString(16).padStart(2, '0')).join('')
  const name =
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[_\s]+/g, ' ')
      .slice(0, 100)
      .trim() || 'Document'
  const pdf = /\.pdf$/i.test(file.name)
  const pages = pdf
    ? await readPdf(bytes, progress, signal)
    : [new TextDecoder('utf-8', { fatal: true }).decode(bytes)]
  signal.throwIfAborted()
  return {
    key: digest,
    title: name,
    type: pdf ? 'pdf' : 'text',
    pages: pages.length,
    date: '',
    chunks: splitPages(pages),
  }
}
export function wikiSources(data) {
  const pages = data?.query?.pages
  if (data?.error) throw Error('Wikipedia could not complete this search. Try a different title.')
  if (!Array.isArray(pages)) return []
  return pages
    .slice(0, 5)
    .filter(
      (p) =>
        Number.isSafeInteger(p.lastrevid) &&
        p.lastrevid > 0 &&
        typeof p.extract === 'string' &&
        p.extract.trim() &&
        typeof p.title === 'string',
    )
    .sort((a, b) => a.index - b.index)
    .map(({ lastrevid, title, extract }) => ({
      key: 'wiki-' + lastrevid,
      title: title.slice(0, 160),
      type: 'wiki',
      revision: lastrevid,
      date: '',
      pages: 1,
      chunks: splitPages([extract.slice(0, 20000)]),
    }))
}
export async function wikiSearch(query, signal) {
  const url = new URL('https://en.wikipedia.org/w/api.php')
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrsearch: query,
    gsrlimit: '5',
    gsrnamespace: '0',
    prop: 'extracts|info',
    exintro: '1',
    explaintext: '1',
    exlimit: '5',
    origin: '*',
  })
  const result = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal,
  })
  if (!result.ok) throw Error('Wikipedia temporarily unavailable.')
  return wikiSources(await result.json())
}
export function passages(books, cutoff = '') {
  return books
    .filter((b) => b.enabled && (!cutoff || (b.date && b.date <= cutoff)))
    .flatMap((book) =>
      book.chunks.map((chunk, i) => ({
        id: book.key.slice(0, 16) + '-' + (i + 1),
        p: [
          book.title,
          chunk.body,
          null,
          book.date,
          'collection',
          {
            type: book.type,
            page: chunk.page,
            part: i + 1,
            key: book.key,
            revision: book.revision,
          },
        ],
      })),
    )
}
export function passageContext(hit, custom) {
  const data = hit.p[5]
  const same = custom.filter((c) => c.p[5]?.key === data.key)
  const pos = same.findIndex((c) => c.id === hit.id)
  modal(
    hit.p[0],
    `<p class="small">${esc(sourceTag(hit.p))} ${sourceLink(hit.p)}</p>
    <p class="fingerprint">${data.type === 'wiki' ? 'Wikipedia contributors · <a class="out" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a> · Revision ' + esc(data.revision) : 'File SHA-256 · ' + esc(data.key)}</p>
    ${same
      .slice(Math.max(0, pos - 1), pos + 2)
      .map(
        (c) =>
          `<article class="entry"><span class="label">${esc(sourceTag(c.p))}${c.id === hit.id ? ' · Cited' : ''}</span><p>${c.id === hit.id ? '<mark>' + esc(c.p[1]) + '</mark>' : esc(c.p[1])}</p></article>`,
      )
      .join('')}`,
  )
}
export function collectionPage(books, tab, apply, signal) {
  const html = `<div class="row libraryNav"><a href="#archive">${icon('library')} Search the archive</a><a href="#desk">Back to desk ↗</a></div>
    <div class="sourceTitle"><div class="kicker">Source collection</div>
    <h1>Bring your own evidence.</h1>
    <p class="intro">Build a reading list, then check a claim against just the sources you select.</p></div>
    <div class="sourceLayout">
      <section><div class="tabs sourceTabs">
      <a href="#files" ${tab === 'files' ? 'aria-current="page"' : ''}>${icon('file-text')} Local files</a>
      <a href="#wikipedia" ${tab === 'wikipedia' ? 'aria-current="page"' : ''}>${icon('globe')} Wikipedia</a></div>
      ${
        tab === 'files'
          ? `<div class="dropZone" id="dropZone">
        ${icon('folder-open')}<h2>Drop a document here</h2>
        <p>Text PDFs, Markdown and plain text</p>
        <input type="file" id="pickFile" accept=".pdf,.txt,.md" multiple hidden>
        <button class="btn dark" id="browseFiles">Choose files ${icon('plus')}</button></div>
        <p class="small sourceNote">${icon('lock-keyhole')} Files stay in this browser. Up to 12 MB and 64 pages per file. Image-only scans need OCR.</p>`
          : `<form id="lookup" class="lookup"><label class="label" for="topic">Find an English Wikipedia article</label>
          <div><input id="topic" type="search" maxlength="110" required placeholder="Try a topic or person"><button class="btn red">Search</button></div></form>
        <p class="small">Only this search term goes to Wikipedia when you press Search. The results use introductory text. Each import links to a particular revision. Text by Wikipedia contributors under <a class="out" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</p>
        <div id="wikiResults"></div>`
      }
      <p role="status" id="sourceStatus"></p></section>
      <section class="collectionList"><div class="row"><h2>Selected sources</h2><span class="meta" id="sourceCount"></span></div>
      <div id="books"></div>
      <div class="row collectionFoot"><button class="btn red" id="useCollection">Use selected sources ${icon('chevron-right')}</button>
      <a class="textbtn" href="#desk">Back</a></div>
      <p class="small">This collection lasts until you reload the page. Saved and exported reports include the full extracted text of selected sources.</p></section>
    </div>`
  function bind() {
    const status = $('#sourceStatus'),
      list = $('#books'),
      submit = $('#useCollection')
    const tell = (text) => {
      status.textContent = text
    }
    const count = () => {
      const all = books.filter((b) => b.enabled)
      $('#sourceCount').textContent =
        all.length + ' of ' + books.length + ' · ' + passages(books).length + ' passages'
      submit.disabled = !all.length
    }
    const draw = () => {
      list.innerHTML = books.length
        ? books
            .map(
              (b, i) => `<div class="sourceFile">
        <div class="row"><label><input type="checkbox" data-enable="${i}" ${b.enabled ? 'checked' : ''}>${esc(b.title)}</label>
        <button data-delete="${i}" aria-label="Remove ${esc(b.title)}" class="iconBtn">${icon('trash-2')}</button></div>
        <div class="meta">${b.type === 'pdf' ? b.pages + ' pages · ' : b.type === 'wiki' ? 'Wikipedia · ' : 'Text · '}${b.chunks.length} passages</div>
        <details><summary>Preview and details</summary>
        <p class="fingerprint">${b.type === 'wiki' ? 'Wikipedia contributors · <a class="out" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a> · Revision ' + b.revision : 'File SHA-256 · ' + esc(b.key)}</p>
        ${b.type !== 'wiki' ? `<label>Publication date, if known<input type="date" value="${esc(b.date)}" data-published="${i}"></label>` : ''}
        <div class="previewText" tabindex="0" role="region" aria-label="Extracted text">${b.chunks.map((c, n) => `<p><b>${b.type === 'pdf' ? 'Page ' + c.page : 'Passage ' + (n + 1)}</b> ${esc(c.body)}</p>`).join('')}</div>
        </details></div>`,
            )
            .join('')
        : `<div class="emptyCollection"><h3>No sources yet</h3><p>Choose a document or add a Wikipedia introduction. You can compare up to six sources and 360 passages per collection.</p></div>`
      count()
    }
    const add = (book) => {
      if (books.some((b) => b.key === book.key))
        throw Error('That source is already in your collection.')
      if (
        books.length >= maxSources ||
        books.reduce((n, b) => n + b.chunks.length, 0) + book.chunks.length > maxPassages
      )
        throw Error(
          'A collection holds six sources and 360 passages. Remove a source or import a shorter excerpt.',
        )
      books.push({ ...book, enabled: true })
      draw()
      tell(book.title + ' added.')
    }
    draw()
    list.onchange = (e) => {
      const { enable, published } = e.target.dataset
      if (enable !== undefined) books[+enable].enabled = e.target.checked
      if (published !== undefined) books[+published].date = e.target.value
      count()
    }
    list.onclick = (e) => {
      const remove = e.target.closest('[data-delete]')
      if (remove) {
        const [removed] = books.splice(+remove.dataset.delete, 1)
        const button = $('#wikiResults [data-revision="' + removed.revision + '"]')
        if (button) {
          button.disabled = false
          button.textContent = 'Add introduction'
        }
        draw()
        tell('Source removed.')
      }
    }
    submit.onclick = () => apply()
    if (tab === 'files') {
      const input = $('#pickFile'),
        zone = $('#dropZone'),
        browse = $('#browseFiles')
      let busy = false
      async function importFiles(files) {
        if (busy) return
        busy = browse.disabled = true
        const failures = []
        try {
          for (const file of Array.from(files).slice(0, maxSources)) {
            if (signal.aborted) return
            try {
              tell('Reading ' + file.name + '…')
              const b = await fileSource(file, tell, signal)
              if (signal.aborted) return
              add(b)
            } catch (e) {
              failures.push(file.name + ' · ' + e.message)
            }
          }
          if (files.length > maxSources) failures.push('Choose at most six files at a time.')
          if (failures.length) tell(failures.join(' '))
        } finally {
          input.value = ''
          busy = browse.disabled = false
        }
      }
      browse.onclick = () => input.click()
      input.onchange = () => importFiles(input.files)
      zone.ondragover = (e) => {
        e.preventDefault()
        zone.classList.add('over')
      }
      zone.ondragleave = () => zone.classList.remove('over')
      zone.ondrop = (e) => {
        e.preventDefault()
        zone.classList.remove('over')
        importFiles(e.dataTransfer.files)
      }
    } else {
      const form = $('#lookup'),
        panel = $('#wikiResults')
      let found = []
      form.onsubmit = async (e) => {
        e.preventDefault()
        const query = $('#topic').value.trim()
        if (!query || form.querySelector('button').disabled) return
        panel.replaceChildren()
        form.querySelector('button').disabled = true
        tell('Searching Wikipedia…')
        try {
          found = await wikiSearch(query, AbortSignal.any([signal, AbortSignal.timeout(18000)]))
          if (signal.aborted) return
          tell(found.length ? '' : 'No introductory text found. Try a different search term.')
          panel.innerHTML = found
            .map(
              (b, i) => `<article class="entry"><h3>${esc(b.title)}</h3>
          <p>${esc(b.chunks[0].body.slice(0, 200))}…</p><p class="small"><a class="out" target="_blank" rel="noopener noreferrer" href="https://en.wikipedia.org/w/index.php?oldid=${b.revision}">Wikipedia contributors · revision ${b.revision}</a></p><button class="btn" data-revision="${b.revision}" data-add="${i}" ${books.some((book) => book.key === b.key) ? 'disabled' : ''}>${books.some((book) => book.key === b.key) ? 'Added' : icon('plus') + ' Add introduction'}</button></article>`,
            )
            .join('')
        } catch {
          tell('Wikipedia is unavailable. Check your connection or use a local file.')
        } finally {
          form.querySelector('button').disabled = false
        }
      }
      panel.onclick = (e) => {
        const button = e.target.closest('[data-add]')
        if (button)
          try {
            add(found[+button.dataset.add])
            button.textContent = 'Added'
            button.disabled = true
          } catch (err) {
            tell(err.message)
          }
      }
    }
  }
  return { html, bind }
}
