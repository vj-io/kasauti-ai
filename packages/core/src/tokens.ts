// Tokens: canonical numbers and folded words. Port of reference/kasauti.py, "tokens".
import { roundHalfEven } from "./util.js";

const STOP = new Set(
  ("the a an of to in and or for on at by with is are was were be been as that this which it its from shall will " +
    "may not no any all such each other than under per into their there has have had if then so also only upon " +
    "within without between both more less").split(" "),
);

const MAG = new Map<string, number>([
  ["thousand", 1e3], ["k", 1e3], ["million", 1e6], ["mm", 1e6], ["m", 1e6], ["billion", 1e9], ["bn", 1e9], ["b", 1e9],
  ["lakh", 1e5], ["lakhs", 1e5], ["crore", 1e7], ["crores", 1e7],
]);

// Python's \d and \b are Unicode-aware; JavaScript's are not. \p{Nd} and the lookahead restore that.
const NUM = /\$?\s?(\p{Nd}[\p{Nd},]*(?:\.\p{Nd}+)?)\s?(%|per\s?cent|percent|bps|basis points|thousand|million|billion|lakhs?|crores?|[kKmMbB]{1,2}(?![\p{L}\p{N}_]))?/giu;
const WORD = /[A-Za-z][A-Za-z'-]+/g;

/** "५" -> "5". Unicode digit blocks are contiguous runs of ten. */
function asciiDigit(ch: string): string {
  const cp = ch.codePointAt(0)!;
  let start = cp;
  while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
  return String((cp - start) % 10);
}

/** Same text as the reference's _fmt(): integers bare, other values as Python's repr(round(f, 6)). */
export function formatNumber(f: number): string {
  const nearest = Math.round(f);
  if (Math.abs(f - nearest) < 1e-9) return BigInt(nearest).toString();
  const r = roundHalfEven(f, 6);
  if (Number.isInteger(r)) return `${r}.0`;
  if (r < 1e-4) return r.toExponential().replace(/e-(\d)$/, "e-0$1");
  return String(r);
}

/** Canonical numeric literals. "$94 million" equals "$94,000,000"; "25 bps" equals "0.25%". */
export function numbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(NUM)) {
    const raw = m[1]!.replaceAll(",", "").replace(/[^\x00-\x7f]/gu, asciiDigit);
    const unit = (m[2] ?? "").toLowerCase().replaceAll(" ", "");
    const f = Number(raw);
    if (!Number.isFinite(f * 1e9)) continue; // hundreds of digits: not a quantity
    const add = (prefix: string, v: number) => out.add(prefix + formatNumber(v));
    const mag = MAG.get(unit);
    if (unit === "%" || unit.startsWith("per")) { add("%", f); add("#", f); }
    else if (unit === "bps" || unit === "basispoints") { add("#", f); add("%", f / 100); add("#", f / 100); }
    else if (mag !== undefined) { add("#", f * mag); add("#", f); }
    else add("#", f);
  }
  return out;
}

/** Strip diacritics so "Zürich" and "Zurich" compare equal. */
export const fold = (text: string): string => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

export function words(text: string): Set<string> {
  const out = new Set<string>();
  for (const [w] of fold(text).matchAll(WORD)) {
    const l = w.toLowerCase();
    if (w.length > 2 && !STOP.has(l)) out.add(l);
  }
  return out;
}

export function toks(text: string): Set<string> {
  const out = numbers(text);
  for (const w of words(text)) out.add(w);
  return out;
}

/** Numbers worth checking: two or more characters. Skips list markers such as "(1)". Sorted. */
export const hardNumbers = (text: string): string[] =>
  [...numbers(text)].filter((t) => t[0] === "#" && t.length > 2).sort();
