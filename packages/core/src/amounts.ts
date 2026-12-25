// How people write amounts in an answer. Used by checkAnswer only: the assay of a board follows the reference and does not read these forms.
import { visible } from "./tokens.js";

const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const TO_19 = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const NUMBER_WORD = new RegExp(`\\b(?:(${TENS.slice(2).join("|")})(?:[\\s-](${TO_19.slice(1, 10).join("|")}))?|(${TO_19.slice(2).join("|")})|(one)(?=[\\s-](?:year|month|week|hour|hundred|thousand|million|billion|lakh|crore|per\\s?cent)))\\b`, "gi");

/** The same text with number words, European decimals, clock times and financial years in one form. For comparison, never for display. */
export const plain = (text: string): string =>
  visible(text)
    .replace(NUMBER_WORD, (_, ten, unit, small, one) => String(one ? 1 : small ? TO_19.indexOf(small.toLowerCase()) : TENS.indexOf(ten.toLowerCase()) * 10 + (unit ? TO_19.indexOf(unit.toLowerCase()) : 0)))
    .replace(/\b(\d)[\s-]hundred\b(?:(?:\s+and)?\s+(\d{1,2})\b(?![.,]\d))?/gi, (_, h, rest) => String(h * 100 + Number(rest ?? 0)))
    .replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})+,\d{1,2}(?![\d,])/g, (n) => n.replaceAll(".", "").replace(",", "."))
    .replace(/(?<![\d.,])(\d+),(\d{1,2})(?![\d,]|\.\d)/g, "$1.$2")
    .replace(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?([ap])\.?m\b\.?/gi, (_, h, m, half) => `${(h % 12) + (half.toLowerCase() === "p" ? 12 : 0)}:${m ?? "00"}`)
    .replace(/\b((?:19|20)\d\d)([-–/])(\d\d)\b(?![-–/\d])/g, (all, year, dash, next) => (Number(next) === (year % 100) + 1 ? `${year}${dash}${year.slice(0, 2)}${next}` : all));

export interface Amount {
  written: string;
  /** The number as written. */
  shown: number;
  /** In the unit's base: years count as months, weeks as days, a date as month * 100 + day. */
  value: number;
  unit: string;
}

const N = "(\\d[\\d,]*(?:\\.\\d+)?|(?<![\\w.])\\.\\d+)", MAG = "(thousand|million|billion|trillion|lakhs?|lacs?|crores?|cr|[bmt]n|mm|[kmb])?(?![\\p{L}\\p{N}_])";
const SCALE: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, mm: 1e6, mn: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12, tn: 1e12, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };
const SIGN = "(₹|\\$|€|£|(?<![\\p{L}\\p{N}_])(?:Rs\\.?|INR|USD|EUR|GBP))", NAME = "(rupees?|dollars?|euros?|pounds?|INR|USD|EUR|GBP)\\b";
const PERCENT = new RegExp(`${N}\\s?(%|per\\s?cent\\b|bps\\b|basis points\\b)`, "giu");
const MONEY = new RegExp(`${SIGN}\\s?${N}(?:\\s?${MAG})?`, "giu"), MONEY_NAMED = new RegExp(`${N}(?:\\s?${MAG})?\\s${NAME}`, "giu");
const TIME = new RegExp(`${N}(?:\\s*\\(\\d+\\))?[\\s-](?:(?:business|working|calendar|consecutive|full)\\s)?(year|month|week|day|hour|minute)s?\\b`, "giu");
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const MONTH_DAY = new RegExp(`\\b${MONTH}\\s(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.,]?\\d)`, "g"), DAY_MONTH = new RegExp(`(?<![\\d.,:])(\\d{1,2})(?:st|nd|rd|th)?(?:\\sof)?[\\s-]${MONTH}(?![a-z])`, "g");
const NUMERIC_DATE = /(?<![\d./-])(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})([./-])(\d{1,2})\5(?:\d{4}|\d\d))(?![\d./-]\d)/g;

