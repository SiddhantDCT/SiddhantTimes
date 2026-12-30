import { timeline } from './years.js'
import {
  esc,
  icon,
  pct,
  badge,
  act,
  resultLabel,
  sourceLink,
  sourceTag,
  diff,
  maxIndex,
  labels,
} from './common.js'

export function probabilities(p) {
  return p
    .map(
      (v, i) =>
        `<div class="prob tone${i}"><span>${labels[i]}</span><meter min="0" max="1" value="${v}" aria-label="${labels[i]}"></meter><b>${pct(v)}</b></div>`,
    )
    .join('')
}
const num = (x) => x.toFixed(3)
function source(h, r, j) {
  const p = h.p
  const id = typeof h.id === 'number' ? 'W' + h.id : h.id
  const matches = new Set(r.q.toLowerCase().match(/[\p{L}\d]{4,}|\d+/gu) || [])
  const text = p[1]
    .split(/([\p{L}\d]+)/gu)
    .map((w) => (matches.has(w.toLowerCase()) ? '<mark>' + esc(w) + '</mark>' : esc(w)))
    .join('')
  return `<div class="sourceHeader row"><span class="label">${esc(sourceTag(p))}</span>${sourceLink(p)}</div>
 <h2>${esc(p[0])}</h2>${h.otherSubject ? '<p class="flag">Different numbered subject. This passage does not count toward the conflict warning.</p>' : ''}<blockquote>${text}</blockquote>
 <div class="row breakdown"><span class="label">Passage stance</span>${badge(maxIndex(h.stance))}</div>
 <div class="lineStats">${[
   ['BM25', h.bm],
   ['Cosine', h.cos],
   ['Hybrid', h.s],
   ['Rank score', h.rank],
 ]
   .map(([l, v]) => `<span>${l}<b>${num(v)}</b></span>`)
   .join('')}</div>
 <details><summary>How this passage scored</summary>
 <p class="small">The retriever blends 48% normalized BM25 with 52% cosine similarity. A pairwise model ranks the top three as citations. Its scores are relative within this claim.</p>
 <p class="small">${r.citation === j ? 'First choice of the citation ranker. ' : ''}${r.lead === j ? 'Strongest passage for the ' + (h.second ? 'NLI' : 'compact') + ' reader. ' : ''}Highlights show word overlap. They do not measure model attention.</p>
 <p class="label">${h.second ? 'NLI' : 'Compact'} reader · raw pair scores</p>${probabilities(h.stance)}
 <p class="small">Passage scores can disagree with the combined prediction. Check context and the original source.</p>
 </details>
 ${p[4] === 'collection' ? act('context', 'Read surrounding text', 'book-open', 'textbtn', j) : ''}
 <div class="row sourceFoot"><span class="meta">Ref. ${esc(id)}</span>${act('remove', 'Remove &amp; rerun', 'eye-off', 'btn', j)}</div>`
}
function graph(r, n) {
  return `<div class="graph"><div class="graphRoot"><span class="eyebrow">Claim</span><br>${esc(r.q)}</div>
 <svg aria-hidden="true" viewBox="0 0 100 120" preserveAspectRatio="none">${r.hits.map((h, i) => `<path class="tone${maxIndex(h.stance)}" stroke-width="${i === n ? 2.6 : 1.2}" d="M0 60 C62 60 37 ${((i + 0.5) * 120) / r.hits.length} 100 ${((i + 0.5) * 120) / r.hits.length}" />`).join('')}</svg>
 <div>${r.hits.map((h, i) => `<button class="node tone${maxIndex(h.stance)}" aria-pressed="${i === n}" data-act="hit" data-id="${i}"><b>${esc(h.p[0])}</b><small>${labels[maxIndex(h.stance)]}</small></button>`).join('')}</div></div>`
}
function comparison(before, after) {
  const changed = diff(before.q, after.q)
  const same = before.q === after.q
  return `<div class="comparison">${[before, after]
    .map(
      (r, i) => `<div><span class="eyebrow">${i ? 'After' : 'Before'}</span>
 <h3>${same ? esc(r.hits[r.citation]?.p[0] || 'No citation') : changed[i]}</h3>
 ${badge(resultLabel(r))} <small>${r.probability ? pct(Math.max(...r.probability)) : ''}</small>
 <p class="small">${same ? 'Top citation' : esc(r.hits[r.citation]?.p[0] || 'No citation')}</p></div>`,
    )
    .join('')}</div>`
}
export function sensitivity(r, print = false) {
  if (!r.trials) return ''
  const baseline = maxIndex(r.probability)
  const changed = r.trials.filter((t) => resultLabel(t.result) !== resultLabel(r)).length
  const rows = r.trials
    .map(({ omitted, result }, i) => {
      const hit = r.hits.find((h) => h.id === omitted)
      const delta = result.probability
        ? 100 * (result.probability[baseline] - r.probability[baseline])
        : null
      const shift =
        delta === null ? 'No close passage' : (delta > 0 ? '+' : '') + delta.toFixed(1) + ' pp'
      return `<div class="trial"><div><small class="label">Without · Ref. ${esc(omitted)}</small>
    <h3>${esc(hit.p[0])}</h3>${badge(resultLabel(result))}</div>
    <div><strong>${shift}</strong>${print ? '' : act('trial', 'Inspect', 'chevron-right', 'textbtn', i)}</div></div>`
    })
    .join('')
  return `<section class="sensitivity" ${print ? '' : 'id="sensitivity" tabindex="-1"'}>
    <div class="kicker">Evidence sensitivity</div>
    <h2>${changed} of ${r.trials.length} removals changed the verdict</h2>
    <p class="small">Each test removes one passage and searches again. Changes are in percentage points for the original top class, ${labels[baseline].toLowerCase()}. Other passages from the same source can remain.</p>${rows}</section>`
}
export function renderReport(state) {
  const { run, active, selected } = state
  const { results, config, time } = run
  const r = results[active],
    n = selected ?? r.citation
  const choices = r.hits.map((h, i) => ({ h, i })).sort((a, b) => b.h.rank - a.h.rank)
  const page = choices.find((a) => a.i === n)
  const before = run.previous ?? (run.pair ? results[0] : null)
  const prev = before && before !== r ? comparison(before, r) : ''
  return `<div class="toolbar row"><div class="flex">${act('home', 'New check', 'plus')}
 <span class="label">${config.deep ? 'Combined' : 'Compact'} · ${time == null ? 'Removal test' : (time / 1000).toFixed(1) + ' s'} · ${esc(config.scope === 'collection' ? 'Selected documents' : config.scope === 'private' ? 'Personal sources' : config.scope === 'benchmark' ? 'FEVER archive' : 'Archive + notes')}${config.cutoff ? ' · through ' + esc(config.cutoff) : ''}</span></div>
 <div class="flex">${act('save', 'Save', 'bookmark')}${act('download', 'JSON', 'download')}${act('print', 'Print / PDF', 'file-text')}</div></div>
 <div class="printOnly"><h2>The Siddhant Times</h2>Investigation report · ${esc(run.created)}</div>
 ${run.article ? `<details class="articleText"><summary>Read the submitted article</summary><p>${run.article.map((a) => (a.query != null ? `<button data-act="claim" data-id="${a.query}" class="line tone${resultLabel(results[a.query])}">${esc(a.s)}</button>` : esc(a.s))).join(' ')}</p></details>` : ''}
 ${results.length > 1 ? `<div class="switches">${results.map((a, i) => `<button class="switch tone${resultLabel(a)}" data-act="claim" data-id="${i}" aria-pressed="${i === active}"><b>${run.pair ? ['Original', 'Altered'][i] : 'Claim ' + (i + 1)} · ${labels[resultLabel(a)]}</b>${esc(a.q)}</button>`).join('')}</div>` : ''}
 ${prev}
 <div class="analysis"><section>
 <div class="kicker">Investigation · ${active + 1} / ${results.length}</div>
 <h1 class="claimTitle">${esc(r.q)}</h1>
 <div class="verdict">${badge(resultLabel(r))}</div>
 ${
   r.probability
     ? `<div class="dist">${probabilities(r.probability)}</div>
 <p class="small">${r.abstain ? 'Decision withheld. The highest score is below 60% or source checks raised a concern.' : 'Model scores describe agreement with this collection. They cannot establish truth on their own.'}</p>`
     : `<p>${esc(r.reason)}</p>`
 }
 ${(r.flags || []).map((f) => `<p class="flag">${icon('triangle-alert')}${esc(f)}</p>`).join('')}
 <div class="controls">${act('alter', 'Test a change', 'square-pen', 'btn red')}${act('model', config.deep ? 'Try compact' : 'Run full model', 'layers', 'btn')}
 ${config.removed.length ? act('reset', 'Restore passages (' + config.removed.length + ')', 'rotate-ccw', 'btn') : ''}</div>
 ${config.removed.length ? `<p class="small">Excluded · ${config.removed.map(esc).join(', ')}. Other passages from the same publication can still appear.</p>` : ''}
 ${run.parent ? act('backrun', 'Return to previous report', 'history') : ''}
 ${r.hits.length && !r.trials ? act('stress', 'Test each passage', 'flask-conical', 'btn stress') : ''}
 ${sensitivity(r)}
 ${
   r.compact
     ? `<details class="secondOpinion"><summary>Reader comparison · ${maxIndex(r.compact) === maxIndex(r.probability) ? 'Agree' : 'Disagree'}</summary>
 <p class="small">Both readers score the same passages before review rules. The full model includes the compact reader’s features.</p>
 <p class="label">Compact · ${labels[maxIndex(r.compact)]}</p>${probabilities(r.compact)}
 <p class="label">Combined · ${labels[maxIndex(r.probability)]}</p>${probabilities(r.probability)}</details>`
     : ''
 }
 ${timeline(r.q, r.hits)}
 <details class="how"><summary>How to read this result</summary>
 <p>“Insufficient evidence” is a model class or an empty search. “Needs review” is a separate safety threshold. A contradiction in a low-relevance passage can be a mismatch. Inspect the citations before drawing a conclusion.</p>
 <p>Removing a passage repeats retrieval and scoring, allowing a new passage into the top three. This measures sensitivity to one input.</p><a class="out" href="#method">Read the method</a></details>
 </section>
 <section class="evidence">
 <div class="row"><h2>Evidence</h2><span class="meta">${r.count.toLocaleString('en-US')} searched</span></div>
 ${
   r.hits.length
     ? `<div class="tabs"><button data-act="view" data-id="list" aria-pressed="${!state.graph}">${icon('list')} Citations</button><button data-act="view" data-id="graph" aria-pressed="${state.graph}">${icon('network')} Evidence map</button></div>
 ${state.graph ? graph(r, n) : `<div class="hitlist">${choices.map(({ h, i }, k) => `<button class="hit" data-act="hit" data-id="${i}" aria-pressed="${i === n}"><span class="label">0${k + 1}</span><b>${esc(h.p[0])}</b><span class="tone${maxIndex(h.stance)}">${icon(['circle-check', 'circle-x', 'circle-dashed'][maxIndex(h.stance)])}<span class="sr">${labels[maxIndex(h.stance)]}</span></span></button>`).join('')}</div>`}
 <article class="sheet">${source(page.h, r, n)}</article>`
     : `<p class="empty">No close passage. Try a more specific claim or paste a source in a new check.</p>`
 }
 </section></div>
 <section class="printOnly">${results.map((a, i) => `<h2>${i + 1}. ${esc(a.q)}</h2><p>${labels[resultLabel(a)]}</p>${sensitivity(a, true)}${a.hits.map((h) => `<h3>${esc(h.p[0])}</h3><p>${esc(h.p[1])}</p><p>${esc(sourceTag(h.p))} ${sourceLink(h.p)}</p>`).join('')}`).join('')}</section>`
}
