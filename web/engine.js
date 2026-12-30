// Shared deterministic scoring code. No network or test labels here.
const sum = (a) => a.reduce((x, y) => x + y, 0)
const mean = (a) => sum(a) / a.length
const dot = (a, b) => {
  let r = 0
  for (let i = 0; i < a.length; i++) r += a[i] * b[i]
  return r
}
const norm = (v) => Math.max(1e-9, Math.sqrt(dot(v, v)))
const unit = (v) => {
  const n = norm(v)
  return v.map((x) => x / n)
}
const softmax = (x) => {
  const m = Math.max(...x),
    v = x.map((z) => Math.exp(z - m)),
    s = sum(v)
  return v.map((z) => z / s)
}
const linear = (x, w, b) => w.map((row, i) => dot(row, x) + b[i])
const passage = (p) => p[0] + '. ' + p[1]
const words = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\x00-\x7f]/g, '')
    .match(/[a-z0-9]+/g) || []
const numbers = (s) => new Set(s.match(/[0-9]+/g) || [])
const missing = (a, b) => new Set([...a].filter((v) => !b.has(v)))
const share = (a, b) => (a.size - missing(a, b).size) / Math.max(1, a.size)
const grams = (a) => new Set(a.slice(1).map((w, j) => a[j] + ' ' + w))
const year = (s) => new Set([...s].filter((v) => v.length === 4 && +v >= 1000 && +v <= 2100))
const intersects = (a, b) => [...a].some((v) => b.has(v))
function stats(a) {
  const m = mean(a)
  return [m, Math.min(...a), Math.max(...a), Math.sqrt(mean(a.map((x) => (x - m) ** 2)))]
}
function align(a, b) {
  if (!a.length || !b.length) return Array(8).fill(0)
  const z = a.map((x) => b.map((y) => dot(x, y)))
  return [
    ...stats(z.map((r) => Math.max(...r))),
    ...stats(b.map((_, i) => Math.max(...z.map((r) => r[i])))),
  ]
}
class Search {
  constructor(passages, vectors, weights) {
    this.p = passages
    this.W = weights
    this.stop = new Set(weights.stop)
    this.neg = new Set(weights.neg)
    this.F = new Map()
    this.docs = passages.map((p) => {
      const t = this.terms(passage(p)),
        f = new Map()
      for (const w of t) f.set(w, (f.get(w) || 0) + 1)
      for (const w of f.keys()) this.F.set(w, (this.F.get(w) || 0) + 1)
      return { f, n: t.length }
    })
    this.avg = mean(this.docs.map((d) => d.n))
    this.v = vectors
    this.norms = passages.map((_, j) => norm(vectors.subarray(j * 384, (j + 1) * 384)))
  }
  terms(t) {
    return words(t).filter((w) => !this.stop.has(w))
  }
  idf(t) {
    return Math.log((this.p.length + 1) / ((this.F.get(t) || 0) + 0.5))
  }
  lex(q, p) {
    const [title, body] = p,
      all = passageBare(p),
      tq = this.terms(q),
      tp = this.terms(all)
    const a = new Set(tq),
      b = new Set(tp),
      n = numbers(q),
      m = numbers(all),
      y = year(n),
      z = year(m)
    const u = new Set(words(q)),
      v = new Set(words(body)),
      h = new Set(this.terms(title))
    const num = missing(n, m).size > 0,
      negQ = intersects(u, this.neg),
      negB = intersects(v, this.neg)
    return [
      share(a, b),
      share(b, a),
      share(a, new Set(this.terms(body))),
      share(h, a),
      share(a, h),
      share(missing(a, h), b),
      missing(a, b).size,
      a.size,
      b.size,
      !missing(a, b).size,
      !missing(h, a).size,
      share(grams(tq), grams(tp)),
      share(grams(words(q)), grams(words(body))),
      negQ,
      negB,
      negQ !== negB,
      n.size,
      share(n, m),
      num,
      num && !!m.size,
      !!(missing(y, z).size && z.size),
      intersects(y, z),
      missing(u, v).size,
      share(u, v),
      ...['only', 'all', 'never', 'born', 'died'].map((w) => u.has(w)),
    ].map(Number)
  }
  retrieve(q, vec, excluded, onlyLocal = false) {
    const keys = [...new Set(this.terms(q))],
      scale = Math.max(1, sum(keys.map((w) => this.idf(w))))
    const terms = keys.map((w) => [w, this.idf(w)])
    const results = []
    for (let i = 0; i < this.p.length; i++) {
      const p = this.p[i]
      if (excluded.has(i) || onlyLocal || (p[4] && p[4] === 'private')) continue
      const d = this.docs[i]
      const bm =
        sum(
          terms.map(([w, idf]) => {
            const f = d.f.get(w) || 0
            return (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.n) / this.avg))
          }),
        ) / scale
      const cos = dot(this.v.subarray(i * 384, (i + 1) * 384), vec) / this.norms[i]
      results.push({ p, id: i, bm, cos, s: 0.48 * bm + 0.52 * cos })
    }
    return results
  }
  extra(q, vec, p, v, id) {
    const ww = [...new Set(this.terms(q))],
      tokens = this.terms(passage(p))
    const bm =
      sum(
        ww.map((w) => {
          const f = tokens.filter((t) => t === w).length
          return (this.idf(w) * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * tokens.length) / this.avg))
        }),
      ) / Math.max(1, sum(ww.map((w) => this.idf(w))))
    const cos = dot(vec, v)
    return { p, id, bm, cos, s: 0.48 * bm + 0.52 * cos }
  }
  classify(q, hit, cross) {
    const m = this.W
    const x = [...cross, hit.bm, hit.cos, ...this.lex(q, hit.p)].map((v, i) =>
      Math.max(-5, Math.min(5, (v - m.mean[i]) / m.scale[i])),
    )
    hit.features = x.slice(384)
    const scores = m.nets.map((net) =>
      net.reduce(
        (a, [w, b], j) => linear(a, w, b).map((v) => (j === net.length - 1 ? v : Math.max(0, v))),
        x,
      ),
    )
    return [0, 1, 2].map((i) => mean(scores.map((y) => y[i])))
  }
}
const passageBare = (p) => p[0] + ' ' + p[1]
function pool(hits, kind) {
  const ranked = hits
    .map((h, i) => {
      const [s, r, u] = h[kind]
      return { a: s - u, b: r - u, max: Math.max(s, r) - u, i }
    })
    .sort((a, b) => b.max - a.max)
  const lead = ranked[0],
    p = hits[lead.i]
  const features = [
    lead.a,
    lead.b,
    Math.max(...ranked.map((x) => x.a)),
    Math.max(...ranked.map((x) => x.b)),
    ranked[1]?.max ?? -6,
    p.bm,
    p.cos,
    Math.max(...hits.map((x) => x.bm)),
    Math.max(...hits.map((x) => x.cos)),
  ]
  return { features, lead: lead.i }
}
function decide(hits, model, deep = false) {
  const a = pool(hits, 'logits')
  const b = deep ? pool(hits, 'second') : null
  const x = b ? a.features.concat(b.features) : a.features
  const weights = deep ? model.deep : model
  const probability = softmax(linear(x, weights.coef, weights.bias))
  return { probability, lead: b ? b.lead : a.lead }
}
function pieces(text, vocab) {
  const tokens =
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Mn}/gu, '')
      .match(
        /[\p{P}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]|\p{Script=Han}|[^\s\p{P}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e\p{Script=Han}]+/gu,
      ) || []
  const out = []
  for (const token of tokens) {
    let start = 0,
      ids = []
    if (token.length > 100) {
      out.push(100)
      continue
    }
    while (start < token.length) {
      let end = token.length
      while (end > start && !Object.hasOwn(vocab, (start ? '##' : '') + token.slice(start, end))) end--
      if (end === start) {
        ids = [100]
        break
      }
      ids.push(vocab[(start ? '##' : '') + token.slice(start, end)])
      start = end
    }
    out.push(...ids)
  }
  return out
}
function tokenize(a, b, v) {
  const p = pieces(a, v),
    q = b ? pieces(b, v) : []
  while (p.length + q.length > (b ? 125 : 126)) (p.length > q.length ? p : q).pop()
  return { tokens: b ? [101, ...p, 102, ...q, 102] : [101, ...p, 102], split: p.length + 2 }
}
function bpeTokenizer(data) {
  const good = (i) => (i >= 33 && i <= 126) || (i >= 161 && i <= 172) || i >= 174
  let off = 256
  const table = Array.from({ length: 256 }, (_, i) => String.fromCodePoint(good(i) ? i : off++))
  const ranks = new Map(data.model.merges.map((k, i) => [k, i]))
  const encoder = new TextEncoder()
  const split = (s) => {
    const tokens =
      s.match(/'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu) || []
    const ids = []
    for (const t of tokens) {
      let a = Array.from(encoder.encode(t), (i) => table[i])
      while (a.length > 1) {
        let best = Infinity,
          pair
        for (let i = 0; i < a.length - 1; i++) {
          const k = a[i] + ' ' + a[i + 1],
            r = ranks.get(k)
          if (r < best) {
            best = r
            pair = k
          }
        }
        if (!pair) break
        const next = []
        for (let i = 0; i < a.length; i++) {
          if (i + 1 < a.length && a[i] + ' ' + a[i + 1] === pair) next.push(a[i] + a[++i])
          else next.push(a[i])
        }
        a = next
      }
      ids.push(...a.map((s) => data.model.vocab[s] ?? 3))
    }
    return ids
  }
  return (a, b) => {
    const p = split(a),
      q = split(b)
    while (p.length + q.length > 124) (p.length > q.length ? p : q).pop()
    return { tokens: [0, ...p, 2, 2, ...q, 2] }
  }
}

// Distinguish numbered subjects (e.g. different missions in a series).
// A source mentioning both is retained for comparison.
function differentSubject(claim, [title, body]) {
  const ids = (s) =>
    Array.from(s.toLowerCase().matchAll(/\b([a-z]{2,})[ -](\d{1,3})\b/g), (m) => m[1] + ' ' + m[2])
  const topic = ids(title),
    cited = ids(body)
  return ids(claim).some(
    (id) =>
      !topic.includes(id) &&
      !cited.includes(id) &&
      topic.some((t) => t.split(' ')[0] === id.split(' ')[0]),
  )
}
