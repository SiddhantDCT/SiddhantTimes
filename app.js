import { climate } from './climate.js'
import { collectionPage, passages, passageContext } from './documents.js'
import { replaceYear } from './years.js'
import {
  $,
  esc,
  icon,
  act,
  head,
  toast,
  modal,
  json,
  sourceLink,
  sourceTag,
  read,
  write,
  download,
  sentences,
  pct,
} from './common.js'
import { blindReview } from './review.js'
import { art } from './art.js'
import { renderReport } from './report.js'
import { research, explore, filterAudit, inspect, method } from './research.js'
const main = $('#main'),
  dialog = $('#dialog')
const nav = [
  ['desk', 'file-search', 'Fact check'],
  ['archive', 'library', 'Source archive'],
  ['research', 'chart-no-axes-combined', 'Benchmarks'],
  ['saved', 'bookmark', 'Notebook'],
]
const cases = [
  ['Astronomy', 'Mars has two moons.', 'Mars has three moons.', 'Change a number'],
  [
    'Heritage',
    'The Taj Mahal was built in Agra, India.',
    'The Taj Mahal was built in Mumbai, India.',
    'Swap a city',
  ],
  [
    'Spaceflight',
    'The Hubble Space Telescope launched in 1990.',
    'The Hubble Space Telescope never launched.',
    'Reverse a claim',
  ],
  [
    'Lunar missions',
    'Apollo 11 landed on the Moon in 1969.',
    'Apollo 11 landed on the Moon in 1970.',
    'Change a date',
  ],
]
const articleExample =
  'On July 20, 1969, Apollo 11 landed on the Moon. Neil Armstrong and Buzz Aldrin made the landing. Michael Collins stayed in lunar orbit. It was a remarkable day. Mars has three moons.'
const s = {
  mode: 0,
  drafts: [cases[3][1], ''],
  scope: 'all',
  books: [],
  custom: [],
  deep: read('deep', true),
  cutoff: '',
  active: 0,
  graph: false,
}
let view = '',
  worker,
  ongoing,
  fileIndex,
  shortlist,
  marks,
  archivePage = 0