const number = (s: string) => Number(s.replaceAll(",", ""));
const currency = (s: string) => (/₹|rs|inr|rup/i.test(s) ? "₹" : /\$|usd|dol/i.test(s) ? "$" : /€|eur/i.test(s) ? "€" : "£");
const scale = (s: string | undefined) => (s ? SCALE[s.toLowerCase()]! : 1);
const PER_TIME: Record<string, [string, number]> = { year: ["month", 12], month: ["month", 1], week: ["day", 7], day: ["day", 1], hour: ["hour", 1], minute: ["minute", 1] };

/** Every number of the text that has a unit, a currency or a month beside it. */
export function amounts(text: string): Amount[] {
  const out: Amount[] = [], add = (written: string, shown: number, value: number, unit: string) => { out.push({ written: written.trim(), shown, value, unit }); };
  for (const m of text.matchAll(PERCENT)) { const n = number(m[1]!); add(m[0], n, /^b/i.test(m[2]!) ? n / 100 : n, "%"); }
  for (const m of text.matchAll(MONEY)) { const n = number(m[2]!); add(m[0], n, n * scale(m[3]), currency(m[1]!)); }
  for (const m of text.matchAll(MONEY_NAMED)) { const n = number(m[1]!); add(m[0], n, n * scale(m[2]), currency(m[3]!)); }
  for (const m of text.matchAll(TIME)) { const n = number(m[1]!), [unit, factor] = PER_TIME[m[2]!.toLowerCase()]!; add(m[0], n, n * factor, unit); }
  const date = (written: string, month: number, day: number) => { if (month >= 1 && month <= 12 && day >= 1 && day <= 31) add(written, day, month * 100 + day, "date"); };
  const named = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  for (const m of text.matchAll(MONTH_DAY)) date(m[0], named(m[1]!), Number(m[2]));
  for (const m of text.matchAll(DAY_MONTH)) date(m[0], named(m[2]!), Number(m[1]));
  return out;
}

/** For each value in the documents, the units it has there. "" when it also stands without one. */
export function uses(segments: string[]): Map<number, Set<string>> {
  const map = new Map<number, Set<string>>(), add = (value: number, unit: string) => { const set = map.get(value); if (set) set.add(unit); else map.set(value, new Set([unit])); };
  for (const s of segments) {
    let rest = s.replace(/\b\d{1,2}:\d\d\b/g, " "); // the 30 of 5:30 is not an amount
    for (const a of amounts(s)) { add(a.value, a.unit); rest = rest.replace(a.written, " "); }
    for (const m of rest.matchAll(new RegExp(`${N}(?:\\s?${MAG})?`, "giu"))) add(number(m[1]!) * scale(m[2]), "");
    for (const m of s.matchAll(NUMERIC_DATE)) {
      const pairs = m[1] ? [[m[2], m[3]]] : [[m[4], m[6]], [m[6], m[4]]]; // 02/03/2026 may be either order
      for (const [month, day] of pairs) add(Number(month) * 100 + Number(day), "date");
    }
  }
  return map;
}

/** "1.5 lakh" as "150000" where the documents have that number, so that the two forms compare as one. */
export const expand = (text: string, known: (n: number) => boolean): string =>
  text.replace(new RegExp(`${N}\\s?${MAG}`, "giu"), (all, n: string, mag?: string) => (mag && known(number(n) * scale(mag)) ? String(number(n) * scale(mag)) : all));

/** "$1.19 million" as [1.19, 1e6, 2]: the number, its scale and its decimals. */
export function* scaled(text: string): Generator<[number, number, number]> {
  for (const m of text.matchAll(new RegExp(`${N}\\s?${MAG}`, "giu"))) if (m[2]) yield [number(m[1]!), scale(m[2]), m[1]!.split(".")[1]?.length ?? 0];
}

export const grouped = (n: number): string => String(n).replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ",");
