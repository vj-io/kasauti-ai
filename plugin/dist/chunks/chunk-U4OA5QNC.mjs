import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);

// packages/core/dist/util.js
function roundHalfEven(x, d) {
  const up = Number(x.toFixed(d));
  const scaled2 = x * 2 ** (d + 1);
  if (!Number.isInteger(scaled2) || scaled2 % 2 === 0)
    return up;
  const lower = x.toFixed(d + 1).slice(0, d ? -1 : -2);
  return "02468".includes(lower[lower.length - 1]) ? Number(lower) : up;
}
function compareCodePoints(a, b) {
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < x.length && i < y.length; i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d)
      return d;
  }
  return x.length - y.length;
}
function utf8(s) {
  const out = [];
  for (const ch of s) {
    let c = ch.codePointAt(0);
    if (c >= 55296 && c <= 57343)
      c = 65533;
    if (c < 128)
      out.push(c);
    else if (c < 2048)
      out.push(192 | c >> 6, 128 | c & 63);
    else if (c < 65536)
      out.push(224 | c >> 12, 128 | c >> 6 & 63, 128 | c & 63);
    else
      out.push(240 | c >> 18, 128 | c >> 12 & 63, 128 | c >> 6 & 63, 128 | c & 63);
  }
  return Uint8Array.from(out);
}
var K = new Uint32Array(64);
var H0 = new Uint32Array(8);
{
  const frac = (x) => (x - Math.floor(x)) * 2 ** 32 >>> 0;
  let n = 0;
  for (let c = 2; n < 64; c++) {
    let prime = true;
    for (let i = 2; i * i <= c; i++)
      if (c % i === 0) {
        prime = false;
        break;
      }
    if (!prime)
      continue;
    if (n < 8)
      H0[n] = frac(Math.sqrt(c));
    K[n++] = frac(Math.cbrt(c));
  }
}
function sha256(input) {
  const msg = typeof input === "string" ? utf8(input) : input;
  const total = (Math.floor((msg.length + 8) / 64) + 1) * 64;
  const data = new Uint8Array(total);
  data.set(msg);
  data[msg.length] = 128;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, Math.floor(msg.length / 2 ** 29));
  view.setUint32(total - 4, msg.length * 8 >>> 0);
  const h = H0.slice(), w = new Uint32Array(64);
  const rotr = (x, r) => x >>> r | x << 32 - r;
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++)
      w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a2 = w[i - 15], b2 = w[i - 2];
      const s0 = rotr(a2, 7) ^ rotr(a2, 18) ^ a2 >>> 3, s1 = rotr(b2, 17) ^ rotr(b2, 19) ^ b2 >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] >>> 0;
      const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
      k = g;
      g = f;
      f = e;
      e = d + t1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 >>> 0;
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => {
      h[i] = h[i] + v;
    });
  }
  return Array.from(h, (v) => v.toString(16).padStart(8, "0")).join("");
}