const scopes = {
  all: 'Archive + notes',
  benchmark: 'FEVER archive',
  private: 'My notes only',
  collection: 'Selected documents',
}
function theme(dark) {
  document.documentElement.classList.toggle('night', dark)
  $('#theme').innerHTML = icon(dark ? 'sun' : 'moon')
  $('#theme').title = dark ? 'Light edition' : 'Dark edition'
}
theme(read('night', false))
$('#theme').onclick = () => {
  let dark = !document.documentElement.classList.contains('night')
  theme(dark)
  write('night', dark)
}
$('#date').textContent = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
$('#nav').innerHTML = nav.map(([id, i, t]) => `<a href="#${id}">${icon(i)}${t}</a>`).join('')
function go(page) {
  if (location.hash === '#' + page) route()
  else location.hash = page
}
function bound() {
  return s.mode ? 12000 : 420
}
function desk() {
  return `<section class="hero"><div class="heroText">
 <div class="kicker">Evidence desk</div>
 <h1>Put a claim<br>to the <i>test.</i></h1>
 <p class="intro">Check a statement against a historical archive, inspect the evidence and see what changes the verdict.</p>
 <div class="compose"><div class="row composeTop"><div class="tabs">${['Claim', 'Article'].map((name, i) => `<button data-act="mode" data-id="${i}" aria-pressed="${s.mode === i}">${icon(i ? 'newspaper' : 'quote')}${name}</button>`).join('')}</div>
 <span class="counter" id="counter">${s.drafts[s.mode].length} / ${bound()}</span></div>
 <textarea aria-label="${s.mode ? 'Article' : 'Claim'}" rows="${s.mode ? 6 : 2}" id="input" class="${s.mode ? 'long' : ''}" maxlength="${bound()}" placeholder="${s.mode ? 'Paste an English article to prioritize sentences…' : 'Enter an English statement…'}">${esc(s.drafts[s.mode])}</textarea>
 <div class="actions row">${act('example', 'Try example', 'rotate-ccw')}
 <button class="btn red" data-act="verify" id="verify">${s.mode ? 'Find claims' : 'Check claim'} ${icon(s.mode ? 'scan-text' : 'search')}</button></div></div>
 <div class="statusbar">${act('sources', scopes[s.scope] + (s.scope === 'collection' ? ' (' + s.books.filter((b) => b.enabled).length + ')' : s.scope !== 'benchmark' && s.custom.length ? ' (' + s.custom.length + ' added)' : ''), 'sliders-horizontal')}${act('settings', s.deep ? 'Full reader' : 'Compact reader', 'layers')}</div>
 <div class="quickSources"><a href="#files">${icon('file-text')} Import a document</a><a href="#wikipedia">${icon('globe')} Look up Wikipedia</a></div>
 <p class="privacy">${icon('lock-keyhole')} Runs in this browser · ${s.deep ? '~126' : '~41'} MB on first check</p></div>
 <figure class="cover"><img src="assets/moon.webp" fetchpriority="high" alt="Editorial collage of an astronaut and the Moon" width="1312" height="1199">
 <figcaption><button data-act="case" data-id="3">Fig. 01 &nbsp; Apollo 11 &nbsp; / &nbsp; Test a different year ↗</button></figcaption></figure></section>
 <div class="row sectionTitle"><h2>From the case files</h2><a class="textbtn" href="#audit">Explore the test set ↗</a></div>
 <div class="files">${cases
   .slice(0, 3)
   .map(
     ([topic, q, , type], i) => `<button class="case" data-act="case" data-id="${i}">
 <span class="tag">0${i + 1} &nbsp; / &nbsp; ${topic}</span><div class="row"><h3>${q}</h3>${art(i)}</div>
 <span class="small">${type} ↗</span></button>`,
   )
   .join('')}</div>
 <a class="studyLink" href="#climate"><span class="kicker">Field study</span><span>How well does the reader handle climate claims?</span><b>See the experiment ↗</b></a>
 <section class="challengeStrip"><div><span class="kicker">Blind review</span>
 <h2>Can you catch the reader’s mistakes?</h2><p>We’ll show you three passages. Make your call, then compare it with the model and the annotation.</p></div>
 <a class="btn dark" href="#review/85066">Review a claim ${icon('chevron-right')}</a></section>
 ${s.run ? act('last', 'Reopen last investigation', 'history', 'btn last') : ''}`
}
function settings() {
  modal(
    'Choose a reader',
    `<p>Both models run locally. The larger reader also compares each passage with your claim using a second transformer.</p>
 ${[
   [true, 'Full reader', 'MiniLM + NLI · ~126 MB'],
   [false, 'Compact reader', 'MiniLM · ~41 MB'],
 ]
   .map(
     ([key, name, desc]) =>
       `<button class="option" aria-pressed="${s.deep === key}" data-act="choose" data-id="${+key}"><b>${name}</b><small>${desc}</small></button>`,
   )
   .join('')}
 <p class="small">Choose compact on a limited connection. <a class="out" href="#research">Compare results</a></p>`,
  )
}
function sources() {
  modal(
    'Choose your sources',
    `<select id="scope" aria-label="Source collection">${Object.entries(scopes)
      .map(([k, l]) => `<option value="${k}" ${s.scope === k ? 'selected' : ''}>${l}</option>`)
      .join('')}</select>
 <p class="small">Archive + notes includes historical excerpts, editorial summaries and notes. Selected documents uses only checked files and Wikipedia imports. <a href="#files" class="out">Manage documents ↗</a></p>
 <div class="noteList">${s.custom.map((a, i) => `<div class="row"><span>${esc(a.p[0])} <small>${esc(a.p[4] === 'private' ? a.p[3] : '')}</small></span>${act('delNote', 'Remove', 'x', 'textbtn', i)}</div>`).join('')}</div>
 <fieldset><legend>Add a passage</legend><input id="noteTitle" placeholder="Source title" maxlength="80" aria-label="Source title">
 <textarea id="noteBody" rows="3" maxlength="850" placeholder="Paste an excerpt from a source you trust…" aria-label="Source excerpt"></textarea>
 <label>Published <input type="date" id="noteDate"></label>
 ${act('addNote', 'Add source', 'plus', 'btn')}</fieldset>
 <label>Use evidence published by <input id="cutoff" type="date" value="${s.cutoff}"></label>
 <p class="small">A cutoff uses dated files or notes only. Undated documents and Wikipedia imports are excluded. The archive lacks reliable publication times. Model knowledge itself is not time-limited.</p>
 ${act('apply', 'Done', 'check', 'btn red')}`,
  )
  $('#scope').onchange = (e) => {
    s.scope = e.target.value
    if (!['private', 'collection'].includes(s.scope)) s.cutoff = $('#cutoff').value = ''
  }
  $('#cutoff').onchange = (e) => {
    s.cutoff = e.target.value
    if (s.cutoff && s.scope !== 'collection') s.scope = $('#scope').value = 'private'
  }
}
function currentConfig() {
  return {
    scope: s.scope,
    cutoff: s.cutoff,
    deep: s.deep,
    removed: [],
    custom:
      s.scope === 'collection'
        ? passages(s.books, s.cutoff)
        : s.scope === 'benchmark'
          ? []
          : s.custom.filter((o) => !s.cutoff || (o.p[4] === 'private' && o.p[3] && o.p[3] <= s.cutoff)),
  }
}
async function triage() {
  const doc = s.drafts[1].trim()
  const m = await json('data/triage')
  if (view !== 'desk') return
  shortlist = sentences(doc, m)
  const rank = shortlist
    .map((a, i) => ({ ...a, i }))
    .filter((a) => a.s.length <= 420)
    .sort((a, b) => b.score - a.score)
  marks = new Set(
    rank
      .filter((a) => a.score >= 0.35)
      .slice(0, 5)
      .map((a) => a.i),
  )
  if (!marks.size && rank.length) marks.add(rank[0].i)
  main.innerHTML =
    head(
      'Article review',
      'Which claims should we check?',
      'Select up to eight sentences. The CheckThat! score estimates check-worthiness, never truth.',
    ) +
    `<div class="row pickBar">${act('home', 'Edit article', 'pen-line')}${act('checkArticle', 'Check selected', 'search', 'btn red')}</div>
 <div class="candidateList">${shortlist.map((r, i) => `<button class="option" data-act="mark" data-id="${i}" aria-pressed="${marks.has(i)}" ${r.s.length > 420 ? 'disabled' : ''}><span>${esc(r.s)}</span><small>${r.s.length > 420 ? 'Split this sentence · over 420 characters' : pct(r.score, 0) + ' priority'}</small></button>`).join('')}</div>`
  window.scrollTo(0, 0)
  pickCount()
}
function pickCount() {
  $('[data-act=checkArticle]').textContent = 'Check selected (' + marks.size + ')'
}
function stop() {
  if (ongoing) {
    worker.terminate()
    ongoing = null
    worker = null
  }
}
function run(queries, config = currentConfig(), extra = {}) {
  if (!queries.length || queries.some((q) => !q.trim() || q.length > 420))
    return toast('Enter a claim of 1–420 characters.')
  if (config.scope === 'collection' && !config.custom.length) {
    dialog.close()
    return modal(
      'No matching documents',
      `<p>Select a document within your date range or clear the cutoff.</p><a href="#files" class="out">Manage documents ↗</a>${act('sources', 'Source settings', 'sliders-horizontal', 'btn')}`,
    )
  }
  if (config.scope === 'private' && !config.custom.length) {
    dialog.close()
    return modal(
      'No matching sources',
      `<p>Add at least one personal source within your date range before running this check.</p>${act('sources', 'Edit sources', 'plus', 'btn')}`,
    )
  }
  stop()
  modal(
    extra.omit ? 'Testing evidence sensitivity' : 'Checking the record',
    `<div class="progress"></div><p role="status" id="progress">Preparing the reader…</p><p class="small">Your text stays in this browser. The first run loads the model weights. Large downloads can take a minute.</p>${act('cancel', 'Cancel', 'x', 'btn')}`,
  )
  const start = performance.now()
  function failure(text) {
    stop()
    modal(
      'Reader unavailable',
      `<p>${esc(text)}</p><p class="small">Check the model installation or try the smaller reader. No prediction was made.</p>${config.deep && !extra.omit ? act('retry', 'Try compact', 'layers', 'btn') : ''}`,
    )
    const retry = $('[data-act=retry]')
    if (retry) retry.onclick = () => run(queries, { ...config, deep: false }, extra)
  }
  try {
    worker ??= new Worker('worker.js')
    ongoing = true
    worker.onerror = (e) => {
      e.preventDefault()
      failure(
        'The model worker could not start. Serve the full installation over HTTP in a supported browser.',
      )
    }
    worker.onmessage = ({ data }) => {
      if (data.message) {
        $('#progress').textContent = data.message
        return
      }
      if (data.error) return failure(data.error)
      ongoing = null
      dialog.close()
      if (data.trials) {
        const results = s.run.results.map((r, i) => (i === s.active ? { ...r, trials: data.trials } : r))
        s.run = { ...s.run, results, created: new Date().toISOString() }
        showReport()
        $('#sensitivity').focus()
        return
      }
      const { parent, ...details } = extra
      s.run = {
        results: data.results,
        config,
        created: new Date().toISOString(),
        time: Math.round(performance.now() - start),
        ...details,
      }
      if (parent) {
        s.run.parent = parent
        s.run.parentIndex = s.active
      }
      s.active = extra.pair ? 1 : 0
      s.selected = null
      go('report')
    }
    worker.postMessage({ queries, config, omit: extra.omit })
  } catch (e) {
    failure(e.message)
  }
}
$('.skip').onclick = (e) => {
  e.preventDefault()
  main.focus()
}
dialog.addEventListener('close', () => {
  if (!dialog.open && $('#scope') && $('#input')) main.innerHTML = desk()
})
dialog.addEventListener('cancel', stop)
$('form', dialog).onsubmit = () => stop()
function rerun(options, q) {
  const parent = s.run,
    previous = parent.results[s.active]
  run([q || previous.q], { ...parent.config, ...options }, { previous, parent })
}
function showReport() {
  main.innerHTML = renderReport(s)
}
function shelf() {
  const all = read('shelf', [])
  return (
    head(
      'Local notebook',
      'Saved investigations',
      'Only reports you save appear here. They include the text and personal sources used. This browser profile and other apps on the same web origin can access them.',
    ) +
    (all.length
      ? all
          .map(
            ({ results, created }, i) =>
              `<div class="entry row"><button data-act="open" data-id="${i}"><span class="meta">${esc(new Date(created).toLocaleString())} · ${results.length} claim(s)</span><h3>${esc(results[0].q)}</h3></button>${act('delete', 'Delete', 'trash-2', 'textbtn', i)}</div>`,
          )
          .join('')
      : `<div class="empty">No saved investigations yet. <a href="#desk" class="out">Check a claim</a></div>`)
  )
}
function archive() {
  return (
    head(
      'Reference library',
      'Source archive',
      'Search historical Wikipedia extracts and the editorial collection. Links go to the publisher or the current Wikipedia page.',
    ) +
    `<div class="quickSources"><a href="#files">${icon('file-text')} Add files</a><a href="#wikipedia">${icon('globe')} Search current Wikipedia</a></div><input id="search" type="search" maxlength="100" aria-label="Search archive" placeholder="Search by topic, title or phrase…"><section id="matches"></section>`
  )
}
function find() {
  const words = $('#search').value.toLowerCase().trim().split(/\s+/)
  const rows = fileIndex.filter(({ key }) => words.every((w) => key.includes(w)))
  const max = Math.ceil(rows.length / 12)
  $('#matches').innerHTML =
    `<div class="row pager"><span class="label">${rows.length.toLocaleString('en-US')} passages</span><div class="flex">${archivePage ? act('prev', 'Previous', 'chevron-left') : ''}${archivePage + 1 < max ? act('next', 'Next', 'chevron-right') : ''}</div></div>` +
    rows
      .slice(archivePage * 12, archivePage * 12 + 12)
      .map(
        ({ p, id }) =>
          `<article class="entry"><span class="meta">${esc(sourceTag(p))}</span><h3>${esc(p[0])}</h3><p>${esc(p[1])}</p><div class="flex">${sourceLink(p)}${act('use', 'Use as a source', 'plus', 'textbtn', id)}</div></article>`,
      )
      .join('') +
    (max ? '' : 'No matching passage. Try fewer terms.')
}
function addNote(title, body, date = '', copy) {
  if (s.custom.length >= 12 || !title || !body) {
    modal(
      'Review your sources',
      'Enter a title and passage. You can include up to 12 sources.' +
        act('sources', 'Go back', 'chevron-left'),
    )
    return false
  }
  s.custom.push({
    id: 'note-' + crypto.randomUUID().slice(0, 8),
    p: copy ?? [title, body, null, date, 'private'],
  })
  if (s.scope === 'benchmark') s.scope = 'all'
  if (s.scope === 'collection') s.scope = 'private'
  return true
}
let collectionController
let routeId = 0,
  showSources = false
