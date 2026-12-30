import { $, head, json, pct } from './common.js'

const methods = [
  ['frozen', 'General reader'],
  ['first', 'First-passage NLI'],
  ['text', 'Claim text only'],
  ['adapted', 'Adapted reader'],
]
const classes = ['Supported', 'Refuted', 'Insufficient']
export function measure(rows, index) {
  const cm = Array.from({ length: 3 }, () => [0, 0, 0])
  for (const row of rows) cm[row[2]][row[3 + index]]++
  const n = rows.length
  const recall = [],
    precision = [],
    f1 = []
  let correct = 0
  for (let i = 0; i < 3; i++) {
    const actual = cm[i].reduce((n, v) => n + v, 0)
    const predicted = cm.reduce((n, row) => n + row[i], 0)
    correct += cm[i][i]
    recall.push(cm[i][i] / (actual || 1))
    precision.push(cm[i][i] / (predicted || 1))
    f1.push((2 * cm[i][i]) / (actual + predicted || 1))
  }
  return { cm, recall, precision, f1, macro: f1.reduce((n, v) => n + v, 0) / 3, accuracy: correct / n }
}
function chart(rows) {
  const data = methods.map((_, i) => measure(rows, i))
  const delta = data[3].macro - data[0].macro
  const recovered = rows.filter((r) => r[3] !== r[2] && r[6] === r[2]).length
  const lost = rows.filter((r) => r[3] === r[2] && r[6] !== r[2]).length
  return `<div class="modelBars"><div class="row label"><span>Model</span><span>Macro F1</span></div>
 ${methods
   .map(
     (
       [key, title],
       i,
     ) => `<div class="modelBar ${key}"><div class="row"><span>${title}</span><b>${data[i].macro.toFixed(3)}</b></div>
 <div class="track"><span style="width:${pct(data[i].macro, 3)}"></span></div></div>`,
   )
   .join('')}</div>
 <div class="deltaPanel"><div class="label">Change in macro F1</div><strong>${delta > 0 ? '+' : ''}${delta.toFixed(3)}</strong>
 <p>Across ${rows.length.toLocaleString('en-US')} evaluated claims, adaptation corrected <b>${recovered}</b> mistakes and introduced <b>${lost}</b> new ones.</p></div>`
}
function detailed(rows, model) {
  const a = measure(rows, model)
  return `<div><h3>Where the labels went</h3>
 <div class="scroll" tabindex="0"><table class="climateMatrix"><thead><tr><th>Actual ↓</th>${classes.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead>
 <tbody>${a.cm.map((r, i) => `<tr><th scope="row">${classes[i]}</th>${r.map((n, j) => `<td class="${i === j ? 'diagonal' : ''}">${n}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
 <p class="small">Columns show predictions. Shaded cells count correct calls.</p></div>
 <div><h3>Class performance</h3>
 <div class="scroll" tabindex="0"><table><thead><tr><th>Class</th><th>Precision</th><th>Recall</th><th>F1</th></tr></thead><tbody>
 ${classes.map((c, i) => `<tr><th scope="row">${c}</th><td>${pct(a.precision[i])}</td><td>${pct(a.recall[i])}</td><td>${a.f1[i].toFixed(3)}</td></tr>`).join('')}
 </tbody></table></div><p class="small">Accuracy ${pct(a.accuracy, 2)} · Macro F1 ${a.macro.toFixed(3)}</p></div>`
}
const ablations = [
  ['both', 'Both readers'],
  ['nli', 'NLI features'],
  ['compact', 'Compact features'],
]
export function summarizeRuns(data, key) {
  const predictions = data.repetitions.map((r) => r.models[key])
  const scores = predictions.map((r) => r.macro)
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length
  let correct = 0,
    wrong = 0
  for (const [i, row] of data.audit.entries()) {
    const first = predictions[0].labels[i]
    if (predictions.every((model) => model.labels[i] === first)) {
      if (first === row[2]) correct++
      else wrong++
    }
  }
  return {
    mean,
    low: Math.min(...scores),
    high: Math.max(...scores),
    correct,
    wrong,
    changed: data.n - correct - wrong,
  }
}
function robustness(data) {
  const stats = ablations.map(([key]) => summarizeRuns(data, key))
  const better = data.repetitions.filter((r) => r.models.nli.macro > r.models.both.macro).length
  return `<div class="row studyTools"><h2>Was it a lucky split?</h2><span class="meta">10 repetitions · 5 folds each</span></div>
  <div class="climateGrid"><div>
  <p>We varied which claim groups were held out, repeated the training and removed one reader’s features at a time. Each version kept its retrieval scores. The NLI features alone beat the combined set in ${better} of ${data.repetitions.length} runs.</p>
  <table><thead><tr><th>Features</th><th>Mean F1</th><th>Range</th></tr></thead><tbody>
  ${ablations.map(([, title], i) => `<tr><th scope="row">${title}</th><td>${stats[i].mean.toFixed(3)}</td><td>${stats[i].low.toFixed(3)}–${stats[i].high.toFixed(3)}</td></tr>`).join('')}
  </tbody></table>
  <p class="small">Each score is macro F1 across all 1,381 claims. Repetitions reuse the same benchmark and are correlated.</p>
  <details><summary>See scores for every split</summary><table><thead><tr><th>Seed</th><th>Both</th><th>NLI</th><th>Compact</th></tr></thead><tbody>
  ${data.repetitions.map((r) => `<tr><th scope="row">${r.seed}</th>${ablations.map(([key]) => `<td>${r.models[key].macro.toFixed(4)}</td>`).join('')}</tr>`).join('')}
  </tbody></table></details></div>
  <div class="stability">
  <h3>Does the prediction change?</h3>
  <label class="meta" for="featureSet">Training features</label>
  <select id="featureSet">${ablations.map(([key, title]) => `<option value="${key}">${title}</option>`).join('')}</select>
  <div id="repeatOutcomes" aria-live="polite"></div></div></div>`
}
function outcomes(data) {
  const { correct, wrong, changed } = summarizeRuns(data, $('#featureSet').value)
  const counts = [
    ['Always correct', correct, 'var(--green)'],
    ['Changed at least once', changed, 'var(--muted)'],
    ['Same wrong answer', wrong, 'var(--red)'],
  ]
  $('#repeatOutcomes').innerHTML =
    `<div aria-hidden="true" class="stabilityTrack">${counts.map(([, count, color]) => `<span style="flex:${count};background:${color}"></span>`).join('')}</div>
   ${counts.map(([title, count, color]) => `<div class="row"><span><i style="background:${color}"></i>${title}</span><b>${count} · ${pct(count / data.n)}</b></div>`).join('')}
   <p class="small">The model gave the same incorrect answer for ${wrong} claims across all ten runs. Agreement between runs can hide systematic errors.</p>`
}

export async function climate() {
  const data = await json('data/adaptation')
  const m = data.metrics
  const html =
    `<a class="out researchBack" href="#research">← All benchmarks</a>` +
    head(
      'Field study · CLIMATE-FEVER',
      'When the subject changes.',
      'The general reader struggled on climate claims. We kept both encoders fixed and trained a small classifier on a different mix of examples. Here is how it performed on claims held out from that training.',
    ) +
    `<section class="study">
 <div class="row studyTools"><h2>Compare the readers</h2><label>Evaluation slice
 <select id="climateFold"><option value="-1">All five folds</option>${data.folds.map((f, i) => `<option value="${i}">Fold ${i + 1} · ${f.test} claims</option>`).join('')}</select></label></div>
 <div class="climateGrid" id="transferChart" aria-live="polite"></div>
 <p id="foldDescription"></p>
 <div class="row studyTools"><h2>Inspect the errors</h2><label>Reader
 <select id="climateModel">${methods.map(([, name], i) => `<option value="${i}" ${i === 3 ? 'selected' : ''}>${name}</option>`).join('')}</select></label></div>
 <div class="climateGrid" id="transferDetail" aria-live="polite"></div>
 <div class="climateGrid protocol">
 <section><h2>What changed?</h2><p>The original system was trained for a historical Wikipedia benchmark. For this experiment, each climate claim comes with five passages. The reader retrieves three and produces 18 features. A class-weighted logistic regression layer learns to interpret those features using climate labels.</p>
 <p>The comparison with the general reader measures the effect of access to labeled examples in the new domain. This experimental layer is separate from the reader on the desk.</p></section>
 <section><h2>What could bias the result?</h2>
 <p>We grouped similar claims before splitting the data. In each fold we discarded training claims sharing a normalized evidence sentence with the held-out set. Articles and topics can still overlap. We excluded 154 disputed claims.</p>
 <p>The paired 95% bootstrap interval for the overall change in macro F1 is +${data.delta_ci[0].toFixed(3)} to +${data.delta_ci[1].toFixed(3)}. It resamples claim groups using fixed predictions. It does not measure training variability or accuracy on new news stories.</p></section></div>
 ${robustness(data)}
 <div class="row studyTools"><h2>Calibration</h2><span class="meta">All folds · 10 bins</span></div>
 <p>Expected calibration error measures how far model confidence is from observed accuracy. It fell from ${m.frozen.ece.toFixed(3)} to ${m.adapted.ece.toFixed(3)}. The claim-only baseline scored ${m.text.ece.toFixed(3)} while producing fewer correct labels. Calibration alone cannot tell you which reader is more useful.</p>
 <div class="flex"><a class="out" href="data/adaptation.json" download>Fold results and predictions ↓</a><a class="out" href="https://github.com/SiddhantDCT/SiddhantTimes/blob/main/research/adaptation.py" target="_blank" rel="noopener">Training code ↗</a></div>
 </section>`
  return {
    html,
    bind() {
      $('#featureSet').onchange = () => outcomes(data)
      outcomes(data)
      const refresh = () => {
        const k = Number($('#climateFold').value)
        const rows = k === -1 ? data.audit : data.audit.filter((r) => r[0] === k)
        $('#transferChart').innerHTML = chart(rows)
        $('#transferDetail').innerHTML = detailed(rows, Number($('#climateModel').value))
        const fold = data.folds[k]
        $('#foldDescription').textContent =
          k < 0
            ? `Every claim is evaluated once, in a fold where its label was withheld. The ${data.n.toLocaleString('en-US')} cases form ${data.groups.toLocaleString('en-US')} claim groups.`
            : `Fold ${k + 1} used ${fold.train} training claims, excluded ${fold.purged} for shared evidence and tested on ${fold.test}.`
      }
      $('#climateFold').onchange = $('#climateModel').onchange = refresh
      refresh()
    },
  }
}