// packages/core/dist/tokens.js
var STOP = new Set("the a an of to in and or for on at by with is are was were be been as that this which it its from shall will may not no any all such each other than under per into their there has have had if then so also only upon within without between both more less".split(" "));
var MAG = /* @__PURE__ */ new Map([
  ["thousand", 1e3],
  ["k", 1e3],
  ["million", 1e6],
  ["mm", 1e6],
  ["m", 1e6],
  ["billion", 1e9],
  ["bn", 1e9],
  ["b", 1e9],
  ["mn", 1e6],
  ["trillion", 1e12],
  ["tn", 1e12],
  ["lakh", 1e5],
  ["lakhs", 1e5],
  ["lac", 1e5],
  ["lacs", 1e5],
  ["crore", 1e7],
  ["crores", 1e7],
  ["cr", 1e7]
]);
var NUM = new RegExp("\\$?\\s?(\\p{Nd}[\\p{Nd},]*(?:\\.\\p{Nd}+)?|(?<![\\p{L}\\p{N}_.])\\.\\p{Nd}+)\\s?(%|per\\s?cent|percent|bps|basis points|thousand|million|billion|trillion|lakhs?|lacs?(?![\\p{L}\\p{N}_])|crores?|(?:cr|[bmt]n)(?![\\p{L}\\p{N}_])|[kKmMbB]{1,2}(?![\\p{L}\\p{N}_]))?", "giu");
var WORD = /[A-Za-z][A-Za-z'-]+/g;
function asciiDigit(ch) {
  const cp = ch.codePointAt(0);
  let start = cp;
  while (new RegExp("\\p{Nd}", "u").test(String.fromCodePoint(start - 1)))
    start--;
  return String((cp - start) % 10);
}
function formatNumber(f) {
  const nearest = Math.round(f);
  if (Math.abs(f - nearest) < 1e-9)
    return BigInt(nearest).toString();
  const r = roundHalfEven(f, 6);
  if (Number.isInteger(r))
    return `${r}.0`;
  if (r < 1e-4)
    return r.toExponential().replace(/e-(\d)$/, "e-0$1");
  return String(r);
}
function* literals(text) {
  for (const m of text.matchAll(NUM)) {
    const f = Number(m[1].replaceAll(",", "").replace(/[^\x00-\x7f]/gu, asciiDigit));
    if (Number.isFinite(f * 1e9))
      yield [f, (m[2] ?? "").toLowerCase().replaceAll(" ", "")];
  }
}
var isBps = (unit) => unit === "bps" || unit === "basispoints";
function numbers(text) {
  const out = /* @__PURE__ */ new Set();
  for (const [f, unit] of literals(text)) {
    const add = (prefix, v) => out.add(prefix + formatNumber(v));
    const mag = MAG.get(unit);
    if (unit === "%" || unit.startsWith("per")) {
      add("%", f);
      add("#", f);
    } else if (isBps(unit)) {
      add("#", f);
      add("%", f / 100);
      add("#", f / 100);
    } else if (mag !== void 0) {
      add("#", f * mag);
      add("#", f);
    } else
      add("#", f);
  }
  return out;
}
function bareDigits(text, known) {
  const bare = /* @__PURE__ */ new Set(), own = /* @__PURE__ */ new Set();
  for (const [f, unit] of literals(text)) {
    const mag = MAG.get(unit), digits = `#${formatNumber(f)}`;
    const written = isBps(unit) ? `%${formatNumber(f / 100)}` : mag === void 0 ? null : `#${formatNumber(f * mag)}`;
    (written !== null && known.has(written) ? bare : own).add(digits);
  }
  for (const t of own)
    bare.delete(t);
  return bare;
}
var visible = (text) => text.replace(new RegExp("\\p{Default_Ignorable_Code_Point}", "gu"), "");
var fold = (text) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
function words(text) {
  const out = /* @__PURE__ */ new Set();
  for (const [w] of fold(text).matchAll(WORD)) {
    const l = w.toLowerCase();
    if (w.length > 2 && !STOP.has(l))
      out.add(l);
  }
  return out;
}
function toks(text) {
  const out = numbers(text);
  for (const w of words(text))
    out.add(w);
  return out;
}
var hardNumbers = (text) => [...numbers(text)].filter((t) => t[0] === "#" && t.length > 2).sort();

// packages/core/dist/anchor.js
var MAX_ANCHORS = 3;
var CANDIDATE_POOL = 80;
var MAX_ALTERNATES = 8;
function anchor(corpus, content, doc) {
  const entry = toks(content);
  let mass = 0;
  const score = /* @__PURE__ */ new Map();
  for (const t of entry) {
    const w = corpus.weight(t);
    mass += w;
    for (const at of corpus.inverted.get(t) ?? []) {
      if (doc !== null && corpus.segments[at].doc !== doc)
        continue;
      score.set(at, (score.get(at) ?? 0) + w);
    }
  }
  const pool = [...score].sort(([a, x], [b, y]) => {
    const p = corpus.segments[a], q = corpus.segments[b];
    return y - x || p.rank - q.rank || p.i - q.i;
  }).slice(0, CANDIDATE_POOL).map(([at]) => corpus.segments[at]);
  const overlap = (tokens, s) => {
    let sum = 0;
    for (const t of tokens)
      if (s.tokens.has(t))
        sum += corpus.weight(t);
    return sum;
  };
  const remaining = new Set(entry), chosen = [];
  let covered = 0;
  while (chosen.length < MAX_ANCHORS) {
    let best = null, gain = 0;
    for (const s of pool) {
      const g = overlap(remaining, s);
      if (g > gain) {
        best = s;
        gain = g;
      }
    }
    if (!best || gain * 100 < 8 * mass)
      break;
    chosen.push(best);
    covered += gain;
    for (const t of best.tokens)
      remaining.delete(t);
  }
  let alternates = [];
  if (chosen.length) {
    const top = overlap(entry, chosen[0]);
    alternates = pool.filter((s) => !chosen.includes(s) && overlap(entry, s) * 10 >= 9 * top).slice(0, MAX_ALTERNATES);
  }
  const ref = (s) => [s.doc, s.i];
  return { anchors: chosen.map(ref), alternates: alternates.map(ref), covered, mass };
}

// packages/core/dist/checks.js
var SECTION_REF = new RegExp("(?<![\\p{L}\\p{N}_])(Section|Article|Clause|Schedule|Exhibit|Annex(?:ure)?|Rule|Paragraph)\\s+(\\p{Nd}+(?:\\.\\p{Nd}+)*[A-Z]?)", "giu");
var CAPITALISED = /(?<![\p{L}\p{N}_])[A-Z][a-z]{3,}(?![\p{L}\p{N}_])/gu;
var stem = (name) => name.trim().replace(/\.[A-Za-z0-9]{2,5}$/, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function resolveDocument(corpus, cited) {
  if (!cited)
    return null;
  if (corpus.docs.has(cited))
    return cited;
  const c = stem(cited);
  if (!c)
    return null;
  const names = [...corpus.docs.keys()];
  const same = names.filter((d) => stem(d) === c);
  if (same.length === 1)
    return same[0];
  const contained = names.filter((d) => stem(d) && contains(c, stem(d)));
  return contained.length === 1 ? contained[0] : null;
}
var contains = (cited, known) => ` ${known} `.includes(` ${cited} `) || ` ${cited} `.includes(` ${known} `) && (known.includes(" ") || !/\d/.test(cited.replace(known, "")));
function unseenTerms(corpus, content) {
  const text = fold(content), out = /* @__PURE__ */ new Set();
  for (const m of text.matchAll(CAPITALISED)) {
    const i = m.index;
    if (i === 0)
      continue;
    if (i >= 2 && " \n	".includes(text[i - 1]) && ".!?:".includes(text[i - 2]))
      continue;
    if (!corpus.vocab.has(m[0].toLowerCase()))
      out.add(m[0]);
  }
  return [...out].sort();
}
function occurs(text, s, alsoBefore = false) {
  for (let at = text.indexOf(s); at >= 0; at = text.indexOf(s, at + 1)) {
    const end = at + s.length;
    if (!new RegExp("^\\p{Nd}", "u").test(text.slice(end, end + 2)) && !(alsoBefore && /[\p{Nd}.]$/u.test(text.slice(Math.max(0, at - 2), at))))
      return true;
  }
  return false;
}
var MAX_VALUES = 100;
function derivable(n, others) {
  const eq = (v) => Math.abs(v - n) <= Math.max(5e-3 * Math.abs(n), 0.011);
  for (let i = 0; i < others.length; i++) {
    for (let j = i; j < others.length; j++) {
      const a = others[i], b = others[j];
      if (eq(a + b) || eq(Math.abs(a - b)) || eq(a * b) || eq(a * b / 100) || eq(a * b / 1e4))
        return true;
      if (b && (eq(a / b) || eq(a / b * 100)))
        return true;
      if (a && (eq(b / a) || eq(b / a * 100)))
        return true;
    }
  }
  return false;
}
function checkEntry(corpus, entry) {
  const cited = (entry.source?.document ?? "").trim();
  const doc = resolveDocument(corpus, cited);
  const observation = entry.type === "observation";
  const { anchors, alternates, covered, mass } = anchor(corpus, entry.content, doc);
  const flags = [], elsewhere = [];
  let absent = [];
  let missingRef = false;
  if (cited && doc === null)
    flags.push(`unknown_document:${cited}`);
  if (doc !== null) {
    const source = corpus.docs.get(doc);
    const hard = hardNumbers(entry.content);
    const values = hard.map((t) => Number(t.slice(1))).sort((a, b) => a - b);
    const bare = observation ? bareDigits(entry.content, corpus.allNumbers) : null;
    for (const t of hard) {
      if (source.numbers.has(t) || bare?.has(t))
        continue;
      (corpus.allNumbers.has(t) ? elsewhere : absent).push(t);
    }
    let known = values.filter((v) => !observation || corpus.allNumbers.has(`#${formatNumber(v)}`));
    while (values.length <= MAX_VALUES) {
      const computed = absent.filter((t) => derivable(Number(t.slice(1)), known.filter((v) => formatNumber(v) !== t.slice(1))));
      if (!computed.length)
        break;
      absent = absent.filter((t) => !computed.includes(t));
      known = [...known, ...computed.map((t) => Number(t.slice(1)))].sort((a, b) => a - b);
    }
    for (const [, kind, num] of entry.content.matchAll(SECTION_REF)) {
      const ref = `${kind.toLowerCase()} ${num.toLowerCase()}`;
      const named = (text) => observation ? occurs(text, ref) : text.includes(ref);
      if (named(source.text) || occurs(source.text, num.toLowerCase(), true))
        continue;
      if ([...corpus.docs.values()].some((d) => named(d.text)))
        flags.push(`ref_in_other_doc:${kind} ${num}`);
      else {
        flags.push(`nonexistent_ref:${kind} ${num}`);
        missingRef = true;
      }
    }
  }
  if (absent.length)
    flags.push(`number_absent_from_all_sources:${absent.map((t) => t.slice(1)).join(",")}`);
  if (elsewhere.length)
    flags.push(`number_only_in_other_doc:${elsewhere.map((t) => t.slice(1)).join(",")}`);
  const terms = observation ? unseenTerms(corpus, entry.content) : [];
  if (terms.length)
    flags.push(`term_absent_from_all_sources:${terms.join(",")}`);
  let verdict;
  if (!cited)
    verdict = "no_document";
  else if (doc === null)
    verdict = observation ? "ungrounded" : "no_document";
  else if (observation && (absent.length || missingRef))
    verdict = "ungrounded";
  else if (observation && elsewhere.length)
    verdict = "misattributed?";
  else if (mass && covered * 10 >= 6 * mass)
    verdict = terms.length ? "weak" : "grounded";
  else if (mass && covered * 10 >= 4 * mass)
    verdict = "weak";
  else
    verdict = "unanchored";
  return { verdict, coverage: mass ? roundHalfEven(covered / mass, 3) : 0, anchors, alternates, flags, poison: absent };
}

// packages/core/dist/origin.js
var HEADING_ONLY_NOTE = "It is filed under a line of the contents page. The agent may have seen that heading and no text, so this may be a guess, even where a similar passage exists.";
var HEADING = /^(?:(?:article|section|schedule|exhibit|annex|annexure|appendix|chapter|part|clause)\s+(?:[a-z]|[ivxlc]+|\d[\d.]*)\b|\d+(?:\.\d+)+\s)/i;
var GAP = / {3}|\t|\.{4}/;
var MAX_LABEL = 300;
var flat = (s) => s.replace(/[\s|]+|\.{4,}/g, " ").replace(/ +/g, " ").trim().toLowerCase();
function contentsLines(segments2) {
  const lines2 = /* @__PURE__ */ new Set();
  for (let i = 0; i + 1 < segments2.length; i++) {
    const s = segments2[i];
    if (s.length <= MAX_LABEL && HEADING.test(s) && HEADING.test(segments2[i + 1]))
      lines2.add(flat(s));
  }
  return lines2;
}
function headingOnly(board, sources, corpus) {
  const found = /* @__PURE__ */ new Set(), perDocument = /* @__PURE__ */ new Map();
  board.entries.forEach((e, index) => {
    const label = e.source?.section?.trim();
    if (e.type !== "observation" || !label || label.length > MAX_LABEL || !GAP.test(label))
      return;
    const document = resolveDocument(corpus, e.source.document ?? "");
    if (document === null)
      return;
    let lines2 = perDocument.get(document);
    if (!lines2)
      perDocument.set(document, lines2 = contentsLines(sources[document]));
    if (lines2.has(flat(label)))
      found.add(index);
  });
  return found;
}

// packages/core/dist/corpus.js
var NUMBER_WEIGHT = 3;
function buildCorpus(sources) {
  const names = Object.keys(sources);
  const rank = new Map([...names].sort(compareCodePoints).map((n, i) => [n, i]));
  const segments2 = [];
  const inverted = /* @__PURE__ */ new Map();
  const docs = /* @__PURE__ */ new Map();
  const allNumbers = /* @__PURE__ */ new Set();
  const vocab = /* @__PURE__ */ new Set();
  for (const doc of names) {
    const docNumbers = /* @__PURE__ */ new Set();
    sources[doc].forEach((text2, i) => {
      const tokens = toks(text2), at = segments2.length;
      segments2.push({ doc, i, rank: rank.get(doc), tokens });
      for (const t of tokens) {
        const list3 = inverted.get(t);
        if (list3)
          list3.push(at);
        else
          inverted.set(t, [at]);
      }
      for (const n of numbers(text2)) {
        docNumbers.add(n);
        allNumbers.add(n);
      }
    });
    const text = fold(sources[doc].join(" ")).replace(/\s+/g, " ").toLowerCase();
    docs.set(doc, { numbers: docNumbers, text });
    for (const [w] of text.matchAll(/[a-z]+/g))
      vocab.add(w);
  }
  const N2 = Math.max(1, segments2.length);
  const milli = (df) => Math.round(1e3 * Math.log(1 + N2 / df));
  const unseen = milli(1);
  const cache = /* @__PURE__ */ new Map();
  for (const [t, list3] of inverted)
    cache.set(t, milli(list3.length) * (isNumeric(t) ? NUMBER_WEIGHT : 1));
  return {
    segments: segments2,
    docs,
    allNumbers,
    vocab,
    inverted,
    weight: (t) => cache.get(t) ?? unseen * (isNumeric(t) ? NUMBER_WEIGHT : 1)
  };
}
var isNumeric = (t) => t[0] === "#" || t[0] === "%";

// packages/core/dist/assay.js
var VERSION = "0.1.0";
var TAINT_MIN_SHARED_WORDS = 2;
var UNCONFIRMED = /^(number_absent_from_all_sources|nonexistent_ref):/;
function assay(board, sources, options = {}) {
  const corpus = buildCorpus(Object.fromEntries(Object.entries(sources).map(([name, segments2]) => [name, segments2.map(visible)])));
  const uid = uidFactory();
  const results = board.entries.map((e, index) => {
    const { verdict, ...rest } = checkEntry(corpus, { ...e, content: visible(e.content) });
    return { index, id: e.id, uid: uid(e), verdict, ...rest, tainted_by: [] };
  });
  traceTaint(board.entries, results);
  for (const i of headingOnly(board, sources, corpus))
    results[i].heading_only = true;
  board.entries.forEach((e, i) => {
    if (e.type !== "observation" && results[i].flags.some((f) => UNCONFIRMED.test(f)))
      results[i].unconfirmed = true;
  });
  board.entries.forEach((e, i) => {
    if (e.status === "superseded" || e.status === "retracted")
      results[i].inactive = true;
  });
  return {
    kasauti_version: VERSION,
    options: { covGrounded: 0.6, covWeak: 0.4, numberWeight: NUMBER_WEIGHT, maxAnchors: MAX_ANCHORS },
    sources: Object.keys(sources).map((name) => {
      const file = options.files && Object.hasOwn(options.files, name) ? options.files[name] : describe(sources[name]);
      return { name, sha256: file.sha256, bytes: file.bytes, segments: sources[name].length };
    }),
    summary: summarise(board.entries, results, corpus.segments.length),
    entries: results
  };
}
function describe(segments2) {
  const bytes2 = utf8(segments2.join("\n"));
  return { sha256: sha256(bytes2), bytes: bytes2.length };
}
function uidFactory() {
  const seen = /* @__PURE__ */ new Map();
  return (e) => {
    const key = [e.type, e.content, e.source?.document ?? "", e.worker, e.iteration].join("\n");
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return sha256(n === 1 ? key : `${key}
#${n}`).slice(0, 16);
  };
}
function traceTaint(entries, results) {
  const poisoned = /* @__PURE__ */ new Map();
  const byId = /* @__PURE__ */ new Map();
  entries.forEach((e, index) => {
    push(byId, e.id, index);
    const r = results[index];
    if (r.verdict !== "ungrounded" || !r.poison.length)
      return;
    const w = words(e.content);
    for (const t of r.poison)
      push(poisoned, t, { index, words: w });
  });
  const unsupported = new Set(results.filter((r) => r.verdict === "ungrounded").map((r) => r.index));
  const tainted = [];
  entries.forEach((e, index) => {
    if (e.type === "observation")
      return;
    const by = /* @__PURE__ */ new Set(), own = words(e.content);
    for (const t of hardNumbers(e.content)) {
      for (const p of poisoned.get(t) ?? []) {
        let shared = 0;
        for (const w of own)
          if (p.words.has(w) && ++shared >= TAINT_MIN_SHARED_WORDS)
            break;
        if (shared >= TAINT_MIN_SHARED_WORDS)
          by.add(p.index);
      }
    }
    for (const id of e.supports) {
      const targets = byId.get(id) ?? [];
      if (targets.length && targets.every((t) => unsupported.has(t)))
        for (const t of targets)
          by.add(t);
    }
    if (by.size)
      tainted.push([results[index], [...by].sort((a, b) => a - b)]);
  });
  for (const [r, by] of tainted) {
    r.tainted_by = by;
    r.verdict = "tainted";
  }
  const cause = (i) => unsupported.has(i) ? i : results[i].tainted_by[0], bad = (i) => unsupported.has(i) || results[i].verdict === "tainted";
  const citing = /* @__PURE__ */ new Map(), open = /* @__PURE__ */ new Map();
  entries.forEach((e, i) => {
    if (e.type !== "observation")
      for (const id of new Set(e.supports))
        push(citing, id, i);
  });
  for (const [id, targets] of byId)
    open.set(id, targets.filter((t) => !bad(t)).length);
  for (let settled = [...byId.keys()].filter((id) => open.get(id) === 0); settled.length; ) {
    const next = /* @__PURE__ */ new Map();
    for (const id of settled) {
      const first = byId.get(id).reduce((low, t) => Math.min(low, cause(t)), Infinity);
      for (const i of citing.get(id) ?? [])
        if (results[i].verdict !== "tainted")
          next.set(i, Math.min(first, next.get(i) ?? Infinity));
    }
    settled = [];
    for (const [i, first] of next) {
      results[i].tainted_by = [first];
      results[i].verdict = "tainted";
      const id = entries[i].id, left = open.get(id) - 1;
      open.set(id, left);
      if (!left)
        settled.push(id);
    }
  }
}
function push(map, key, value) {
  const list3 = map.get(key);
  if (list3)
    list3.push(value);
  else
    map.set(key, [value]);
}
var VERDICT_ORDER = ["grounded", "weak", "unanchored", "misattributed?", "ungrounded", "no_document"];
function summarise(entries, results, segments2) {
  const observations = results.filter((r) => entries[r.index].type === "observation");
  const verdicts = {};
  for (const v of VERDICT_ORDER) {
    const n = observations.filter((r) => r.verdict === v).length;
    if (n)
      verdicts[v] = n;
  }
  const ids = /* @__PURE__ */ new Map();
  for (const e of entries)
    ids.set(e.id, (ids.get(e.id) ?? 0) + 1);
  const edges = entries.flatMap((e) => e.supports);
  return {
    entries: entries.length,
    observations: observations.length,
    source_segments: Math.max(1, segments2),
    observation_verdicts: verdicts,
    observations_grounded_pct: roundHalfEven(100 * (verdicts["grounded"] ?? 0) / Math.max(1, observations.length), 1),
    observations_ungrounded: verdicts["ungrounded"] ?? 0,
    tainted_derived_entries: results.filter((r) => r.verdict === "tainted").length,
    observations_with_evidence_quote: observations.filter((r) => entries[r.index].source?.evidence).length,
    entries_sharing_an_id: [...ids.values()].filter((n) => n > 1).reduce((a, b) => a + b, 0),
    unique_ids: ids.size,
    supports_edges: edges.length,
    supports_edges_ambiguous_target: edges.filter((id) => (ids.get(id) ?? 0) > 1).length,
    confidence_ge_0_9: entries.filter((e) => e.confidence !== null && e.confidence >= 0.9).length
  };
}

// packages/core/dist/gate.js
function gate(result, policy = {}) {
  const { maxUngrounded = 0, maxTainted = 0, maxUnconfirmed, minGroundedPct, failOnIdCollision = false } = policy;
  const live = (verdict) => result.entries.filter((r) => r.verdict === verdict && !r.inactive).length;
  const ungrounded = live("ungrounded"), tainted = live("tainted");
  const s = result.summary, uncited = s.observation_verdicts["no_document"] ?? 0, violations = [], notes = [];
  const fail = (rule, actual, limit, message) => violations.push({ rule, actual, limit, message });
  if (s.observations === uncited)
    fail("nothing_to_check", 0, null, "No observation names a source document, so nothing was checked. Record findings with the document they come from, then run the gate again.");
  if (ungrounded > maxUngrounded)
    fail("maxUngrounded", ungrounded, maxUngrounded, `${ungrounded} unsupported observation${ungrounded === 1 ? "" : "s"} (limit ${maxUngrounded}).`);
  if (tainted > maxTainted)
    fail("maxTainted", tainted, maxTainted, `${tainted} derived ${tainted === 1 ? "entry rests" : "entries rest"} on unsupported observations (limit ${maxTainted}).`);
  const unconfirmed = result.entries.filter((r) => r.unconfirmed && r.verdict !== "tainted" && !r.inactive).length;
  if (maxUnconfirmed !== void 0 && unconfirmed > maxUnconfirmed)
    fail("maxUnconfirmed", unconfirmed, maxUnconfirmed, `${unconfirmed} derived entries state a number or section found in no source (limit ${maxUnconfirmed}).`);
  else if (unconfirmed)
    notes.push(`${unconfirmed} derived ${unconfirmed === 1 ? "entry states" : "entries state"} a number or section found in no source and not computed from the entry's other numbers. The safe context leaves ${unconfirmed === 1 ? "it" : "them"} out. Set maxUnconfirmed to fail on ${unconfirmed === 1 ? "it" : "them"}.`);
  const retired = result.entries.filter((r) => r.inactive && (r.verdict === "ungrounded" || r.verdict === "tainted")).length;
  if (retired)
    notes.push(`${retired} unsupported or tainted ${retired === 1 ? "entry is" : "entries are"} not counted, because the board marks ${retired === 1 ? "it" : "them"} as superseded or retracted.`);
  if (minGroundedPct !== void 0 && s.observations_grounded_pct < minGroundedPct)
    fail("minGroundedPct", s.observations_grounded_pct, minGroundedPct, `${s.observations_grounded_pct}% of observations are supported (minimum ${minGroundedPct}%).`);
  if (failOnIdCollision && s.entries_sharing_an_id > 0)
    fail("failOnIdCollision", s.entries_sharing_an_id, 0, `${s.entries_sharing_an_id} entries share an ID with another entry.`);
  if (uncited)
    notes.push(`${uncited} ${uncited === 1 ? "observation names" : "observations name"} no document, so ${uncited === 1 ? "it" : "they"} could not be checked.`);
  const headings = result.entries.filter((r) => r.heading_only).length;
  if (headings)
    notes.push(`${headings} ${headings === 1 ? "observation is" : "observations are"} filed under a line of the contents page, where the agent may have seen a heading and no text. The safe context leaves ${headings === 1 ? "it" : "them"} out.`);
  return { pass: violations.length === 0, violations, notes };
}
var passagesOf = (sources, refs) => refs.flatMap(([document, segment]) => {
  const text = Object.hasOwn(sources, document) ? sources[document][segment] : void 0;
  return text === void 0 ? [] : [{ document, segment, text }];
});
function safeContext(board, result, sources, options = {}) {
  const { query = "", maxEntries = 60, includeWeak = false } = options;
  const wanted = toks(query);
  const counts = {}, examples = [];
  const kept = [];
  const severity = ["ungrounded", "tainted", "unconfirmed", "misattributed?"];
  const held = [];
  for (const r of result.entries) {
    const entry = board.entries[r.index];
    const usable = r.verdict === "grounded" || includeWeak && r.verdict === "weak";
    if (usable && !r.inactive && !r.heading_only && !r.unconfirmed) {
      let score = 0;
      if (wanted.size) {
        for (const t of toks(entry.content))
          if (wanted.has(t))
            score++;
      }
      kept.push({ index: r.index, score });
    } else {
      const why = !usable ? r.verdict : r.inactive ? "inactive" : r.unconfirmed ? "unconfirmed" : "heading_only";
      counts[why] = (counts[why] ?? 0) + 1;
      held.push({ index: r.index, why });
    }
  }
  kept.sort((a, b) => b.score - a.score || a.index - b.index);
  const rank = (w) => (severity.indexOf(w) + severity.length + 1) % (severity.length + 1);
  held.sort((a, b) => rank(a.why) - rank(b.why) || a.index - b.index);
  for (const { index, why } of held.slice(0, 5)) {
    const r = result.entries[index];
    examples.push({ id: r.id, uid: r.uid, verdict: why, content: board.entries[index].content });
  }
  return {
    entries: kept.slice(0, Math.max(0, maxEntries)).map(({ index }) => {
      const r = result.entries[index], e = board.entries[index];
      return { id: r.id, uid: r.uid, index, type: e.type, verdict: r.verdict, content: e.content, passages: passagesOf(sources, r.anchors) };
    }),
    available: kept.length,
    withheld: { total: held.length, ...counts, examples }
  };
}

// packages/core/dist/explain.js
var VERDICTS = {
  grounded: { label: "Supported", mark: "\u2713", meaning: "The cited document contains most of what this entry says, and every checkable fact in it." },
  weak: { label: "Weak", mark: "~", meaning: "Partly covered by the cited document, or it uses a name found in no source. Read it before relying on it." },
  unanchored: { label: "Unanchored", mark: "?", meaning: "Too little of this entry occurs in the cited document to call it supported." },
  "misattributed?": { label: "Possibly misattributed", mark: "\u21C4", meaning: "A number in this entry is missing from the cited document but occurs in another source." },
  ungrounded: { label: "Unsupported", mark: "\u2715", meaning: "It cites a document, number or section reference that occurs in no source file." },
  tainted: { label: "Tainted", mark: "\u260D", meaning: "This conclusion repeats, or rests on, an unsupported observation." },
  no_document: { label: "No document", mark: "\u2013", meaning: "It names no document that can be checked." }
};
var meaningOf = (r) => r.unconfirmed && r.verdict !== "tainted" ? "It states a number or section that is in no source and cannot be computed from its own other numbers. It may be worked out over several entries, so check it. The safe context leaves it out." : VERDICTS[r.verdict].meaning;
var FLAGS = {
  unknown_document: (v) => `It cites "${v}", which is not among the source files.`,
  number_absent_from_all_sources: (v) => `${list(v)} not appear in any source document.`,
  number_only_in_other_doc: (v) => `${list(v)} not appear in the cited document, but ${v.includes(",") ? "do" : "does"} appear in another one.`,
  term_absent_from_all_sources: (v) => `${v.split(",").map((w) => `"${w}"`).join(", ")} ${v.includes(",") ? "occur" : "occurs"} in no source document.`,
  nonexistent_ref: (v) => `${v} does not exist in any source document.`,
  ref_in_other_doc: (v) => `${v} is not in the cited document. It occurs in another one.`
};
var list = (v) => {
  const values = v.split(",").map((n) => /^\d{4,}$/.test(n) && !/^(19|20)\d\d$/.test(n) ? n.replace(/\B(?=(\d{3})+$)/g, ",") : n);
  return values.length > 1 ? `The values ${values.join("; ")} do` : `The value ${values[0]} does`;
};
function explainFlag(flag) {
  const at = flag.indexOf(":");
  const kind = flag.slice(0, at), known = Object.hasOwn(FLAGS, kind) ? FLAGS[kind] : void 0;
  return known ? known(flag.slice(at + 1)) : flag;
}
function explainFlags(flags) {
  const refs = new Set(flags.filter((f) => /^(nonexistent_ref|ref_in_other_doc):/.test(f)).map((f) => f.slice(f.lastIndexOf(" ") + 1)));
  return flags.flatMap((f) => {
    const at = f.indexOf(":") + 1;
    if (!f.startsWith("number_"))
      return [explainFlag(f)];
    const values = f.slice(at).split(",").filter((v) => !refs.has(v));
    return values.length ? [explainFlag(f.slice(0, at) + values.join(","))] : [];
  });
}
var LIMITS = [
  "Strong flags cover hard facts only: a cited document that does not exist, or a number or section reference found in no source. An invented statement without such a fact can pass as weak or unanchored.",
  "The trace follows repeated values and unambiguous links. A conclusion that depends on an unsupported fact without repeating it is not traced.",
  "Supported means that a passage of the cited document contains the facts and most of the words. It does not mean the statement is a correct reading of that passage: a real number from another clause can pass, and so can a guess that sounds like a standard clause.",
  "Text in images, footnotes, headers and text boxes is not read, so a fact found only there is reported as absent.",
  "Word matching is English only."
];

// packages/core/dist/sidecar.js
function toSidecar(result, sources, meta) {
  const hash = (doc, i) => sha256(`${doc}
${sources[doc][i].replace(/\s+/g, " ").trim()}`).slice(0, 16);
  return {
    board_id: meta.boardId,
    kasauti_version: result.kasauti_version,
    assayed_at: meta.assayedAt,
    state_sha256: meta.stateSha256,
    sources: result.sources.map((s) => ({ name: s.name, sha256: s.sha256, segments: sources[s.name].map((_, i) => ({ i, sha256_16: hash(s.name, i) })) })),
    entries: Object.fromEntries(result.entries.map((r) => [r.uid, {
      id: r.id,
      verdict: r.verdict,
      coverage: r.coverage,
      flags: r.flags,
      ...r.heading_only && { heading_only: true },
      ...r.unconfirmed && { unconfirmed: true },
      anchors: r.anchors.map(([doc, i]) => ({ doc, i, sha256_16: hash(doc, i) }))
    }]))
  };
}

// packages/core/dist/amounts.js
var TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
var TO_19 = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
var NUMBER_WORD = new RegExp(`\\b(?:(${TENS.slice(2).join("|")})(?:[\\s-](${TO_19.slice(1, 10).join("|")}))?|(${TO_19.slice(2).join("|")})|(one)(?=[\\s-](?:year|month|week|hour|hundred|thousand|million|billion|lakh|crore|per\\s?cent)))\\b`, "gi");
var plain = (text) => visible(text).replace(NUMBER_WORD, (_, ten, unit, small, one) => String(one ? 1 : small ? TO_19.indexOf(small.toLowerCase()) : TENS.indexOf(ten.toLowerCase()) * 10 + (unit ? TO_19.indexOf(unit.toLowerCase()) : 0))).replace(/\b(\d)[\s-]hundred\b(?:(?:\s+and)?\s+(\d{1,2})\b(?![.,]\d))?/gi, (_, h, rest) => String(h * 100 + Number(rest ?? 0))).replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+,\d{1,2}(?![\d,])/g, (n) => n.replaceAll(".", "").replace(",", ".")).replace(/(?<![\d.,])(\d+),(\d{1,2})(?![\d,]|\.\d)/g, "$1.$2").replace(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?([ap])\.?m\b\.?/gi, (_, h, m, half) => `${h % 12 + (half.toLowerCase() === "p" ? 12 : 0)}:${m ?? "00"}`).replace(/\b((?:19|20)\d\d)([-–/])(\d\d)\b(?![-–/\d])/g, (all, year, dash, next) => Number(next) === year % 100 + 1 ? `${year}${dash}${year.slice(0, 2)}${next}` : all);
var N = "(\\d[\\d,]*(?:\\.\\d+)?|(?<![\\w.])\\.\\d+)";
var MAG2 = "(thousand|million|billion|trillion|lakhs?|lacs?|crores?|cr|[bmt]n|mm|[kmb])?(?![\\p{L}\\p{N}_])";
var SCALE = { thousand: 1e3, k: 1e3, million: 1e6, mm: 1e6, mn: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12, tn: 1e12, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };
var SIGN = "(\u20B9|\\$|\u20AC|\xA3|(?<![\\p{L}\\p{N}_])(?:Rs\\.?|INR|USD|EUR|GBP))";
var NAME = "(rupees?|dollars?|euros?|pounds?|INR|USD|EUR|GBP)\\b";
var PERCENT = new RegExp(`${N}\\s?(%|per\\s?cent\\b|bps\\b|basis points\\b)`, "giu");
var MONEY = new RegExp(`${SIGN}\\s?${N}(?:\\s?${MAG2})?`, "giu");
var MONEY_NAMED = new RegExp(`${N}(?:\\s?${MAG2})?\\s${NAME}`, "giu");
var TIME = new RegExp(`${N}(?:\\s*\\(\\d+\\))?[\\s-](?:(?:business|working|calendar|consecutive|full)\\s)?(year|month|week|day|hour|minute)s?\\b`, "giu");
var MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
var MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
var MONTH_DAY = new RegExp(`\\b${MONTH}\\s(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.,]?\\d)`, "g");
var DAY_MONTH = new RegExp(`(?<![\\d.,:])(\\d{1,2})(?:st|nd|rd|th)?(?:\\sof)?[\\s-]${MONTH}(?![a-z])`, "g");
var NUMERIC_DATE = /(?<![\d./-])(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})([./-])(\d{1,2})\5(?:\d{4}|\d\d))(?![\d./-]\d)/g;
var number = (s) => Number(s.replaceAll(",", ""));
var currency = (s) => /₹|rs|inr|rup/i.test(s) ? "\u20B9" : /\$|usd|dol/i.test(s) ? "$" : /€|eur/i.test(s) ? "\u20AC" : "\xA3";
var scale = (s) => s ? SCALE[s.toLowerCase()] : 1;
var PER_TIME = { year: ["month", 12], month: ["month", 1], week: ["day", 7], day: ["day", 1], hour: ["hour", 1], minute: ["minute", 1] };
function amounts(text) {
  const out = [], add = (written, shown, value, unit) => {
    out.push({ written: written.trim(), shown, value, unit });
  };
  for (const m of text.matchAll(PERCENT)) {
    const n = number(m[1]);
    add(m[0], n, /^b/i.test(m[2]) ? n / 100 : n, "%");
  }
  for (const m of text.matchAll(MONEY)) {
    const n = number(m[2]);
    add(m[0], n, n * scale(m[3]), currency(m[1]));
  }
  for (const m of text.matchAll(MONEY_NAMED)) {
    const n = number(m[1]);
    add(m[0], n, n * scale(m[2]), currency(m[3]));
  }
  for (const m of text.matchAll(TIME)) {
    const n = number(m[1]), [unit, factor] = PER_TIME[m[2].toLowerCase()];
    add(m[0], n, n * factor, unit);
  }
  const date2 = (written, month, day) => {
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31)
      add(written, day, month * 100 + day, "date");
  };
  const named = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  for (const m of text.matchAll(MONTH_DAY))
    date2(m[0], named(m[1]), Number(m[2]));
  for (const m of text.matchAll(DAY_MONTH))
    date2(m[0], named(m[2]), Number(m[1]));
  return out;
}
function uses(segments2) {
  const map = /* @__PURE__ */ new Map(), add = (value, unit) => {
    const set = map.get(value);
    if (set)
      set.add(unit);
    else
      map.set(value, /* @__PURE__ */ new Set([unit]));
  };
  for (const s of segments2) {
    let rest = s.replace(/\b\d{1,2}:\d\d\b/g, " ");
    for (const a of amounts(s)) {
      add(a.value, a.unit);
      rest = rest.replace(a.written, " ");
    }
    for (const m of rest.matchAll(new RegExp(`${N}(?:\\s?${MAG2})?`, "giu")))
      add(number(m[1]) * scale(m[2]), "");
    for (const m of s.matchAll(NUMERIC_DATE)) {
      const pairs = m[1] ? [[m[2], m[3]]] : [[m[4], m[6]], [m[6], m[4]]];
      for (const [month, day] of pairs)
        add(Number(month) * 100 + Number(day), "date");
    }
  }
  return map;
}
var expand = (text, known) => text.replace(new RegExp(`${N}\\s?${MAG2}`, "giu"), (all, n, mag) => mag && known(number(n) * scale(mag)) ? String(number(n) * scale(mag)) : all);
function* scaled(text) {
  for (const m of text.matchAll(new RegExp(`${N}\\s?${MAG2}`, "giu")))
    if (m[2])
      yield [number(m[1]), scale(m[2]), m[1].split(".")[1]?.length ?? 0];
}
var grouped = (n) => String(n).replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ",");