async function route() {
  collectionController?.abort()
  const id = ++routeId
  stop()
  dialog.close()
  view = location.hash.slice(1) || 'desk'
  const reviewId = view.startsWith('review/') ? view.slice(7) : null
  if (reviewId !== null) view = 'review'
  if (view === 'report' && !s.run) view = 'desk'
  document.querySelectorAll('nav a').forEach((a) => {
    if (
      a.hash ===
      '#' +
        ({
          audit: 'research',
          report: 'desk',
          review: 'research',
          climate: 'research',
          files: 'archive',
          wikipedia: 'archive',
        }[view] || view)
    )
      a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  window.scrollTo(0, 0)
  main.innerHTML = '<p class="empty">Opening section…</p>'
  try {
    if (view === 'report') showReport()
    else if (view === 'files' || view === 'wikipedia') {
      collectionController = new AbortController()
      const page = collectionPage(
        s.books,
        view,
        () => {
          s.scope = 'collection'
          s.cutoff = ''
          go('desk')
        },
        collectionController.signal,
      )
      main.innerHTML = page.html
      page.bind()
    } else if (view === 'archive') {
      const rows = await Promise.all([json('assets/desk'), json('data/passages')])
      if (id !== routeId) return
      fileIndex ??= rows.flat().map((p, id) => ({ id, p, key: (p[0] + ' ' + p[1]).toLowerCase() }))
      main.innerHTML = archive()
      archivePage = 0
      find()
      $('#search').oninput = () => {
        archivePage = 0
        find()
      }
    } else if (view === 'saved') main.innerHTML = shelf()
    else if (view === 'research' || view === 'audit' || view === 'review' || view === 'climate') {
      const page = await (view === 'climate'
        ? climate()
        : view === 'research'
          ? research()
          : view === 'review'
            ? blindReview(reviewId)
            : explore())
      if (id !== routeId) return
      main.innerHTML = page.html
      page.bind()
    } else if (view === 'method') main.innerHTML = method()
    else {
      view = 'desk'
      main.innerHTML = desk()
      if (showSources) {
        showSources = false
        sources()
        return
      }
    }
    main.focus({ preventScroll: true })
  } catch (e) {
    main.innerHTML = `<p class="empty">This section could not load. ${esc(e.message)} <a href="#desk">Return to desk</a></p>`
  }
}
const action = {
  home: () => go('desk'),
  last: () => go('report'),
  mode: (i) => {
    s.mode = i
    main.innerHTML = desk()
    $('#input').focus()
  },
  example: () => {
    s.drafts[s.mode] = s.mode ? articleExample : cases.find((c) => c[1] !== s.drafts[0])[1]
    main.innerHTML = desk()
    $('#input').focus()
  },
  verify: () => {
    const q = s.drafts[s.mode].trim()
    if (!q) {
      $('#input').focus()
      return toast('Enter text to check first.')
    }
    return s.mode ? triage() : run([q])
  },
  case: (i) =>
    run(cases[i].slice(1, 3), { deep: s.deep, scope: 'all', custom: [], removed: [] }, { pair: true }),
  sources,
  settings,
  choose: (i) => {
    s.deep = !!i
    write('deep', s.deep)
    dialog.close()
    go('desk')
  },
  apply: () => {
    if ($('#noteTitle').value || $('#noteBody').value) {
      if (!action.addNote()) return
    }
    dialog.close()
    go('desk')
  },
  addNote: () => {
    if (!addNote($('#noteTitle').value.trim(), $('#noteBody').value.trim(), $('#noteDate').value))
      return false
    sources()
    return true
  },
  delNote: (i) => {
    s.custom.splice(i, 1)
    sources()
  },
  use: (i) => {
    const p = fileIndex[i].p
    if (addNote(p[0], p[1], '', p)) {
      s.scope = 'private'
      s.cutoff = ''
      showSources = true
      go('desk')
    }
  },
  prev: () => {
    archivePage--
    find()
  },
  next: () => {
    archivePage++
    find()
  },
  mark: (i, el) => {
    if (marks.has(i)) marks.delete(i)
    else if (marks.size < 8) marks.add(i)
    else return toast('Select at most eight sentences.')
    el.setAttribute('aria-pressed', marks.has(i))
    pickCount()
  },
  checkArticle: () => {
    const queries = [],
      article = shortlist.map(({ s }, i) => ({ s, query: marks.has(i) ? queries.push(s) - 1 : null }))
    if (!queries.length) return toast('Select a sentence to continue.')
    run(queries, currentConfig(), { article })
  },
  cancel: () => {
    stop()
    dialog.close()
  },
  claim: (i) => {
    s.active = i
    s.selected = null
    showReport()
  },
  hit: (i) => {
    s.selected = i
    showReport()
    $('[data-act=hit][aria-pressed=true]').focus({ preventScroll: true })
  },
  view: (_, el) => {
    s.graph = el.dataset.id === 'graph'
    showReport()
  },
  stress: () => {
    const r = s.run.results[s.active]
    run([r.q], s.run.config, { omit: r.hits.map((h) => h.id) })
  },
  trial: (i) => {
    const parent = s.run,
      previous = parent.results[s.active]
    const { omitted, result } = previous.trials[i]
    const config = { ...parent.config, removed: [...parent.config.removed, omitted] }
    const { trials, ...baseline } = previous
    s.run = {
      results: [result],
      config,
      created: new Date().toISOString(),
      time: null,
      parent,
      parentIndex: s.active,
      previous: baseline,
    }
    s.active = 0
    s.selected = null
    go('report')
  },
  context: (i) => passageContext(s.run.results[s.active].hits[i], s.run.config.custom),
  remove: (i) => rerun({ removed: [...s.run.config.removed, s.run.results[s.active].hits[i].id] }),
  reset: () => rerun({ removed: [] }),
  model: () => rerun({ deep: !s.run.config.deep }),
  backrun: () => {
    s.active = s.run.parentIndex
    s.run = s.run.parent
    s.selected = null
    go('report')
  },
  locate: (i) => {
    action.hit(i)
    $('.sheet').scrollIntoView({ block: 'center' })
  },
  tryYear: (_, el) => {
    const draft = replaceYear(s.run.results[s.active].q, el.dataset.id)
    action.alter()
    $('#changed').value = draft
    $('#changed').select()
  },
  alter: () => {
    modal(
      'Test a change',
      `<p>Change one detail. The collection and model settings stay fixed.</p><textarea maxlength="420" id="changed" aria-label="Revised claim" rows="4">${esc(s.run.results[s.active].q)}</textarea>${act('compare', 'Compare results', 'scale', 'btn red')}`,
    )
    $('#changed').focus()
  },
  compare: () => {
    const q = $('#changed').value.trim()
    if (!q || q === s.run.results[s.active].q) {
      $('#changed').setCustomValidity('Change the claim to compare.')
      $('#changed').reportValidity()
      $('#changed').oninput = (e) => e.target.setCustomValidity('')
      return
    }
    rerun({}, q)
  },
  save: () => {
    if (s.run.config.scope === 'collection') {
      modal(
        'Save the full collection?',
        `<p>The notebook will store all used documents as unencrypted text in this browser. Other apps on this origin could read them.</p>${act('storeReport', 'Save report and text', 'bookmark', 'btn red')}`,
      )
      return
    }
    action.storeReport()
  },
  storeReport: () => {
    dialog.close()
    const { parent, parentIndex, ...report } = s.run
    const list = read('shelf', [])
    if (list.some((a) => a.created === report.created)) return toast('Already in your notebook.')
    if (write('shelf', [report, ...list])) toast('Saved to this browser’s notebook.')
  },
  download: () => {
    const { parent, parentIndex, ...report } = s.run
    download('investigation', {
      version: 2,
      classes: ['Supported', 'Refuted', 'Insufficient evidence'],
      ...report,
    })
  },
  print: () => window.print(),
  open: (i) => {
    s.run = read('shelf')[i]
    s.active = 0
    s.selected = null
    go('report')
  },
  delete: (i) => {
    modal('Delete this report?', act('confirm', 'Delete saved copy', 'trash-2', 'btn red', i))
  },
  confirm: (i) => {
    const list = read('shelf')
    list.splice(i, 1)
    write('shelf', list)
    dialog.close()
    main.innerHTML = shelf()
  },
  inspect,
  filterAudit,
  replay: (_, el) => run([el.dataset.id], { scope: 'benchmark', deep: true, custom: [], removed: [] }),
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]')
  if (!el) return
  try {
    await action[el.dataset.act]?.(Number(el.dataset.id), el)
  } catch (e) {
    toast(e.message)
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'input') {
    s.drafts[s.mode] = e.target.value
    $('#counter').textContent = e.target.value.length + ' / ' + bound()
  }
})
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.id === 'input') $('#verify').click()
})
window.addEventListener('hashchange', route)
if (location.protocol === 'chrome-extension:' && location.hash.startsWith('#selection-')) {
  const key = location.hash.slice(1)
  const text = (await chrome.storage.session.get(key))[key]
  await chrome.storage.session.remove(key)
  history.replaceState(null, '', '#desk')
  if (text) {
    s.mode = Number(text.length > 420)
    s.drafts[s.mode] = text
  }
}
route()
