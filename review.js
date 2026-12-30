import {
  $,
  act,
  badge,
  esc,
  head,
  icon,
  json,
  labels,
  maxIndex,
  pct,
  sourceLink,
  toast,
} from './common.js'

const strategies = {
  confidence: 'Lowest score first',
  agreement: 'Reader disagreements first',
  stability: 'Changes after removal first',
}

export function reviewPanel() {
  return `<div class="budget">
    <div><h3>Which cases should a person review?</h3>
    <p>Give each strategy the same review budget. A flagged claim leaves the automatic queue. We count the mistakes still in that queue.</p>
    <label for="budget" class="label">Send to review · <output id="reviewCount"></output></label>
    <input type="range" id="budget" value="25" min="0" max="95" step="1">
    <label for="objective" class="sr">What should count as a mistake?</label>
    <select id="objective"><option value="errors">Wrong verdict</option><option value="joint_errors">Wrong verdict or missed citation</option></select>
    <div id="queues" aria-live="polite"></div></div>
    <div><div id="riskGraph"></div>
    <p class="small">Each line shows the fraction of retained cases with an error. Lower is better. Ties use the model score, then claim ID. Changes after removal refer to the original NLI lead.</p>
    <a class="out" href="data/review.json" download>Download review curves ↓</a></div></div>`
}
export function bindBudget(report) {
  const update = () => {
    const share = Number($('#budget').value),
      key = $('#objective').value
    const retained = 100 - share
    const data = Object.entries(strategies).map(([id, name]) => {
      const policy = report.policies[id]
      const current = policy.curve[retained - 1]
      const line = policy.curve.map((p, i) => [i + 1, (100 * p[key]) / p.retained])
      return { id, name, line, errors: current[key], n: current.retained }
    })
    $('#reviewCount').value = share + '% · ' + (report.n - data[0].n).toLocaleString('en-US') + ' claims'
    $('#queues').innerHTML = `<b>${data[0].n.toLocaleString('en-US')} predictions retained</b>
    ${data.map(({ id, name, n, errors }) => `<div class="queue ${id}"><span>${name}</span><b>${errors} errors · ${pct(errors / n)}</b></div>`).join('')}`
    const top = Math.max(
      40,
      Math.ceil(Math.max(...data.flatMap((d) => d.line.map((p) => p[1]))) / 10) * 10,
    )
    const x = (i) => 38 + i * 3.46,
      y = (v) => 175 - (154 * v) / top
    $('#riskGraph').innerHTML =
      `<svg role="img" aria-label="Retained error rates by percentage of claims kept automatically. Current values are in the adjacent list." viewBox="0 0 410 218">
    ${[0, top / 2, top].map((v) => `<path d="M38 ${y(v)}H384" stroke="var(--rule)"/><text x="0" y="${y(v) + 4}">${v}%</text>`).join('')}
    ${[0, 25, 50, 75, 100].map((v) => `<text text-anchor="middle" x="${x(v)}" y="193">${v}%</text>`).join('')}
    <text x="210" y="214" text-anchor="middle">Predictions retained</text>
    <path d="M${x(retained)} 13V175" stroke="currentColor" stroke-dasharray="3 4"/>
    ${data.map(({ id, line }, i) => `<g class="${id}"><polyline points="${line.map(([a, b]) => x(a) + ',' + y(b)).join(' ')}" stroke="var(--series)" stroke-width="2" stroke-dasharray="${['none', '6 3', '2 3'][i]}" fill="none"/><circle cx="${x(retained)}" cy="${y(line[retained - 1][1])}" r="4" fill="var(--series)" stroke="var(--paper)"/></g>`).join('')}</svg>`
  }
  $('#budget').oninput = $('#objective').onchange = update
  update()
}