// packages/core/dist/answer.js
var ALL = "sources";
var sentences = (text) => text.split(/\r\n|\r|\n/).flatMap((l) => l.replace(/^\s*(?:[-*•>]+|#+|\d{1,2}[.)])\s+/, "").replace(/\*\*|__|`/g, "").split(/(?<=[.!?]["”')\]]?)(?<!\b(?:No|Mr|Mrs|Ms|Dr|Rs|vs|Inc|Ltd|Co|Art|Sec|[A-Z])\.)\s+(?=["“'(\[]?[A-Z₹$\d])/)).map((s) => s.trim()).filter(Boolean);
function checkAnswer(text, sources) {
  const refs = [], merged = [];
  for (const [doc, segs] of Object.entries(sources))
    segs.forEach((s, i) => {
      refs.push([doc, i]);
      merged.push(s);
    });
  const parts = sentences(text);
  const entries = parts.map((content, i) => ({
    id: `s${i + 1}`,
    type: "observation",
    content,
    source: { document: ALL, section: null, evidence: "" },
    worker: "",
    iteration: 0,
    confidence: null,
    status: "active",
    supports: []
  }));
  const plainSources = merged.map(plain), known = new Set(plainSources.flatMap((s) => [...numbers(s)])), counts = {};
  const unnumbered = plainSources.map((s) => s.replace(/^\s*\(?\d{1,2}[.)]\s+/, "")), stated = new Set(unnumbered.flatMap((s) => [...numbers(s)])), use = uses(unnumbered);
  const read = (text2) => expand(plain(text2), (n) => known.has(`#${formatNumber(n)}`));
  const result = assay({ task: "", entries: entries.map((e) => ({ ...e, content: read(e.content) })) }, { [ALL]: plainSources });
  const values = [...stated].filter((t) => t[0] === "#").map((t) => Number(t.slice(1)));
  const checked = result.entries.map((r, i) => {
    const text2 = parts[i], content = read(text2), found = amounts(content);
    const notes = [], missing = [], absent = new Set(r.poison);
    const others = [...numbers(content)].filter((t) => t[0] === "#" && known.has(t)).map((t) => Number(t.slice(1)));
    for (const a of found) {
      const units = use.get(a.value);
      if (units?.has(a.unit)) {
        absent.delete(`#${formatNumber(a.shown)}`);
        continue;
      }
      const loose = a.shown >= 10 || !Number.isInteger(a.shown) || a.value !== a.shown && "\u20B9$\u20AC\xA3".includes(a.unit);
      const about = a.unit === "month" ? `${a.value * 30} day` : a.unit === "day" && a.value % 30 === 0 ? `${a.value / 30} month` : "";
      if (about && use.get(Number(about.split(" ")[0]))?.has(about.split(" ")[1])) {
        notes.push(`The documents say ${about}s, not "${a.written}". That is about the same, not exactly.`);
        absent.delete(`#${formatNumber(a.shown)}`);
        continue;
      }
      if (loose && (units?.has("") || !known.has(`#${formatNumber(a.shown)}`)))
        continue;
      if (a.value !== a.shown && absent.has(`#${formatNumber(a.value)}`))
        continue;
      if (loose || units || values.includes(a.shown) || a.unit === "%" && known.has(`#${formatNumber(a.value / 100)}`) || derivable(a.shown, others.filter((v) => v !== a.shown)))
        notes.push(`No source document says "${a.written}". Check it yourself.`);
      else
        missing.push(`"${a.written}" does not appear in any source document.`);
    }
    for (const [f, mag, decimals] of scaled(content)) {
      const token = `#${formatNumber(f * mag)}`, near = values.find((v) => Math.abs(v - f * mag) <= mag / 10 ** decimals / 2);
      if (!absent.has(token))
        continue;
      if (near !== void 0)
        notes.push(`${grouped(f * mag)} is a rounded figure. The documents say ${grouped(near)}.`);
      else if (stated.has(`#${formatNumber(f)}`))
        notes.push(`The documents have ${f}, but not with this unit beside it. The unit may stand in a column heading. Check it yourself.`);
      else
        continue;
      absent.delete(token);
      absent.delete(`#${formatNumber(f)}`);
    }
    const bare = bareDigits(content, known), hard = [...hardNumbers(content)];
    const computed = hard.filter((t) => !known.has(t) && !bare.has(t) && !r.poison.includes(t));
    if (computed.length)
      notes.push(`${computed.map((t) => grouped(Number(t.slice(1)))).join(", ")}: not in the documents, but it follows from other numbers in this sentence. Check the calculation.`);
    const flags = r.flags.flatMap((f) => !f.startsWith("number_absent") ? [f] : absent.size ? [`number_absent_from_all_sources:${[...absent].map((t) => t.slice(1)).join(",")}`] : []);
    let verdict = r.verdict;
    if (missing.length)
      verdict = "ungrounded";
    else if (r.poison.length && !absent.size && !flags.some((f) => f.startsWith("nonexistent_ref")))
      verdict = r.coverage >= 0.6 ? "grounded" : r.coverage >= 0.4 ? "weak" : "unanchored";
    if (verdict === "grounded" && (notes.length || flags.length))
      verdict = "weak";
    if (!found.length && !flags.length && !hard.length && words(content).size < 3)
      verdict = "context";
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    return { text: text2, verdict, reasons: [...explainFlags(flags), ...missing, ...notes], passages: passagesOf(sources, r.anchors.map(([, j]) => refs[j])) };
  });
  return { sentences: checked, counts };
}

// packages/core/dist/segments.js
var SENTENCE_END = /(?<=[.;:])\s+(?=[A-Z(["“])/;
var length = (s) => {
  let n = s.length;
  for (let i = 0; i < s.length - 1; i++) {
    if (s.charCodeAt(i) >= 55296 && s.charCodeAt(i) < 56320 && s.charCodeAt(i + 1) >= 56320 && s.charCodeAt(i + 1) < 57344) {
      n--;
      i++;
    }
  }
  return n;
};
function segments(paragraphs, maxLen = 600) {
  const out = [];
  for (const p of paragraphs) {
    if (length(p) <= maxLen) {
      out.push(p);
      continue;
    }
    let buf = "";
    for (const s of p.split(SENTENCE_END)) {
      if (length(buf) + length(s) < maxLen)
        buf = `${buf} ${s}`.trim();
      else {
        if (buf)
          out.push(buf);
        buf = s;
      }
    }
    if (buf)
      out.push(buf);
  }
  return out;
}
var lines = (text) => text.split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);

// packages/core/dist/adapters.js
var DERIVED = /* @__PURE__ */ new Set(["analysis", "calculation", "strategy", "gap"]);
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var str = (v) => typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
var strings = (v) => Array.isArray(v) ? v.map(str).filter(Boolean) : [];
function entriesOf(json) {
  if (!isObject(json) || !Array.isArray(json["entries"])) {
    throw new Error('This file has no "entries" array. Pass a blackboard snapshot (blackboard_iter_*.json) or .blackboard/<id>/state.json.');
  }
  return json["entries"].map((e, i) => {
    if (!isObject(e))
      throw new Error(`Entry ${i} is not an object. The board file looks damaged; export it again.`);
    return e;
  });
}
function toEntry(e, name) {
  const source = isObject(e["source"]) ? e["source"] : null;
  const by = e["created_by"];
  const supports = strings(e["supports"]);
  const cited = source ? str(source["document"]) : "";
  return {
    id: str(e["id"]),
    type: DERIVED.has(str(e["type"])) ? e["type"] : "observation",
    content: str(e["content"]),
    source: source && { document: cited ? name(cited).normalize("NFC") : null, section: str(source["section"]) || null, evidence: str(source["evidence"]) },
    worker: isObject(by) ? str(by["worker_id"]) : str(by),
    iteration: Number(str(isObject(by) ? by["iteration"] : e["iteration"])) || 0,
    confidence: typeof e["confidence"] === "number" ? e["confidence"] : null,
    status: str(e["status"]) || "active",
    supports: supports.length ? supports : strings(e["supports_entries"])
  };
}
function fromSwarmSnapshot(json) {
  const entries = entriesOf(json).map((e) => toEntry(e, (cited) => cited));
  return { task: str(json["task_instruction"]) || str(json["task"]), entries };
}
function documentNames(json) {
  const docs = (Array.isArray(json["documents"]) ? json["documents"] : []).filter(isObject);
  const used = /* @__PURE__ */ new Map();
  for (const d of docs)
    used.set(str(d["name"]), (used.get(str(d["name"])) ?? 0) + 1);
  const taken = /* @__PURE__ */ new Set();
  return docs.map((d) => {
    const id = str(d["id"]), own = str(d["name"]).normalize("NFC") || id, base = (used.get(str(d["name"])) ?? 0) > 1 ? `${own} (${id})` : own;
    let name = base;
    for (let n = 2; taken.has(name); n++)
      name = `${base} #${n}`;
    taken.add(name);
    return { id, name, text: str(d["text"]) };
  });
}
function fromMcpState(json) {
  const entries = entriesOf(json);
  const byId = new Map(documentNames(json).map((d) => [d.id, d.name]));
  return { task: str(json["task"]), entries: entries.map((e) => toEntry(e, (cited) => byId.get(cited) ?? cited)) };
}
function mcpSources(json) {
  if (!isObject(json))
    return {};
  return Object.fromEntries(documentNames(json).filter((d) => d.text.trim()).map((d) => [d.name, segments(lines(d.text))]));
}
function loadBoard(json, format = "auto") {
  const entries = entriesOf(json), root = json;
  const docs = Array.isArray(root["documents"]) ? root["documents"].filter(isObject) : [];
  const looksMcp = docs.some((d) => "text" in d || "read_status" in d) || entries.some((e) => "supports_entries" in e) || "created_at" in root;
  const chosen = format === "auto" ? looksMcp && !("task_instruction" in root) ? "mcp" : "swarm" : format;
  return chosen === "mcp" ? { board: fromMcpState(json), format: "mcp", boardId: str(root["id"]) || null, sources: mcpSources(json) } : { board: fromSwarmSnapshot(json), format: "swarm", boardId: null, sources: {} };
}

// packages/mcp/src/store.ts
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute as isAbsolute2, join as join2, relative as relative2, resolve, sep as sep2 } from "node:path";

// packages/extract/dist/node.js
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

// packages/extract/dist/text.js
var MAX_TEXT_CHARS = 50 * 1024 * 1024;
var TOO_MUCH_TEXT = "The file expands to more than 50 million characters of text. Split it, or save the part you need as text.";
function textLimit() {
  let total = 0;
  return (chars) => {
    if ((total += chars) > MAX_TEXT_CHARS)
      throw new Error(TOO_MUCH_TEXT);
  };
}
function decodeText(data, strict = false) {
  const label = data[0] === 255 && data[1] === 254 ? "utf-16le" : data[0] === 254 && data[1] === 255 ? "utf-16be" : "utf-8";
  try {
    return { text: new TextDecoder(label, { fatal: true }).decode(data).replace(/\r\n?/g, "\n"), replaced: false };
  } catch {
    if (strict)
      throw new Error("The file's XML is not valid UTF-8 or UTF-16. Open it in Office and save it again.");
    return { text: new TextDecoder(label).decode(data).replace(/\r\n?/g, "\n"), replaced: true };
  }
}
var splitLines = (text) => lines(text.replace(/[\v\f\x1c-\x1e\x85\u2028\u2029]/g, "\n"));
var WINDOW = 8;
var MAX_WINDOWS = 1e6;
function coverage(raw, segments2) {
  const squeeze = (s) => {
    let out = "";
    for (let i = 0; i < s.length; i += 1e6)
      out += (s.slice(i, i + 1e6).match(/[^\s|]+/g) ?? []).join("");
    return out;
  };
  const want = squeeze(raw), have = squeeze(segments2.join(""));
  if (!want)
    return 1;
  const size = Math.min(WINDOW, want.length);
  const step = Math.max(size, Math.ceil(want.length / MAX_WINDOWS));
  const missing = /* @__PURE__ */ new Map();
  let total = 0;
  for (let i = 0; i < want.length; i += step, total++) {
    const w = want.slice(Math.min(i, want.length - size)).slice(0, size);
    missing.set(w, (missing.get(w) ?? 0) + 1);
  }
  for (let i = 0; i + size <= have.length && missing.size; i++)
    missing.delete(have.slice(i, i + size));
  let lost = 0;
  for (const n of missing.values())
    lost += n;
  return 1 - lost / total;
}

// packages/extract/dist/inflate.node.js
import { inflateRawSync, inflateSync } from "node:zlib";
async function inflate(data, limit, format) {
  try {
    return (format === "deflate" ? inflateSync : inflateRawSync)(data, { maxOutputLength: Math.max(limit, 1) });
  } catch (e) {
    if (e.code === "ERR_BUFFER_TOO_LARGE")
      return null;
    throw e;
  }
}

// packages/extract/dist/zip.js
var MAX_INFLATED_BYTES = 200 * 1024 * 1024;
var MAX_TAGS = 1e7;
var DAMAGED = "The file is damaged or incomplete. Get a new copy, or open it in Office and save it again.";
var CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++)
    n = n & 1 ? 3988292384 ^ n >>> 1 : n >>> 1;
  return n;
});
function crc32(data) {
  let c = -1;
  for (let i = 0; i < data.length; i++)
    c = CRC[(c ^ data[i]) & 255] ^ c >>> 8;
  return ~c >>> 0;
}
function openZip(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  if (data.length > 8 && view.getUint32(0) === 3503231456) {
    throw new Error("The file is password-protected or in the old .doc/.xls format. Remove the password, or save it as .docx or .xlsx.");
  }
  if (data.length < 4 || view.getUint16(0) !== 20555) {
    throw new Error("This is not a .docx or .xlsx file, although its name says so. Open it in the program that made it and save it as .docx or .xlsx.");
  }
  let end = data.length - 22;
  while (end >= 0 && end >= data.length - 22 - 65535 && view.getUint32(end, true) !== 101010256)
    end--;
  if (end < 0 || view.getUint32(end, true) !== 101010256)
    throw new Error(DAMAGED);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 65535 || at === 4294967295)
    throw new Error("The file uses the ZIP64 format, which is not supported. Open it in Office and save it again.");
  const entries = /* @__PURE__ */ new Map();
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || view.getUint32(at, true) !== 33639248)
      throw new Error(DAMAGED);
    const nameEnd = at + 46 + view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, nameEnd));
    if (entries.has(name))
      throw new Error(`The file holds two parts named "${name}". Open it in Office and save it again.`);
    entries.set(name, {
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true)
    });
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let budget = MAX_INFLATED_BYTES, tags = 0;
  return {
    names: [...entries.keys()],
    async read(name) {
      const e = entries.get(name);
      if (!e)
        return null;
      if (e.flags & 1)
        throw new Error("The file is encrypted. Remove the password and save it again.");
      if (e.size === 4294967295 || e.packed === 4294967295 || e.offset === 4294967295)
        throw new Error("The file uses the ZIP64 format, which is not supported. Open it in Office and save it again.");
      if (e.size > budget)
        throw new Error("The file unpacks to more than 200 MB. Split it, or export it to text.");
      budget -= e.size;
      if (e.offset + 30 > data.length || view.getUint32(e.offset, true) !== 67324752)
        throw new Error(DAMAGED);
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
      const packed = data.subarray(start, start + e.packed);
      if (e.method !== 0 && e.method !== 8)
        throw new Error("The file uses a compression method that is not supported. Open it in Office and save it again.");
      const out = e.method === 0 ? packed : await inflate(packed, e.size, "deflate-raw").catch(() => {
        throw new Error(DAMAGED);
      });
      if (out?.length !== e.size || crc32(out) !== e.crc)
        throw new Error(DAMAGED);
      for (let i = 0; i < out.length; i++)
        if (out[i] === 60)
          tags++;
      if (tags > MAX_TAGS)
        throw new Error("The file holds more than 10 million XML tags, which mark its cells and paragraphs. Split it, or export it to text.");
      return out;
    }
  };
}

