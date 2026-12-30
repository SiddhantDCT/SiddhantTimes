// Queries and supplied evidence stay on this device. Runtime assets are same-origin.
importScripts('engine.js', 'runtime/ort.wasm.min.js')
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = new URL('runtime/', self.location.href).href
let ranker, model, queryIndex, vocab, desk, deepNet, bpe
const notify = (message) => postMessage({ message })
async function asset(name, json = true) {
  const r = await fetch(name)
  if (!r.ok) throw Error(name + ' was unavailable')
  return json ? r.json() : r.arrayBuffer()
}
async function initialize() {
  if (queryIndex) return
  notify('Loading the search index and local model…')
  const [m, v, w, ps, vs, cases, r] = await Promise.all([
    ort.InferenceSession.create('runtime/minilm.onnx', { executionProviders: ['wasm'] }),
    asset('runtime/vocab.json'),
    asset('data/verifier.json'),
    asset('data/passages.json'),
    asset('data/index.bin', false),
    asset('assets/desk.json'),
    asset('data/ranker.json'),
  ])
  model = m
  vocab = v
  ranker = r
  const idx = new Search(ps, new Int8Array(vs), w)
  const embeddings = await encode(cases.map((p) => [passage(p)]))
  desk = cases.map((p, i) => ({ p, v: embeddings[i], id: 'desk' + i }))
  queryIndex = idx
}
async function loadSecond() {
  if (deepNet) return
  notify('Loading the second reader (83 MB)…')
  const parts = await Promise.all([0, 1, 2, 3, 4].map((i) => asset('runtime/nli-' + i + '.bin', false)))
  const bytes = new Uint8Array(parts.reduce((a, b) => a + b.byteLength, 0))
  let i = 0
  for (const x of parts) {
    bytes.set(new Uint8Array(x), i)
    i += x.byteLength
  }
  bpe = bpeTokenizer(await asset('runtime/bpe.json'))
  deepNet = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })
}
async function encode(rows, deep = false) {
  const data = rows.map(([a, b]) => (deep ? bpe(a, b) : tokenize(a, b, vocab)))
  const m = Math.max(...data.map((x) => x.tokens.length))
  const shape = [rows.length, m],
    ids = new BigInt64Array(m * rows.length),
    mask = new BigInt64Array(ids.length)
  if (deep) ids.fill(1n)
  data.forEach(({ tokens }, i) =>
    tokens.forEach((v, j) => {
      ids[m * i + j] = BigInt(v)
      mask[m * i + j] = 1n
    }),
  )
  const tensor = (x) => new ort.Tensor('int64', x, shape)
  const feeds = { input_ids: tensor(ids), attention_mask: tensor(mask) }
  if (!deep) feeds.token_type_ids = tensor(new BigInt64Array(ids.length))
  const net = deep ? deepNet : model
  const outputs = await net.run(feeds),
    arr = outputs[net.outputNames[0]].data
  const result = data.map(({ tokens, split }, i) => {
    if (deep) return [arr[i * 3 + 1], arr[i * 3], arr[i * 3 + 2]]
    const pool = Array(384).fill(0),
      seq = []
    for (let j = 0; j < tokens.length; j++) {
      const off = (m * i + j) * 384,
        x = arr.subarray(off, off + 384)
      for (let k = 0; k < 384; k++) pool[k] += x[k]
      if (rows[i][1]) seq.push(unit(x))
    }
    const vector = unit(pool)
    return rows[i][1] ? vector.concat(align(seq.slice(1, split - 1), seq.slice(split, -1))) : vector
  })
  for (const x of Object.values(outputs)) x.dispose()
  return result
}
async function verify(q, config, custom) {
  const { deep, scope, removed = [] } = config
  const excluded = new Set(removed)
  const [vec] = await encode([[q]])
  const local = scope === 'private' || scope === 'collection'
  const hits = local ? [] : queryIndex.retrieve(q, vec, excluded)
  const extra = scope === 'benchmark' ? [] : local ? custom : desk.concat(custom)
  for (const item of extra)
    if (!excluded.has(item.id)) hits.push(queryIndex.extra(q, vec, item.p, item.v, item.id))
  hits.sort((a, b) => b.s - a.s)
  const picks = hits.slice(0, 3)
  if (!picks.length || picks[0].s < 0.18)
    return {
      q,
      abstain: true,
      hits: [],
      reason: 'No sufficiently related passage was retrieved.',
      count: hits.length,
    }
  const pairs = picks.map((h) => [passage(h.p), q])
  const cross = await encode(pairs)
  const second = deep ? await encode(pairs, true) : null
  picks.forEach((h, i) => {
    h.logits = queryIndex.classify(q, h, cross[i])
    const [a, b, c] = h.logits
    h.rank = dot([...h.features, a - c, b - c, Math.max(a, b) - c], ranker)
    delete h.features
    if (deep) h.second = second[i]
    h.otherSubject = differentSubject(q, h.p)
    h.stance = softmax(deep ? h.second : h.logits)
  })
  const score = decide(picks, queryIndex.W, deep)
  if (deep) score.compact = decide(picks, queryIndex.W).probability
  const peak = Math.max(...score.probability)
  const citation = picks.reduce((j, h, i) => (h.rank > picks[j].rank ? i : j), 0)
  const lead = picks[citation]
  // Mark numeric conflicts and low relevance for readers without overwriting model scores.
  const a = year(numbers(q)),
    b = year(numbers(lead.p[1]))
  const flags = []
  if (a.size && b.size && missing(a, b).size)
    flags.push('Dates differ. Check whether the years describe the same event.')
  if (picks[0].s < 0.34 || !picks.some((h) => h.bm > 0.08))
    flags.push('Weak source match. The archive may not cover this subject.')
  const related = picks.filter((h) => !h.otherSubject && h.s >= Math.max(0.34, picks[0].s * 0.75))
  if (related.some((h) => h.stance[0] > 0.72) && related.some((h) => h.stance[1] > 0.72))
    flags.push('The retrieved passages point in different directions.')
  if (pieces(q, vocab).length > 85)
    flags.push('Long input. Some source or claim tokens may have been truncated.')
  const predicted = score.probability.indexOf(peak)
  if (predicted !== 2 && lead.stance[1 - predicted] > 0.72)
    flags.push('The selected citation leans against the model prediction.')
  if (picks.length < 3)
    flags.push(
      'Fewer than three passages were available. Scores outside the benchmark setting need review.',
    )
  if (lead.otherSubject) flags.push('The leading passage names a different numbered subject.')
  const abstain =
    lead.otherSubject || peak < 0.6 || flags.some((s) => /^(Weak|The retrieved|The selected)/.test(s))
  return { q, hits: picks, ...score, citation, flags, count: hits.length, abstain }
}
// A set of private vectors can be reused by edits and sensitivity tests in the same tab.
let currentDocuments
async function localVectors(extra, scope) {
  if (!extra.length) {
    currentDocuments = null
    return []
  }
  if (scope !== 'collection') return encode(extra.map((x) => [passage(x.p)]))
  const key = JSON.stringify(extra.map((x) => [x.id, x.p[0], x.p[1]]))
  if (currentDocuments?.key === key) return currentDocuments.vectors
  currentDocuments = null
  const vectors = []
  for (let i = 0; i < extra.length; i += 8) {
    notify('Indexing documents · ' + Math.min(i + 8, extra.length) + ' of ' + extra.length + ' passages')
    vectors.push(...(await encode(extra.slice(i, i + 8).map((x) => [passage(x.p)]))))
  }
  currentDocuments = { key, vectors }
  return vectors
}
self.onmessage = async ({ data }) => {
  try {
    await initialize()
    if (data.config.deep) await loadSecond()
    const extra = data.config.custom || []
    const v = await localVectors(extra, data.config.scope)
    const sources = extra.map((x, i) => ({ ...x, v: v[i] }))
    const results = []
    if (data.omit) {
      // Rerun the full pipeline for each exclusion. Quantization depends on the batch.
      const [claim] = data.queries
      for (const id of data.omit) {
        notify('Testing passage ' + (results.length + 1) + ' of ' + data.omit.length)
        const removed = [...data.config.removed, id]
        const result = await verify(claim, { ...data.config, removed }, sources)
        results.push({ omitted: id, result })
      }
      postMessage({ trials: results })
      return
    }
    for (const q of data.queries) {
      notify('Comparing evidence · Claim ' + (results.length + 1) + ' of ' + data.queries.length)
      results.push(await verify(q, data.config, sources))
    }
    postMessage({ results })
  } catch (e) {
    postMessage({ error: e.message || String(e) })
  }
}