const answered = new Map()
export function reviewChoice(rows, mode, avoid, random = Math.random) {
  const options = rows.filter(
    (a) =>
      a[0] !== avoid &&
      !answered.has(a[0]) &&
      (mode === 'all' ||
        (mode === 'disagree' ? maxIndex(a[5]) !== maxIndex(a[8]) : maxIndex(a[8]) !== a[9])),
  )
  if (!options.length) return null
  return options[Math.floor(random() * options.length)][0]
}
let mode = 'all'
export async function blindReview(id) {
  const [rows, docs, ranks] = await Promise.all(
    ['audit', 'passages', 'citations'].map((k) => json('data/' + k)),
  )
  const index = rows.findIndex((a) => String(a[0]) === id)
  if (index < 0)
    return {
      html:
        head('Blind review', 'Claim unavailable.', 'Use the audit to find a recorded claim.') +
        '<a href="#audit">Open the audit</a>',
      bind() {},
    }
  const a = rows[index]
  const expected = a[2],
    model = maxIndex(a[8])
  const source = (i, n) =>
    `<article class="entry"><div class="row"><span class="eyebrow">Passage ${n + 1}</span>${sourceLink(docs[i])}</div><h3>${esc(docs[i][0])}</h3><p>${esc(docs[i][1])}</p></article>`
  const html = `<div class="row toolbar reviewToolbar"><a class="out" href="#audit">← Audit explorer</a>
  <div class="flex">${act('copyPublic', 'Copy challenge link', 'link-2')}<select id="practiceMode" aria-label="Choose the next challenge">${[
    ['all', 'All claims'],
    ['disagree', 'Readers disagree'],
    ['flip', 'Sensitive to removal'],
  ]
    .map(([v, t]) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${t}</option>`)
    .join('')}</select></div></div>
  <div class="analysis exercise"><section><div class="kicker">Blind review · FEVER ${a[0]}</div><h1 class="claimTitle">${esc(a[1])}</h1>
  <p>Read the retrieved passages. How would you label the claim? The model prediction and annotated answer stay hidden until you choose.</p>
  <div id="vote">${labels
    .slice(0, 3)
    .map(
      (l, n) =>
        `<button class="option" type="button" data-guess="${n}">${l} ${icon('chevron-right')}</button>`,
    )
    .join('')}</div>
  <div id="answer" tabindex="-1"></div><p class="small" id="tally"></p>
  <div class="flex">${act('nextReview', 'Next claim', 'chevron-right', 'btn red')}${act('resetReview', 'Reset session', 'rotate-ccw')}</div></section>
  <section><h2>Retrieved evidence</h2><p class="small">The three retrieved sentences may omit the annotated evidence. A wrong answer can reflect retrieval gaps.</p>${ranks[index].map(source).join('')}</section></div>`
  return {
    html,
    bind() {
      const tally = () => {
        const all = [...answered.values()]
        $('#tally').textContent = all.length
          ? `This session · ${all.length} answered · You ${all.filter((r) => r.right).length} correct · Combined reader ${all.filter((r) => r.modelRight).length} correct. This is a practice score on selected cases.`
          : 'Results exist only in this tab.'
      }
      const reveal = (choice, focus) => {
        answered.set(a[0], { choice, right: choice === expected, modelRight: model === expected })
        $('#vote').hidden = true
        const missing = a[3].filter((v) => !ranks[index].includes(v))
        $('#answer').innerHTML =
          `<h2>${choice === expected ? 'You matched the annotation.' : 'The annotation differs.'}</h2>
      <div class="answerRow">Your choice ${badge(choice)}</div><div class="answerRow">Annotation ${badge(expected)}</div>
      <div class="answerRow">Combined reader ${badge(model)}</div>
      <p>The reader gave <b>${pct(Math.max(...a[8]))}</b> to its leading class. ${
        expected === 2
          ? 'The benchmark has no supporting or refuting sentence for this claim.'
          : ranks[index].some((i) => a[3].includes(i))
            ? 'Annotated evidence appears in passage ' +
              ranks[index]
                .map((v, i) => (a[3].includes(v) ? i + 1 : null))
                .filter(Boolean)
                .join(', ') +
              '.'
            : 'None of the three passages match the annotated evidence.'
      }</p>
      ${missing.length ? `<details><summary>See missing annotated evidence</summary>${missing.map(source).join('')}</details>` : ''}
      ${act('replay', 'Rerun locally', 'rotate-ccw', 'textbtn', a[1])}`
        tally()
        if (focus) $('#answer').focus()
      }
      tally()
      if (answered.has(a[0])) reveal(answered.get(a[0]).choice, false)
      $('#vote').onclick = (e) => {
        const button = e.target.closest('[data-guess]')
        if (button && !answered.has(a[0])) reveal(Number(button.dataset.guess), true)
      }
      $('#practiceMode').onchange = (e) => {
        mode = e.target.value
      }
      $('[data-act=resetReview]').onclick = () => {
        answered.clear()
        $('#answer').innerHTML = ''
        $('#vote').hidden = false
        tally()
      }
      $('[data-act=nextReview]').onclick = () => {
        const next = reviewChoice(rows, mode, a[0])
        if (next === null)
          return toast('All cases in this group are done. Reset the session to start again.')
        location.hash = 'review/' + next
      }
      $('[data-act=copyPublic]').onclick = async () => {
        const url = 'https://siddhantdct.github.io/SiddhantTimes/#review/' + a[0]
        try {
          await navigator.clipboard.writeText(url)
          toast('Public challenge link copied.')
        } catch {
          window.prompt('Copy this public challenge URL', url)
        }
      }
    },
  }
}