// packages/extract/dist/xml.js
var MAX_DEPTH = 256;
var NAMESPACES = {
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "w:",
  "http://purl.oclc.org/ooxml/wordprocessingml/main": "w:",
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main": "x:",
  "http://purl.oclc.org/ooxml/spreadsheetml/main": "x:",
  "http://schemas.openxmlformats.org/drawingml/2006/main": "a:",
  "http://purl.oclc.org/ooxml/drawingml/main": "a:",
  "http://schemas.openxmlformats.org/package/2006/relationships": "rel:"
};
var NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeEntities(s) {
  if (!s.includes("&"))
    return s;
  return s.replace(/&(?:#x([0-9a-fA-F]{1,6});|#(\d{1,7});|(\w{1,32});)?/g, (all, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0;
    const out = code > 0 && code <= 1114111 && (code & ~2047) !== 55296 ? String.fromCodePoint(code) : name && Object.hasOwn(NAMED, name) ? NAMED[name] : void 0;
    if (out === void 0)
      throw new Error(`The file's XML uses "${all}", which is not one of the five standard entities. Open it in Office and save it again.`);
    return out;
  });
}
var malformed = () => new Error("The file's XML is damaged or incomplete. Open it in Office and save it again.");
function attributes(s) {
  const out = /* @__PURE__ */ new Map();
  const one = /\s*([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  for (let m = one.exec(s); m; m = one.exec(s))
    out.set(m[1].startsWith("xmlns") ? m[1] : m[1].replace(/^[^:]*:/, ":"), decodeEntities(m[2] ?? m[3]));
  return out;
}
function parseXml(xml, h) {
  let scope = { uris: /* @__PURE__ */ Object.create(null), names: /* @__PURE__ */ new Map() };
  const stack = [];
  let roots = 0;
  const text = (s) => {
    if (stack.length)
      h.text?.(s);
    else if (s.trim())
      throw malformed();
  };
  const after = (mark, from) => {
    const i = xml.indexOf(mark, from);
    if (i < 0)
      throw malformed();
    return i;
  };
  for (let i = 0; i < xml.length; ) {
    let lt = xml.indexOf("<", i);
    if (lt < 0)
      lt = xml.length;
    if (lt > i)
      text(decodeEntities(xml.slice(i, lt)));
    if (lt === xml.length)
      break;
    if (xml.startsWith("<!--", lt)) {
      i = after("-->", lt + 4) + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const e2 = after("]]>", lt + 9);
      text(xml.slice(lt + 9, e2));
      i = e2 + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) {
      i = after("?>", lt + 2) + 2;
      continue;
    }
    if (xml.startsWith("<!", lt))
      throw new Error("The file's XML holds a document type definition, which is not allowed. Open it in Office and save it again.");
    if (xml.startsWith("</", lt)) {
      const e2 = after(">", lt), top = stack.pop();
      if (!top || xml.slice(lt + 2, e2).trimEnd() !== top.raw)
        throw malformed();
      h.close?.(top.name);
      scope = top.outer;
      i = e2 + 1;
      continue;
    }
    let e = lt + 1;
    for (let quote = 0; ; e++) {
      const c = xml.charCodeAt(e);
      if (Number.isNaN(c) || c === 60)
        throw malformed();
      if (quote) {
        if (c === quote)
          quote = 0;
      } else if (c === 34 || c === 39)
        quote = c;
      else if (c === 62)
        break;
    }
    const empty = xml.charCodeAt(e - 1) === 47;
    const tag = xml.slice(lt + 1, empty ? e - 1 : e);
    const space = tag.search(/\s/);
    const raw = space < 0 ? tag : tag.slice(0, space), rest = space < 0 ? "" : tag.slice(space);
    if (!raw || !stack.length && roots++)
      throw malformed();
    if (stack.length >= MAX_DEPTH)
      throw new Error(`The file's XML is nested more than ${MAX_DEPTH} levels deep. Open it in Office and save it again.`);
    let attrs;
    const outer = scope;
    if (rest.includes("xmlns")) {
      attrs = attributes(rest);
      scope = { uris: Object.create(outer.uris), names: /* @__PURE__ */ new Map() };
      for (const [k, v] of attrs)
        if (k === "xmlns" || k.startsWith("xmlns:"))
          scope.uris[k.slice(6)] = NAMESPACES[v] ?? "?:";
    }
    let name = scope.names.get(raw);
    if (name === void 0) {
      const colon = raw.indexOf(":");
      name = (scope.uris[colon < 0 ? "" : raw.slice(0, colon)] ?? "?:") + raw.slice(colon + 1);
      scope.names.set(raw, name);
    }
    h.open?.(name, (n) => (attrs ??= attributes(rest)).get(n));
    if (empty) {
      h.close?.(name);
      scope = outer;
    } else
      stack.push({ raw, name, outer });
    i = e + 1;
  }
  if (stack.length || !roots)
    throw malformed();
}
async function readXml(zip, part) {
  const bytes2 = await zip.read(part);
  return bytes2 && decodeText(bytes2, true).text;
}
async function relationships(zip, part) {
  const out = /* @__PURE__ */ new Map();
  const slash = part.lastIndexOf("/") + 1;
  const xml = await readXml(zip, `${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
  if (xml !== null)
    parseXml(xml, {
      open(name, attr) {
        if (name !== "rel:Relationship" || attr("TargetMode") === "External")
          return;
        const target = decodeURIComponent(new URL(attr("Target") ?? "", `http://package/${part}`).pathname.slice(1));
        out.set(attr("Id") ?? "", { type: (attr("Type") ?? "").replace(/.*\//, ""), target });
      }
    });
  return out;
}

// packages/extract/dist/docx.js
var NOT_TEXT = /<(\w+:(?:delText|instrText|delInstrText|posOffset|align|pct\w+|fldData|binData))(?:\s[^>]*)?>[^<]*<\/\1\s*>/g;
var stripTags = (xml) => decodeEntities(xml.replace(NOT_TEXT, "").replace(/<[^>]*>/g, ""));
function walk(xml) {
  const lines2 = [];
  let hasBody = false, inBody = false, deleted = false, embedded = false;
  let block = "";
  let blockDepth = 0;
  let all = [];
  const rows = [], cells = [], paras = [];
  let current = "";
  const charge = textLimit();
  const emit = (line) => {
    if (line.trim())
      lines2.push(line.trim());
  };
  parseXml(xml, {
    open(name) {
      current = name;
      if (name === "w:body")
        hasBody = inBody = true;
      if (!inBody)
        return;
      if (name === "w:altChunk")
        embedded = true;
      if (!block && (name === "w:p" || name === "w:tbl")) {
        block = name;
        blockDepth = 0;
        all = [];
      }
      if (name === block)
        blockDepth++;
      if (name === "w:tr" && block === "w:tbl") {
        const row = { cells: [] };
        rows.push(row);
        all.push(row);
      } else if (name === "w:tc" && block === "w:tbl") {
        const cell = { paras: [] };
        charge(8 * rows.length);
        for (const r of rows)
          r.cells.push(cell);
        cells.push(cell);
      } else if (name === "w:p") {
        const para = { text: "" };
        charge(8 * cells.length);
        for (const c of cells)
          c.paras.push(para);
        paras.push(para);
      }
    },
    text(s) {
      if (current === "w:t")
        for (const p of paras)
          p.text += s;
      else if (current === "w:delText" && s.trim())
        deleted = true;
    },
    close(name) {
      current = "";
      if (name === "w:body")
        inBody = false;
      if (!block)
        return;
      if (name === "w:p") {
        const para = paras.pop();
        if (block === "w:p" && blockDepth === 1)
          emit(para.text);
      } else if (name === "w:tc")
        cells.pop();
      else if (name === "w:tr")
        rows.pop();
      if (name === block && --blockDepth === 0) {
        for (const row of all) {
          for (const c of row.cells)
            for (const p of c.paras)
              charge(p.text.length + 1);
          emit(row.cells.map((c) => c.paras.map((p) => p.text.trim()).join(" ").trim()).filter(Boolean).join(" | "));
        }
        all = [];
        block = "";
      }
    }
  });
  return { lines: lines2, hasBody, deleted, embedded };
}
async function readDocx(data) {
  const zip = openZip(data);
  const main = [...(await relationships(zip, "")).values()].find((r) => r.type === "officeDocument")?.target ?? "word/document.xml";
  const xml = await readXml(zip, main) ?? "<none/>";
  const { lines: lines2, hasBody, deleted, embedded } = walk(xml);
  if (!hasBody)
    throw new Error("The file holds no Word document. Open it in Word and save it as .docx.");
  const unread = [];
  for (const [kind, parts] of [
    ["headers", /^word\/header\d*\.xml$/],
    ["footers", /^word\/footer\d*\.xml$/],
    ["footnotes", /^word\/footnotes\.xml$/],
    ["endnotes", /^word\/endnotes\.xml$/],
    ["comments", /^word\/comments\.xml$/]
  ]) {
    for (const name of zip.names.filter((n) => parts.test(n))) {
      if (!unread.includes(kind) && stripTags(await readXml(zip, name)).trim())
        unread.push(kind);
    }
  }
  if (deleted)
    unread.push("tracked deletions");
  if (embedded)
    unread.push("embedded files");
  const warnings = unread.length ? [`Not read: ${unread.join(", ")}. A fact found only there will look unsupported.`] : [];
  return { lines: lines2, raw: stripTags(xml), warnings };
}

// packages/extract/dist/format.js
var BUILT_IN = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%" };
for (const id of [5, 6, 37, 38, 41, 42])
  BUILT_IN[id] = "#,##0;(#,##0)";
for (const id of [7, 8, 39, 40, 43, 44])
  BUILT_IN[id] = "#,##0.00;(#,##0.00)";
var TEXT = String.raw`"[^"]*"|\\[^]|[_*][^]|\[\$[^\]]*\]|\[(?:black|blue|cyan|green|magenta|red|white|yellow|color ?\d+)\]`;
var BESIDE = String.raw`((?:${TEXT}|[-+%(): ]|\p{Sc})*)`;
var SECTION = new RegExp(String.raw`^${BESIDE}(?=\.?[#0?])([#0?][#0?,]*)?(?:\.([#0?]*)(,*))?${BESIDE}$`, "iu");
var PARTS = new RegExp(`${TEXT}|[^]`, "giu");
var literal = (s) => s.replace(/"([^"]*)"|\\([^])|[_*][^]|\[\$([^\]-]*)[^\]]*\]|\[[^\]]*\]/gu, (_, quoted, escaped, currency2) => quoted ?? escaped ?? currency2 ?? "");
function readSection(section) {
  const m = SECTION.exec(section);
  if (!m)
    return void 0;
  const whole = (m[2] ?? "").replace(/,+$/, ""), decimals = m[3] ?? "", before = literal(m[1]), after = literal(m[5]);
  if (whole.length + decimals.length > 50)
    return void 0;
  const commas = (m[2] ?? "").length - whole.length + (m[4] ?? "").length;
  const percents = [...(m[1] + m[5]).matchAll(PARTS)].filter(([part]) => part === "%").length;
  const unit = /[\p{L}\p{N}\p{Sc}%]/u.test(before + after), least = whole.replaceAll(",", "").replace(/^[^0]+/, "").length;
  return (n) => {
    const [, first, rest, exponent] = /^(\d)\.(\d+)e(.+)$/.exec(Math.abs(n).toExponential(14)), digits = first + rest;
    const keep = Number(exponent) + 1 + 2 * percents - 3 * commas + decimals.length;
    const rounded = keep < 0 ? 0n : BigInt(digits.slice(0, keep)) + (digits[keep] >= "5" ? 1n : 0n);
    if (!rounded && !/0/.test(whole + decimals))
      return void 0;
    const all = (rounded + "0".repeat(Math.max(0, keep - digits.length))).padStart(decimals.length + 1, "0"), point = all.length - decimals.length;
    let fraction2 = all.slice(point);
    while (fraction2.length > decimals.lastIndexOf("0") + 1 && fraction2.endsWith("0"))
      fraction2 = fraction2.slice(0, -1);
    let integer = all.slice(0, point).replace(/^0+(?=\d)/, "").padStart(least, "0");
    const tail = fraction2 && `.${fraction2}`;
    if (!unit && Number(integer + tail) === Math.abs(n))
      return void 0;
    if (whole.includes(","))
      for (let i = integer.length - 3; i > 0; i -= 3)
        integer = `${integer.slice(0, i)},${integer.slice(i)}`;
    return before + integer + tail + after;
  };
}
function numberFormat(id, custom) {
  const code = custom ?? BUILT_IN[Number(id)] ?? "General", sections = [""];
  if (code.length > 255)
    return () => void 0;
  for (const [part] of code.matchAll(PARTS))
    if (part === ";")
      sections.push("");
    else
      sections[sections.length - 1] += part;
  if (sections.some((s) => /^(?:\[[^\]]*\])*\[[<>=]/.test(s)))
    return () => void 0;
  const [positive, negative, zero] = sections.map(readSection);
  return (n) => {
    if (n === 0 && sections.length > 2)
      return zero?.(n)?.trim();
    if (n < 0 && sections.length > 1)
      return negative?.(n)?.trim();
    const shown = positive?.(n)?.trim();
    return shown && n < 0 ? `-${shown}` : shown;
  };
}

// packages/extract/dist/xlsx.js
var damaged = (what) => new Error(`${what} Open the file in Excel and save it again.`);
var round = (x) => {
  const r = Math.round(x);
  return r - x === 0.5 && r % 2 ? r - 1 : r;
};
var pad = (n, width = 2) => String(n).padStart(width, "0");
var fraction = (ms) => ms ? `.${pad(ms, 3)}000` : "";
function pythonFloat(x) {
  if (x !== 0 && (Math.abs(x) < 1e-4 || Math.abs(x) >= 1e16))
    return x.toExponential().replace(/e([+-])(\d)$/, "e$10$2");
  return Number.isInteger(x) ? `${x}.0` : String(x);
}
var DAY = 864e5;
function pythonDate(serial, date1904, duration) {
  if (duration) {
    const ms2 = round(serial * DAY), days = Math.floor(ms2 / DAY), rest = ms2 - days * DAY;
    const clock = `${Math.floor(rest / 36e5)}:${pad(Math.floor(rest / 6e4) % 60)}:${pad(Math.floor(rest / 1e3) % 60)}${fraction(rest % 1e3)}`;
    return days ? `${days} day${Math.abs(days) === 1 ? "" : "s"}, ${clock}` : clock;
  }
  let day = Math.floor(serial);
  const ms = round((serial - day) * DAY);
  const at = (t2) => {
    const d = new Date(t2);
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${fraction(d.getUTCMilliseconds())}`;
  };
  if (serial >= 0 && serial < 1 && ms < DAY)
    return at(ms);
  if (serial > 0 && serial < 60 && !date1904)
    day++;
  const t = (date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + day * DAY + ms;
  const year = new Date(t).getUTCFullYear();
  if (!(year >= 1 && year <= 9999))
    return "#VALUE!";
  return `${new Date(t).toISOString().slice(0, 10)} ${at(t)}`;
}
function isoDate(s) {
  const m = /^(\d{4}-\d\d-\d\d)?T?(?:(\d\d:\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?)?Z?/.exec(s);
  const time = m[2] && `${m[2]}:${m[3] ?? "00"}${fraction(Number((m[4] ?? "").padEnd(3, "0")))}`;
  return [m[1], time].filter(Boolean).join(" ") || s;
}
var BUILTIN_DATES = /* @__PURE__ */ new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
var isDate = (format) => /(?<![_\\])[dmhys]/i.test(format.split(";")[0].replace(/"[^"]*"|\[(?!hh?\]|mm?\]|ss?\])[^\]]*\]/g, ""));
var isDuration = (format) => /\[(?:hh?|mm?|ss?)\]/i.test(format.split(";")[0]);
function readStyles(xml) {
  const custom = /* @__PURE__ */ new Map(), known = /* @__PURE__ */ new Map(), out = [];
  let inXfs = false;
  parseXml(xml, {
    open(name, attr) {
      if (name === "x:numFmt")
        custom.set(attr("numFmtId") ?? "", attr("formatCode") ?? "");
      else if (name === "x:cellXfs")
        inXfs = true;
      else if (name === "x:xf" && inXfs) {
        const id = attr("numFmtId") ?? "0", format = custom.get(id);
        const date2 = () => format === void 0 ? BUILTIN_DATES.has(Number(id)) : isDate(format);
        if (!known.has(id))
          known.set(id, !date2() ? numberFormat(id, format) : (format === void 0 ? id === "46" : isDuration(format)) ? "duration" : "date");
        out.push(known.get(id));
      }
    },
    close(name) {
      if (name === "x:cellXfs")
        inXfs = false;
    }
  });
  return out;
}
function readStrings(xml) {
  const out = [];
  let text = "", phonetic = false, inT = false;
  parseXml(xml, {
    open(name) {
      if (name === "x:si")
        text = "";
      else if (name === "x:rPh")
        phonetic = true;
      inT = name === "x:t" && !phonetic;
    },
    text(s) {
      if (inT)
        text += s;
    },
    close(name) {
      inT = false;
      if (name === "x:rPh")
        phonetic = false;
      else if (name === "x:si")
        out.push(text.replaceAll("x005F_", ""));
    }
  });
  return out;
}
function position(ref) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref);
  if (!m)
    throw damaged(`"${ref.slice(0, 20)}" is not a cell reference.`);
  let column = 0;
  for (const c of m[1].toUpperCase())
    column = column * 26 + c.charCodeAt(0) - 64;
  return [Number(m[2]), column];
}
function readSheet(xml, render, charge) {
  const rows = /* @__PURE__ */ new Map();
  const merges = [];
  let row = 0, column = 0, noValue = 0, type = "n", style = 0, value = "", inline = "";
  let hasFormula = false, phonetic = false, reading = "";
  parseXml(xml, {
    open(name, attr) {
      reading = name;
      if (name === "x:row") {
        row = Number(attr("r") ?? row + 1);
        column = 0;
      } else if (name === "x:c") {
        const ref = attr("r");
        if (ref)
          [row, column] = position(ref);
        else
          column++;
        type = attr("t") ?? "n";
        style = Number(attr("s") ?? 0);
        value = inline = "";
        hasFormula = false;
      } else if (name === "x:f")
        hasFormula = true;
      else if (name === "x:rPh")
        phonetic = true;
      else if (name === "x:mergeCell")
        merges.push(attr("ref") ?? "");
    },
    text(s) {
      if (reading === "x:v")
        value += s;
      else if (reading === "x:t" && !phonetic)
        inline += s;
    },
    close(name) {
      reading = "";
      if (name === "x:rPh")
        phonetic = false;
      if (name !== "x:c")
        return;
      if (hasFormula && !value && type !== "str")
        noValue++;
      const shown = type === "inlineStr" ? inline.trim() : value && render(type, style, value).trim();
      charge(shown.length);
      let cells = rows.get(row);
      if (!shown) {
        cells?.delete(column);
        return;
      }
      if (!cells)
        rows.set(row, cells = /* @__PURE__ */ new Map());
      cells.set(column, shown);
    }
  });
  let work = 0;
  for (const ref of merges) {
    const [from, to = from] = ref.split(":");
    const [r1, c1] = position(from), [r2, c2] = position(to);
    const tall = r2 - r1 >= rows.size;
    for (const r of tall ? [...rows.keys()] : Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i)) {
      work++;
      const cells = rows.get(r);
      if (!cells || r < r1 || r > r2)
        continue;
      for (const c of [...cells.keys()]) {
        work++;
        if (c >= c1 && c <= c2 && (r !== r1 || c !== c1))
          cells.delete(c);
      }
    }
    if (work > 5e7)
      throw damaged("The sheet has too many merged ranges to read.");
  }
  return { rows, noValue };
}
function rawCells(xml, title, render, charge) {
  let out = "", newRow = true;
  const parts = xml.split(/<(?:\w+:)?(row|c)(?=[\s/>])/);
  for (let i = 1; i < parts.length; i += 2) {
    if (parts[i] === "row") {
      newRow = true;
      continue;
    }
    const cell = parts[i + 1], end = cell.indexOf(">");
    if (cell[end - 1] === "/")
      continue;
    const head = cell.slice(0, end), body = cell.slice(end + 1);
    const type = /\bt="(\w+)"/.exec(head)?.[1] ?? "n";
    let shown;
    if (type === "inlineStr") {
      const [first, ...rest] = body.split(/<\/(?:\w+:)?is>/)[0].split(/<(?:\w+:)?rPh[\s>]/);
      shown = decodeEntities([first, ...rest.map((s) => s.split(/<\/(?:\w+:)?rPh>/)[1] ?? "")].join("").replace(/<[^>]*>/g, ""));
    } else {
      const value = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(body)?.[1];
      shown = value ? render(type, Number(/\bs="(\d+)"/.exec(head)?.[1] ?? 0), decodeEntities(value)) : "";
    }
    if (!shown.trim())
      continue;
    charge(shown.length + (newRow ? title.length : 0));
    out += newRow ? `[${title}] ${shown} ` : `${shown} `;
    newRow = false;
  }
  return out;
}
async function readXlsx(data) {
  const zip = openZip(data);
  const main = [...(await relationships(zip, "")).values()].find((r) => r.type === "officeDocument")?.target ?? "xl/workbook.xml";
  const sheets = [];
  let date1904 = false, isWorkbook = false;
  parseXml(await readXml(zip, main) ?? "<none/>", {
    open(name, attr) {
      if (name === "x:workbook")
        isWorkbook = true;
      else if (name === "x:workbookPr")
        date1904 = /^(1|true)$/.test(attr("date1904") ?? "");
      else if (name === "x:sheet")
        sheets.push({ title: attr("name") ?? "", id: attr(":id") ?? "" });
    }
  });
  if (!isWorkbook)
    throw new Error("The file holds no workbook. Open it in Excel and save it as .xlsx.");
  const related = await relationships(zip, main);
  const part = async (type) => {
    const target = [...related.values()].find((r) => r.type === type)?.target;
    return target === void 0 ? null : readXml(zip, target);
  };
  const stringsXml = await part("sharedStrings"), stylesXml = await part("styles");
  const strings2 = stringsXml === null ? [] : readStrings(stringsXml);
  const styles = stylesXml === null ? [] : readStyles(stylesXml);
  const render = (type, style, value) => {
    if (type === "s") {
      const s = strings2[Number(value)];
      if (s === void 0)
        throw damaged(`A cell refers to shared text ${value.slice(0, 20)}, which does not exist.`);
      return s;
    }
    if (type === "b")
      return Number(value) ? "True" : "False";
    if (type === "d")
      return isoDate(value);
    if (type !== "n")
      return value;
    const n = Number(value);
    if (!Number.isFinite(n))
      throw damaged(`A number cell holds "${value.slice(0, 20)}".`);
    const format = styles[style];
    if (typeof format === "string")
      return pythonDate(n, date1904, format === "duration");
    const stored = /[.eE]/.test(value) ? pythonFloat(n) : value.trim().replace(/^\+/, "").replace(/^(-?)0+(?=\d)/, "$1");
    const shown = format?.(n);
    return shown === void 0 ? stored : /^\(.*\)$/s.test(shown) ? `${stored} ${shown}` : `${stored} (${shown})`;
  };
  const lines2 = [], unread = [];
  const charge = textLimit(), chargeRaw = textLimit();
  let raw = "", noValue = 0;
  for (const { title, id } of sheets) {
    const rel = related.get(id);
    if (rel?.type === "chartsheet") {
      unread.push(`chart sheet "${title}"`);
      continue;
    }
    const xml = rel ? await readXml(zip, rel.target) : null;
    if (xml === null)
      throw damaged(`The sheet "${title}" is missing from the file.`);
    const sheet = readSheet(xml, render, charge);
    for (const [, cells] of [...sheet.rows].sort((a, b) => a[0] - b[0])) {
      const shown = [...cells].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      if (!shown.length)
        continue;
      charge(title.length);
      lines2.push(`[${title}] ${shown.join(" | ")}`);
    }
    raw += rawCells(xml, title, render, chargeRaw);
    noValue += sheet.noValue;
  }
  const holdText = async (parts) => {
    for (const n of zip.names.filter((name) => parts.test(name))) {
      if (/<(?:\w+:)?t(?:\s[^>]*)?>\s*[^<\s]/.test(await readXml(zip, n)))
        return true;
    }
    return false;
  };
  if (await holdText(/^xl\/comments.*\.xml$/))
    unread.push("comments");
  if (await holdText(/^xl\/drawings\/[^/]*\.xml$/))
    unread.push("text boxes");
  const warnings = unread.length ? [`Not read: ${unread.join(", ")}. A fact found only there will look unsupported.`] : [];
  if (noValue)
    warnings.push(`Formula cells without a saved result: ${noValue}. They were not read. Open the file in Excel and save it again.`);
  return { lines: lines2, raw, warnings };
}

// packages/extract/dist/eml.js
var MAX_PARTS_DEEP = 20;
function binary(data) {
  let s = "";
  for (let i = 0; i < data.length; i += 8192)
    s += String.fromCharCode(...data.subarray(i, i + 8192));
  return s;
}
function bytes(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++)
    out[i] = s.charCodeAt(i);
  return out;
}
function decodeCharset(data, charset) {
  if (/^(us-)?ascii$|^utf-?8$/i.test(charset))
    return decodeText(data).text;
  let decoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    throw new Error(`The email uses the character set "${charset.slice(0, 40)}", which cannot be read. Save the message again as UTF-8.`);
  }
  return decoder.decode(data);
}
function fromBase64(s) {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  return atob(clean.length % 4 === 1 ? clean.slice(0, -1) : clean);
}
var fromQuoted = (s) => s.replace(/=\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
function parsePart(source) {
  const headers = [];
  let at = 0;
  while (at < source.length) {
    let end = source.indexOf("\n", at);
    if (end < 0)
      end = source.length;
    const line = source.slice(at, end);
    if (!line) {
      at = end + 1;
      break;
    }
    const colon = line.indexOf(":");
    if (/^[ \t]/.test(line) && headers.length)
      headers[headers.length - 1][1] += line;
    else if (colon > 0 && /^[!-9;-~]+$/.test(line.slice(0, colon)))
      headers.push([line.slice(0, colon), line.slice(colon + 1)]);
    else if (!(at === 0 && line.startsWith("From ")))
      break;
    at = end + 1;
  }
  return { headers: headers.map(([k, v]) => [k, v.replace(/^[ \t]+/, "")]), body: source.slice(at) };
}
var header = (p, name) => p.headers.find(([k]) => k.toLowerCase() === name)?.[1] ?? "";
var parameter = (value, name) => {
  const m = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^\\s;]+))`, "i").exec(value);
  return m?.[1] ?? m?.[2] ?? "";
};
var contentType = (p) => /^[^\s;]+\/[^\s;]+/.exec(header(p, "content-type"))?.[0].toLowerCase() ?? "text/plain";
function subparts(p) {
  const mark = `--${parameter(header(p, "content-type"), "boundary")}`;
  if (mark === "--")
    return [];
  const parts = [];
  let open;
  for (const line of p.body.split("\n")) {
    if (line.startsWith(mark)) {
      const rest = line.slice(mark.length).trimEnd();
      if (rest === "--") {
        open = void 0;
        break;
      }
      if (rest === "") {
        parts.push(open = []);
        continue;
      }
    }
    open?.push(line);
  }
  return parts.map((l) => parsePart(l.join("\n")));
}
function leaves(p, alternative, depth, out) {
  const type = contentType(p);
  if (!type.startsWith("multipart/"))
    out.push({ part: p, type, alternative });
  else if (depth === MAX_PARTS_DEEP)
    throw new Error(`The email nests parts more than ${MAX_PARTS_DEEP} levels deep. Save its text as a .txt file.`);
  else
    for (const sub of subparts(p))
      leaves(sub, alternative || type === "multipart/alternative", depth + 1, out);
  return out;
}
function bodyText(p) {
  const encoding = header(p, "content-transfer-encoding").trim().toLowerCase();
  const raw = encoding === "base64" ? fromBase64(p.body) : encoding === "quoted-printable" ? fromQuoted(p.body) : p.body;
  return decodeCharset(bytes(raw), parameter(header(p, "content-type"), "charset") || "ascii").replace(/\r\n?/g, "\n");
}
var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\xA0", ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201C", rdquo: "\u201D", hellip: "\u2026", euro: "\u20AC", pound: "\xA3", sect: "\xA7", copy: "\xA9", reg: "\xAE", trade: "\u2122", bull: "\u2022" };
function htmlText(html) {
  let out = "";
  for (let i = 0; i < html.length; ) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt).replace(/\s+/g, " ");
    const comment = html.startsWith("<!--", lt);
    const name = /^\/?[a-z][a-z0-9]*/i.exec(html.slice(lt + 1, lt + 20))?.[0].toLowerCase() ?? "";
    if (!name && !comment && !/[!?]/.test(html[lt + 1] ?? "")) {
      out += "<";
      i = lt + 1;
      continue;
    }
    const close = comment ? "-->" : /^(style|script|title)$/.test(name) ? `</${name}` : "";
    const from = close ? html.slice(lt).search(new RegExp(close, "i")) : 0;
    const end = from < 0 ? -1 : html.indexOf(">", lt + from);
    if (end < 0)
      break;
    if (/^\/?(p|div|br|tr|li|h[1-6]|table|ul|ol|blockquote|hr|body|section|article|header|footer|pre)$/.test(name))
      out += "\n";
    else if (/^\/?t[dh]$/.test(name))
      out += " ";
    i = end + 1;
  }
  return out.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{1,10}));/gi, (all, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : Number(dec ?? 0);
    return name ? ENTITIES[name.toLowerCase()] ?? all : code > 0 && code <= 1114111 ? String.fromCodePoint(code) : all;
  });
}
function decodeWords(s) {
  return s.replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?[^?\s]*\?=)/gi, "$1").replace(/=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi, (_, charset, kind, text) => decodeCharset(bytes(kind.toLowerCase() === "b" ? fromBase64(text) : fromQuoted(text.replace(/_/g, " "))), charset.split("*")[0]));
}
var MONTHS2 = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
var ZONES = { UT: "+0000", UTC: "+0000", GMT: "+0000", Z: "+0000", AST: "-0400", ADT: "-0300", EST: "-0500", EDT: "-0400", CST: "-0600", CDT: "-0500", MST: "-0700", MDT: "-0600", PST: "-0800", PDT: "-0700" };
function date(value) {
  const m = /^\s*(?:[a-z]+,?\s+)?(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4}|\d\d)\s+(\d{1,2}):(\d\d)(?::(\d\d))?(?:\s+([+-]\d{4}|[a-z]+))?/i.exec(value);
  const month = m ? MONTHS2.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0)
    return value;
  const n = Number(m[3]), year = m[3].length === 4 ? n : n + (n > 68 ? 1900 : 2e3);
  const day = new Date(Date.UTC(year, month, Number(m[1])));
  if (day.getUTCMonth() !== month || Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59)
    return value;
  const zone = m[7] ?? "", offset = /^[+-]/.test(zone) ? zone : ZONES[zone.toUpperCase()] ?? "-0000";
  const name = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase();
  return `${DAYS[day.getUTCDay()]}, ${m[1].padStart(2, "0")} ${name} ${year} ${m[4].padStart(2, "0")}:${m[5]}:${m[6] ?? "00"} ${offset}`;
}
function splitAddresses(value) {
  const out = [];
  let quoted = false, comment = 0, angle = false, item = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "\\" && (quoted || comment)) {
      item += comment ? "" : c + (value[i + 1] ?? "");
      i++;
      continue;
    }
    if (c === '"' && !comment)
      quoted = !quoted;
    else if (!quoted && c === "(") {
      comment++;
      continue;
    } else if (!quoted && comment && c === ")") {
      comment--;
      continue;
    }
    if (comment)
      continue;
    if (!quoted && c === "<")
      angle = true;
    else if (!quoted && c === ">")
      angle = false;
    if (!quoted && !angle && c === ":")
      return null;
    if (!quoted && !angle && c === ",") {
      out.push(item);
      item = "";
    } else
      item += c;
  }
  return [...out, item].map((s) => s.trim()).filter(Boolean);
}
function addresses(value) {
  const items = splitAddresses(value);
  let dropped = false;
  const shown = items?.map((item) => {
    const m = /^((?:"(?:[^"\\]|\\.)*"|[^"<>;])*)<([^<>]*)>\s*(.*)$/s.exec(item) ?? /^()([^\s<>;"]+@[^\s<>;"]+)\s*(.*)$/s.exec(item);
    if (!m)
      return decodeWords(item);
    const name = decodeWords(m[1].replace(/"((?:[^"\\]|\\.)*)"/g, (_, q) => ` ${q.replace(/\\(.)/g, "$1")} `)).trim().replace(/\s+/g, " ");
    const quoted = /[()<>@,:;.\\"[\]]/.test(name) ? `"${name.replace(/[\\"]/g, "\\$&")}"` : name;
    if (m[3])
      dropped = true;
    return `${quoted ? `${quoted} <${m[2].trim()}>` : m[2].trim()}${m[3] ? ", <>" : ""}`;
  });
  return { text: shown ? shown.join(", ") : decodeWords(value), dropped };
}
async function readEml(data) {
  const message = parsePart(binary(data).replace(/^\xef\xbb\xbf/, "").replace(/\r\n?/g, "\n"));
  const head = [], warnings = [];
  for (const [name, value] of message.headers) {
    const kind = name.toLowerCase();
    if (!["from", "to", "cc", "subject", "date"].includes(kind))
      continue;
    const text2 = decodeText(bytes(value)).text;
    if (kind === "subject")
      head.push(`${name}: ${decodeWords(text2)}`);
    else if (kind === "date")
      head.push(`${name}: ${date(text2)}`);
    else {
      const list3 = addresses(text2);
      head.push(`${name}: ${list3.text}`);
      if (list3.dropped)
        warnings.push(`Some addresses in the ${name} line were not read, because they are not separated by commas. A fact found only there will look unsupported.`);
    }
  }
  const parts = leaves(message, false, 0, []);
  const inline = parts.filter(({ part }) => !/^\s*attachment/i.test(header(part, "content-disposition")));
  const body = inline.find((p) => p.type === "text/plain") ?? inline.find((p) => p.type === "text/html");
  if (!head.length && !body?.part.body.trim())
    throw new Error("This is not an email message. Export the message as .eml again, or save its text as .txt.");
  const text = body ? body.type === "text/html" ? htmlText(bodyText(body.part)) : bodyText(body.part) : "";
  const unread = parts.filter((p) => p !== body && !(inline.includes(p) && (p.type.startsWith("image/") || p.alternative && p.type.startsWith("text/")))).map(({ part, type }) => decodeWords(parameter(header(part, "content-disposition"), "filename") || parameter(header(part, "content-type"), "name")) || type);
  if (unread.length)
    warnings.push(`Attachments not read: ${unread.join(", ")}. Save them next to the email as files of their own.`);
  return { lines: head.concat(splitLines(text)), raw: text, warnings };
}

// packages/extract/dist/pdf.js
var MAX_DRAWN_BYTES = 100 * 1024 * 1024;
var MAX_PAGES = 5e3;
var EACH = 1e3;
var MAX_ITEMS = 5e5;
var latin1 = (data) => new TextDecoder("latin1").decode(data);
var once = (read) => {
  const known = /* @__PURE__ */ new Map();
  return (s) => {
    if (!known.has(s))
      known.set(s, read(s));
    return known.get(s);
  };
};
var references = (s = "") => [...s.matchAll(/(\d{1,10})\s{1,9}\d{1,5}\s{1,9}R\b/g)].map((m) => Number(m[1]));
async function checkStreams(data) {
  const text = latin1(data);
  const objects = [...text.matchAll(/(?<!\d)(\d{1,10})\s{1,9}\d{1,5}\s{1,9}obj\b/g)].map((m) => ({ id: Number(m[1]), start: m.index + m[0].length }));
  const bodies = new Map(objects.map(({ id, start }, i) => [id, text.slice(start, objects[i + 1]?.start)])), sizes = /* @__PURE__ */ new Map(), draws = /* @__PURE__ */ new Map();
  let total = 0, end = 0, packed = 0, next = 0, last = -1;
  for (let at = text.indexOf("stream"); at >= 0; at = text.indexOf("stream", at + 6)) {
    const from = at + 6 + (/^\r?\n/.exec(text.slice(at + 6, at + 8))?.[0].length ?? 0);
    if (end >= 0 && end < from)
      end = text.indexOf("endstream", from);
    const to = end < 0 ? data.length : end - (/\r?\n$|\r$/.exec(text.slice(Math.max(from, end - 2), end))?.[0].length ?? 0);
    let part = data.subarray(from, to);
    for (let layer = 0; layer < 8 && part.length > 2 && (part[0] & 15) === 8 && (part[0] << 8 | part[1]) % 31 === 0; layer++) {
      if (!layer && (packed += part.length) > data.length)
        throw new Error("The PDF is damaged: its streams overlap. Get a new copy, or export it to text.");
      part = await inflate(part, MAX_INFLATED_BYTES, "deflate").catch(() => new Uint8Array());
      const image = /\/Subtype\s*\/Image\b/.test(text.slice(Math.max(0, at - 1e3), at).split("obj").pop());
      if (!part || (total += image ? part.length / 25 : part.length) > MAX_INFLATED_BYTES)
        throw new Error("The PDF unpacks to more than 200 MB. Split it, or export it to text.");
    }
    if (text.startsWith("end", at - 3))
      continue;
    while (next < objects.length && objects[next].start <= at)
      next++;
    const object = objects[next - 1];
    if (!object)
      continue;
    if (object.start !== last) {
      sizes.set(object.id, 0);
      draws.set(object.id, /* @__PURE__ */ new Set());
    }
    last = object.start;
    bodies.set(object.id, text.slice(object.start, at));
    sizes.set(object.id, Math.max(sizes.get(object.id), part.length));
    for (const m of latin1(part).matchAll(/\/([^\s/<>()[\]%]{1,127})\s{1,9}Do\b/g))
      draws.get(object.id).add(m[1]);
    const head = text.slice(Math.max(object.start, at - 1e3), at);
    if (/\/ObjStm\b/.test(head)) {
      const inner = latin1(part), first = Number(/\/First\s+(\d+)/.exec(head)?.[1]);
      const places = inner.slice(0, first).trim().split(/\s+/).map(Number);
      for (let i = 1; i < places.length; i += 2)
        bodies.set(places[i - 1], inner.slice(first + places[i], i + 2 < places.length ? first + places[i + 2] : void 0));
    }
  }
  const value = (body, key) => {
    const at = body.indexOf(`/${key}`), rest = at < 0 ? "" : body.slice(at + key.length + 1), id = /^\s*(\d{1,10})\s+\d{1,5}\s+R\b/.exec(rest)?.[1];
    return id ? bodies.get(Number(id)) ?? "" : rest;
  };
  const list3 = once(references), isForm = once((body) => /\/Form\b/.test(body));
  const drawings = once((resources) => new Map([...value(resources, "XObject").split(">>", 1)[0].matchAll(/\/([^\s/<>()[\]%]+)\s+(\d{1,10})\s+\d{1,5}\s+R\b/g)].map((m) => [m[1], Number(m[2])])));
  const known = /* @__PURE__ */ new Map();
  const drawnBy = (id, inherited = "", level = 0) => {
    if (known.has(id))
      return known.get(id);
    known.set(id, Infinity);
    const body = bodies.get(id) ?? "", resources = value(body, "Resources") || inherited;
    const names = drawings(resources);
    const own = references(/\/Contents\s*(\[[^\]]*|\d+\s+\d+\s+R)/.exec(body)?.[1]);
    const contents = own.length === 1 && !sizes.has(own[0]) ? list3(bodies.get(own[0]) ?? "") : own;
    let bytes2 = EACH;
    for (const stream of sizes.has(id) ? [id] : contents) {
      bytes2 += 1 + (sizes.get(stream) ?? 0);
      for (const name of draws.get(stream) ?? []) {
        const form = names.get(name);
        if (form !== void 0 && isForm(bodies.get(form) ?? ""))
          bytes2 += level < 100 ? drawnBy(form, resources, level + 1) : Infinity;
      }
    }
    known.set(id, bytes2);
    return bytes2;
  };
  return (page) => drawnBy(page);
}
async function readPdf(data) {
  const drawnBy = await checkStreams(data), charge = textLimit();
  await import("./pdf.worker-EAMRAUXO.mjs");
  const pdfjs = await import("./pdf-OGOF3OEA.mjs");
  const fontMaps = /* @__PURE__ */ new Set();
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    // a copy: pdf.js takes the buffer away from its owner
    verbosity: 0,
    isEvalSupported: false,
    enableXfa: false,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    disableRange: true,
    disableStream: true,
    disableAutoFetch: true,
    isOffscreenCanvasSupported: false,
    CMapReaderFactory: class {
      async fetch({ name }) {
        fontMaps.add(name);
        throw new Error("not available");
      }
    }
  });
  try {
    const pdf = await task.promise.catch((e) => {
      throw new Error(e.name === "PasswordException" ? "The PDF is password-protected. Remove the password, or export it to text." : "The PDF is damaged or is not a PDF. Get a new copy, or export it to text.");
    });
    const lines2 = [], empty = [];
    let raw = "", drawn = 0, items = 0;
    if (pdf.numPages > MAX_PAGES)
      throw new Error("The PDF has more than 5,000 pages. Split it, or export it to text.");
    for (let n = 1; n <= pdf.numPages; n++) {
      drawn += drawnBy((await pdf.getPage(n)).ref?.num ?? 0);
      if (drawn > MAX_DRAWN_BYTES)
        throw new Error("The PDF draws more than 100 MB of page content, counting shared content each time it is used. Split it, or export it to text.");
    }
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      let line = "", hasText = false;
      const reader = page.streamTextContent().getReader();
      for (let r = await reader.read(); !r.done; r = await reader.read())
        for (const item of r.value.items) {
          if (++items > MAX_ITEMS)
            throw new Error("The PDF holds more than 500,000 separate pieces of text. Split it, or export it to text.");
          if (!("str" in item))
            continue;
          charge(item.str.length);
          raw += item.str;
          line += item.str;
          hasText ||= !!item.str.trim();
          if (item.hasEOL) {
            lines2.push(line.trim());
            line = "";
          }
        }
      lines2.push(line.trim());
      if (!hasText)
        empty.push(n);
      page.cleanup();
    }
    if (fontMaps.size)
      throw new Error(`The PDF uses font encodings that cannot be read here (${[...fontMaps].slice(0, 3).join(", ")}). Export it to text or .docx.`);
    if (!raw.trim())
      throw new Error("The PDF holds no text, only images. Run text recognition (OCR) on it, or give the original document.");
    const warnings = empty.length ? [`Pages without text: ${empty.slice(0, 20).join(", ")}${empty.length > 20 ? " and more" : ""}. If they are scans, run text recognition (OCR) on them.`] : [];
    return { lines: lines2.filter(Boolean), raw, warnings };
  } finally {
    await task.destroy();
  }
}

// packages/extract/dist/index.js
var ExtractError = class extends Error {
  file;
  constructor(file, message) {
    super(`${file}: ${message}`);
    this.file = file;
    this.name = "ExtractError";
  }
};
var SUPPORTED = [".docx", ".xlsx", ".eml", ".txt", ".md", ".pdf"];
var MAX_FILE_BYTES = 50 * 1024 * 1024;
var TOO_LARGE = "The file is larger than 50 MB. Split it, or convert it to text.";
var MAX_SEGMENTS = 2e5;
var MIN_COVERAGE = 0.98;
async function readText(data) {
  const { text, replaced } = decodeText(data);
  if (text.includes("\0"))
    throw new Error("This is not a plain text file, or it is UTF-16 without a byte order mark. Save it as UTF-8 text.");
  return { lines: splitLines(text), raw: text, warnings: replaced ? ["Some bytes are not valid UTF-8 and were replaced. Save the file as UTF-8."] : [] };
}
var READERS = {
  ".docx": readDocx,
  ".xlsx": readXlsx,
  ".eml": readEml,
  ".pdf": readPdf,
  ".txt": readText,
  ".md": readText
};
async function extractBytes(name, data) {
  name = name.normalize("NFC");
  try {
    if (data.length > MAX_FILE_BYTES)
      throw new Error(TOO_LARGE);
    const read = READERS[/\.[a-z0-9]+$/.exec(name.toLowerCase())?.[0] ?? ""];
    if (!read)
      throw new Error(`This file type is not supported. Convert it to one of: ${SUPPORTED.join(", ")}.`);
    const { lines: lines2, raw, warnings } = await read(data);
    const segs = segments(lines2);
    if (segs.length > MAX_SEGMENTS)
      throw new Error("The file gives more than 200,000 segments. Split it into smaller files.");
    const share = coverage(raw, segs);
    const percent = (Math.floor(share * 1e3) / 10).toFixed(1);
    if (share < MIN_COVERAGE)
      throw new Error(`Only ${percent}% of the file's text could be read, so facts in the rest would look unsupported. Copy the missing part into a plain paragraph or table, or save the file as text.`);
    if (share < 1)
      warnings.push(`${percent}% of the file's text was read. A fact found only in the rest will look unsupported.`);
    if (!segs.length)
      warnings.push("The file holds no text.");
    return { name, bytes: data.length, sha256: sha256(data), segments: segs, coverage: share, warnings: warnings.map((w) => `${name}: ${w}`) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new ExtractError(name, message === "Invalid string length" ? TOO_MUCH_TEXT : message);
  }
}

// packages/extract/dist/node.js
async function list2(dir, prefix = "", out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory() && !hidden(name))
      await list2(join(dir, entry.name), `${name}/`, out);
    else
      out.push(name);
  }
  return out;
}
var hidden = (name) => /(^|\/)(\.|~\$)[^/]*$/.test(name);
var LeavesFolder = class extends ExtractError {
};
async function loadSources(dir) {
  const out = { sources: {}, files: {}, paths: {}, skipped: [], warnings: [] };
  let root, names;
  try {
    root = await realpath(dir);
    names = (await list2(root)).sort().map((n) => [n.normalize("NFC"), n]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  } catch (e) {
    throw new ExtractError(dir, `The folder cannot be read (${e.code}). Check the path and its permissions.`);
  }
  for (const [name, onDisk] of names) {
    if (hidden(name)) {
      out.skipped.push({ name, reason: "Hidden and temporary files are not read.", unreadable: false });
      continue;
    }
    const supported = SUPPORTED.some((e) => name.toLowerCase().endsWith(e));
    try {
      const path = await realpath(join(root, onDisk)).catch(() => {
        throw new ExtractError(name, "The file cannot be opened. Check its permissions, or replace the link with the file.");
      });
      const inside2 = relative(root, path);
      if (inside2 === ".." || inside2.startsWith(`..${sep}`) || isAbsolute(inside2)) {
        throw new LeavesFolder(name, "This is a link to a place outside the folder. Replace it with a copy of the file, or remove it.");
      }
      const info = await stat(path);
      if (info.isDirectory()) {
        out.skipped.push({ name, reason: "This is a link to a folder. Its files are read under their own names.", unreadable: false });
        continue;
      }
      if (!supported) {
        out.skipped.push({ name, reason: `This file type is not supported. Supported types: ${SUPPORTED.join(", ")}.`, unreadable: false });
        continue;
      }
      if (!info.isFile())
        throw new ExtractError(name, "This is not a regular file. Replace it with a copy of the file.");
      if (info.size > MAX_FILE_BYTES)
        throw new ExtractError(name, TOO_LARGE);
      if (Object.hasOwn(out.sources, name))
        throw new ExtractError(name, "Another file has the same name, written with other Unicode characters, and was read instead. Rename one of them.");
      const data = await readFile(path).catch(() => {
        throw new ExtractError(name, "The file cannot be opened. Check its permissions.");
      });
      const file = await extractBytes(name, data);
      out.sources[name] = file.segments;
      out.files[name] = { sha256: file.sha256, bytes: file.bytes };
      out.paths[name] = path;
      out.warnings.push(...file.warnings);
    } catch (e) {
      if (e instanceof LeavesFolder || !(e instanceof ExtractError))
        throw e;
      out.skipped.push({ name, reason: e.message, unreadable: supported });
    }
  }
  if (!Object.keys(out.sources).length) {
    const why = out.skipped.filter((s) => s.unreadable).slice(0, 3).map((s) => s.reason).join(" ");
    throw new ExtractError(dir, `No source file could be read. ${why || `Supported types: ${SUPPORTED.join(", ")}.`}`);
  }
  return out;
}

// packages/mcp/src/store.ts
var Fail = class extends Error {
};
var sha2562 = (data) => createHash("sha256").update(data).digest("hex");
var projectDir = (fallback = process.cwd()) => realpathSync(process.env["CLAUDE_PROJECT_DIR"] || fallback);
var inside = (root, path) => {
  const r = relative2(root, path);
  return r !== ".." && !r.startsWith(`..${sep2}`) && !isAbsolute2(r);
};
function readBoard(root, id) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Fail("Invalid blackboard_id. Pass the ID exactly as bb_list shows it.");
  let store, statePath, raw;
  try {
    store = realpathSync(join2(root, ".blackboard"));
    statePath = realpathSync(join2(root, ".blackboard", id, "state.json"));
  } catch {
    throw new Fail(`Blackboard not found: ${id}. Call bb_list to see available boards.`);
  }
  if (!inside(root, store) || !inside(store, statePath) || basename(statePath) !== "state.json") {
    throw new Fail(`Blackboard ${id} is a link that leaves .blackboard/ or the project directory. Replace it with a real folder under .blackboard/.`);
  }
  let json, loaded;
  try {
    raw = readFileSync(statePath);
    json = JSON.parse(raw.toString("utf8"));
    loaded = loadBoard(json, "mcp");
  } catch {
    throw new Fail(`state.json of blackboard ${id} cannot be read as a board. Retry if a write was in progress, otherwise restore the file.`);
  }
  return { id, dir: dirname(statePath), statePath, hash: sha2562(raw), json, board: loaded.board, embedded: loaded.sources };
}
function readSidecar(dir) {
  try {
    const path = join2(dir, "kasauti.json"), info = lstatSync(path);
    if (!info.isFile() || info.size > 64 * 2 ** 20) return null;
    const json = JSON.parse(readFileSync(path, "utf8"));
    return typeof json === "object" && json !== null ? json : null;
  } catch {
    return null;
  }
}
async function resolveSources(root, board, dir) {
  if (dir === void 0) {
    if (!Object.keys(board).length) throw new Fail("No source text. Pass sources_dir, or register documents with bb_add_document.");
    return { sources: board, dir: null, skipped: [], warnings: [] };
  }
  let real;
  try {
    real = realpathSync(resolve(root, dir));
  } catch {
    throw new Fail("sources_dir does not exist. Pass a folder inside the project that holds the source documents.");
  }
  if (!inside(root, real)) throw new Fail("sources_dir is outside the project directory. Copy the documents into the project and pass that folder.");
  if (!statSync(real).isDirectory()) throw new Fail("sources_dir is not a folder. Pass the folder that holds the source documents.");
  const loaded = await loadSources(real);
  return { ...loaded, dir: relative2(root, real).split(sep2).join("/") || "." };
}
async function check(root, id, sourcesDir) {
  const stored = readBoard(root, id);
  const remembered = readSidecar(stored.dir)?.sources_dir;
  const src = await resolveSources(root, stored.embedded, sourcesDir ?? (typeof remembered === "string" ? remembered : void 0));
  return { ...stored, src, result: assay(stored.board, src.sources, { files: src.files }) };
}
function writeAtomic(path, data, mode = 420, beforeRename) {
  const tmp = join2(dirname(path), `.kasauti-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, data, { flag: "wx", mode });
    beforeRename?.();
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export {
  HEADING_ONLY_NOTE,
  VERSION,
  assay,
  gate,
  safeContext,
  meaningOf,
  explainFlags,
  LIMITS,
  toSidecar,
  checkAnswer,
  Fail,
  sha2562 as sha256,
  projectDir,
  readBoard,
  readSidecar,
  resolveSources,
  check,
  writeAtomic
};
