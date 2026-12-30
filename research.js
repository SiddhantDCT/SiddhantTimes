import { reviewPanel, bindBudget } from './review.js'
import {
  $,
  esc,
  icon,
  act,
  head,
  json,
  sourceLink,
  pct,
  modal,
  maxIndex,
  badge,
  labels,
} from './common.js'
import { probabilities } from './report.js'
const table = (labels, rows) =>
  `<div class="scroll"><table><thead><tr>${labels.map((l) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
const part = (n, title) => `<h2 class="part"><span class="eyebrow">${n}</span> ${title}</h2>`
const metrics = (name, o) => [name, pct(o.accuracy, 2), o.macro.toFixed(3), o.ece.toFixed(3)]
const matrix = (m) =>
  `<div class="matrix"><span>Gold ↓ &nbsp; Predicted →</span><b>Support</b><b>Refute</b><b>Unknown</b>${m.map((row, y) => `<b>${['Support', 'Refute', 'Unknown'][y]}</b>${row.map((n, j) => `<a href="#audit" class="${y === j ? 'correct' : 'incorrect'}" data-cell="${y}${j}" title="Explore these predictions">${n.toLocaleString('en-US')}</a>`).join('')}`).join('')}</div>`
let cell = ''
export async function research() {
  const [r, k, t, rows, transfer, replay, review] = await Promise.all(
    ['report', 'ranking-report', 'triage-report', 'audit', 'transfer', 'replay', 'review'].map((x) =>
      json('data/' + x),
    ),
  )
  const h = k.methods
  const cases = replay.contrasts
  const pass = (a) => a.labels[0] === 0 && a.labels[1] === 1
  const html =
    head(
      'Research · Model evaluation',
      'The record, including the misses.',
      '6,000 English claims from a balanced FEVER subset. The retrieval pool contains 9,891 passages selected from benchmark annotations. Scores below use raw model outputs before review rules.',
    ) +
    `<div class="stats">${[
      ['Combined accuracy', pct(r.deep.accuracy, 2)],
      ['Macro F1', r.deep.macro.toFixed(3)],
      ['Top citation recall', pct(h.reranked.recall, 2)],
      ['Hybrid recall @ 3', pct(k.top3, 2)],
    ]
      .map(([l, v]) => `<div><span class="label">${l}</span><strong>${v}</strong></div>`)
      .join('')}</div>
 <div class="row wrap"><a href="#audit" class="btn red">${icon('file-search')} Inspect all 6,000 predictions</a><a href="data/audit.json" class="out" download>Download raw audit ↓</a><a href="#review/85066" class="textbtn">Try blind review ↗</a></div>
 <div class="columns"><section>${part('01', 'Which reader wins?')}
 ${table(['Method', 'Accuracy', 'Macro F1', 'ECE'], [metrics('Claim only', r.claim_only), metrics('Compact', r.system), metrics('NLI on first passage', r.nli_only), metrics('Combined', r.deep)])}
 <p>Each class has 2,000 test claims. Combined accuracy has a 95% page-cluster bootstrap interval of ${k.accuracy_ci.map((v) => pct(v)).join('–')}. ECE is the weighted absolute gap between confidence and accuracy across ten bins. Lower is better.</p>
 </section><section>${part('02', 'Where does it fail?')}
 ${matrix(r.deep.confusion)}<p>Select any cell to inspect its claims. “Unknown” means insufficient evidence. The combined reader often treats missing evidence as a contradiction.</p></section></div>
 ${part('03', 'Do the citations hold up?')}
 <div class="columns"><div>${table(
   ['Retrieval', 'R@1', 'R@3', 'R@10'],
   Object.entries(r.retrieval).map(([key, x]) => [key, pct(x.r1), pct(x.r3), pct(x.r10)]),
 )}
 <p>Recall counts claims with an annotated sentence in the first K results. This comparison excludes the 2,000 insufficient-evidence cases.</p></div>
 <div>${table(
   ['Top citation rule', 'Recall', 'Joint'],
   Object.entries(h).map(([key, v]) => [
     {
       hybrid: 'Search order',
       nli: 'NLI margin',
       compact: 'Compact margin',
       reranked: 'Pairwise ranker',
     }[key],
     pct(v.recall, 2),
     pct(v.joint, 2),
   ]),
 )}
 <p>Holding predicted labels fixed, the ranker recovers ${k.rescued} citations missed by NLI and loses ${k.lost}. Joint credit requires both the correct label and evidence, or a correct unknown. This is a subset metric, separate from the official FEVER score.</p></div></div>
 <div class="columns"><section>${part('04', 'When should we abstain?')}
 <label for="threshold" class="label">Minimum model score &nbsp; <output id="thresholdValue"></output></label>
 <input type="range" id="threshold" min="0" max="100" value="60"><div id="selective" aria-live="polite"></div>
 <p>Move the threshold to exclude uncertain predictions. This simulation uses saved scores rounded to five decimals. The live reader also checks for source conflicts.</p></section>
 <section>${part('05', 'Remove the lead passage')}
 <div class="bars">${[
   ['Original', r.deep.accuracy],
   ['After removal', r.deep.removal_accuracy],
 ]
   .map(
     ([l, v]) =>
       `<div>${l} <b>${pct(v)}</b><meter value="${v}" max="1" aria-label="${l} accuracy"></meter></div>`,
   )
   .join('')}</div>
 <p>The original experiment removes the NLI reader’s lead and adds the fourth search result. ${pct(r.deep.flips)} of predictions change. This measures sensitivity to a removed passage. In the live reader you can remove any passage.</p></section></div>
 <div class="columns"><section>${part('06', 'Transfer to climate claims')}
 ${table(['CLIMATE-FEVER', 'Accuracy', 'Macro F1', 'ECE'], [metrics('NLI on first passage', transfer.nli), metrics('Compact', transfer.compact), metrics('Combined', transfer.combined)])}
 <p>Frozen models, ${transfer.n} claims, five supplied passages per claim. We excluded ${transfer.excluded} disputed cases. Always predicting the largest class would score ${pct(Math.max(...transfer.counts) / transfer.n)} accuracy. Different class proportions and candidate sets limit comparisons. With supervised climate adaptation, macro F1 reached 0.527 in grouped five-fold evaluation.</p><a class="out" href="#climate">Explore the climate study ↗</a></section>
 <section>${part('07', 'Article prioritization')}
 ${table(['Positive class', 'Precision', 'Recall', 'F1'], [['Check-worthy', pct(t.precision), pct(t.recall), t.f1.toFixed(3)]])}
 <p>TF-IDF logistic regression trained on ${t.train.toLocaleString('en-US')} filtered English CheckThat! examples. The threshold was chosen on ${t.dev} development sentences. On ${t.test} test sentences, labeling every sentence check-worthy would give F1 ${t.all_yes.toFixed(3)}.</p></section></div>
 ${part('08', 'Small changes, different answers')}
 <p class="small">In ${cases.filter(pass).length} of ${cases.length} hand-written pairs, both raw labels follow the intended support → refute change. ${cases.filter((a) => pass(a) && !a.abstain.some(Boolean)).length} pass without a review flag. These are illustrative probes, not a representative benchmark.</p>
 <details><summary>Inspect the paired claims</summary>${table(
   ['Change', 'Original', 'Edit', 'Raw predictions'],
   cases.map((a) => [
     esc(a.type),
     esc(a.a),
     esc(a.b),
     a.labels.map((i) => labels[i] || 'No match').join(' → '),
   ]),
 )}</details>
 <p>Browser replay matched ${replay.labelAgreement}/${replay.n} saved Python labels and ${replay.citationAgreement}/${replay.n} first citations in Chromium ${esc(replay.browser)}. The largest absolute score difference was ${replay.maxDiff.toFixed(3)}. Device, tokenizer and batching differences can change a decision.</p>
 ${part('09', 'The cost of a wrong call')}
 ${reviewPanel()}
 <div class="flex"><a class="out" href="#method">Read the method ↗</a><a class="out" href="data/report.json" download>Evaluation data ↓</a><a class="out" href="data/ranking-report.json" download>Ranking data ↓</a><a class="out" href="data/transfer.json" download>Transfer data ↓</a></div>`
  return {
    html,
    bind() {
      bindBudget(review)
      const slider = $('#threshold')
      slider.oninput = () => {
        const cutoff = +slider.value / 100
        const use = rows.filter((a) => Math.max(...a[8]) >= cutoff)
        const correct = use.filter((a) => a[2] === maxIndex(a[8]))
        $('#thresholdValue').value = pct(cutoff, 0)
        $('#selective').textContent =
          `${use.length.toLocaleString('en-US')} retained · ${pct(use.length / rows.length)} coverage · ${use.length ? pct(correct.length / use.length) : '—'} accuracy`
      }
      slider.oninput()
      document.querySelectorAll('[data-cell]').forEach(
        (a) =>
          (a.onclick = () => {
            cell = a.dataset.cell
          }),
      )
    },
  }
}
let dataset, docs, ranks, offset
export async function explore() {
  ;[dataset, docs, ranks] = await Promise.all(
    ['audit', 'passages', 'citations'].map((k) => json('data/' + k)),
  )
  const html =
    head(
      'Research · Audit explorer',
      'Inspect a prediction.',
      'Each row pairs the combined model’s frozen test output with the annotated label. Select a row to inspect its evidence, then rerun it on your device.',
    ) +
    `<a class="out" href="#research">← Benchmarks</a>
 <div class="auditFilter"><input type="search" id="query" aria-label="Search claims" placeholder="Search claims or ID…" maxlength="100"><select aria-label="Result filter" id="result"><option value="">All predictions</option><option value="error">Errors only</option><option value="confident">Errors at 90% or higher</option><option value="disagree">Readers disagree</option><option value="flip">Changed after removal</option><option value="rescued">Citation recovered</option><option value="lost">Citation lost</option>${cell ? `<option value="${cell}" selected>${labels[+cell[0]]} → ${labels[+cell[1]]}</option>` : ''}</select></div>
 <div id="auditRows"></div>`
  return {
    html,
    bind() {
      cell = ''
      $('#query').oninput = $('#result').onchange = () => filterAudit(0)
      filterAudit(0)
    },
  }
}
export function filterAudit(delta) {
  const f = $('#result').value,
    q = $('#query').value.toLowerCase().trim()
  const subset = dataset
    .map((a, i) => ({ a, i }))
    .filter(({ a, i }) => {
      const p = maxIndex(a[8]),
        orig = a[3].includes(a[7]),
        now = a[3].includes(ranks[i][0])
      return (
        (!q || a[1].toLowerCase().includes(q) || String(a[0]) === q) &&
        (!f ||
          (f === 'confident'
            ? a[2] !== p && Math.max(...a[8]) >= 0.9
            : f === 'disagree'
              ? maxIndex(a[5]) !== p
              : f === 'error'
                ? a[2] !== p
                : f === 'flip'
                  ? p !== a[9]
                  : f === 'rescued'
                    ? !orig && now
                    : f === 'lost'
                      ? orig && !now
                      : f === '' + a[2] + p))
      )
    })
  offset = delta ? offset + delta * 12 : 0
  $('#auditRows').innerHTML =
    `<div class="row pager"><span class="meta">${subset.length ? offset + 1 : 0}–${Math.min(offset + 12, subset.length)} of ${subset.length}</span><div class="flex">${offset ? act('filterAudit', 'Previous', 'chevron-left', 'textbtn', -1) : ''}${offset + 12 < subset.length ? act('filterAudit', 'Next', 'chevron-right', 'textbtn', 1) : ''}</div></div>
 <div class="auditRow label"><span>ID</span><span>Claim</span><span>Gold</span><span>Prediction</span></div>` +
    subset
      .slice(offset, offset + 12)
      .map(
        ({ a, i }) =>
          `<button class="auditRow" data-act="inspect" data-id="${i}"><span class="meta">${a[0]}</span><b>${esc(a[1])}</b><span>${labels[a[2]]}</span>${badge(maxIndex(a[8]))}</button>`,
      )
      .join('')
}
export function inspect(i) {
  const a = dataset[i],
    p = a[8]
  modal(
    'Test claim ' + a[0],
    `<h3>${esc(a[1])}</h3><p>Gold · ${labels[a[2]]}<br>After removing the NLI lead · ${labels[a[9]]}</p>${probabilities(p)}
 ${act('replay', 'Rerun with full reader', 'rotate-ccw', 'btn red', a[1])}
 <a class="out" href="#review/${a[0]}">Open shareable challenge ↗</a>
 <p class="small">Downloads model files on first use. A browser replay can produce a different label. The replay uses only the benchmark archive.</p>
 ${[...new Set([...ranks[i], ...a[3]])].map((id) => `<article class="entry"><b>${esc(docs[id][0])}</b> ${sourceLink(docs[id])}<br><small class="eyebrow">${[a[3].includes(id) ? 'Annotated' : '', ranks[i][0] === id ? 'Top citation' : '', a[7] === id ? 'NLI lead' : ''].filter(Boolean).join(' · ')}</small><p>${esc(docs[id][1])}</p></article>`).join('')}`,
  )
}
export function method() {
  return (
    head(
      'Method &amp; credits',
      'How the desk works',
      'This English research tool compares claims with a limited collection of passages. The archive is fixed. You can add local files or explicitly search Wikipedia for new sources.',
    ) +
    `<div class="prose">
 <h2>01. Prioritize</h2><p>Article mode splits sentences in your browser. A logistic classifier trained on English CLEF CheckThat! 2024 examples ranks them. Split long sentences and replace ambiguous pronouns before testing.</p>
 <h2>02. Retrieve</h2><p>BM25 measures lexical overlap. MiniLM encodes semantic similarity. Their weighted scores select three passages. A pairwise ranking model chooses the first citation independently of the verdict.</p>
 <h2>03. Compare</h2><p>Three small neural classifiers use MiniLM features and word, number and date comparisons. Full mode also runs a frozen cross-encoder for natural language inference. A logistic layer fitted on validation data combines the signals. Inspecting only the top citation may miss a disagreement.</p>
 <h2>04. Challenge</h2><p>Change a name, number or date. Remove a passage and observe whether another takes its place. Scores below 60%, weak matches and strong conflicts trigger review. This guard is separate from the raw <a href="#research">benchmark measurements</a>.</p>
 <h2>05. Review</h2><p>Test each passage repeats retrieval once per exclusion. A changed verdict can come from an added passage, a lost passage, or a review rule. A stable verdict can still be wrong. Blind review shows the archived top three before revealing the answer.</p>
 <h2>Limits and privacy</h2><p>Claims and files stay on this device. Only the search terms you submit in the Wikipedia tab go to Wikipedia. Imported introductions link to a specific revision. PDF extraction may change reading order or miss tables. Check the original page before relying on it. The notebook stores unencrypted data in this browser. Other apps on the same web origin can read it. Use the offline edition for sensitive material. Even a high score can be wrong. Check primary sources, especially on current events or high-stakes topics.</p>
 <h2>Credits</h2><p>FEVER via CopenLU, Wikipedia contributors, CheckThat! and CLIMATE-FEVER. Editorial summaries link to their sources. The astronaut collage is a generated illustration. <a target="_blank" rel="noopener" href="licenses/SOURCES.md">Data, models and licenses ↗</a></p></div>`
  )
}
