// Number formats: what a spreadsheet shows for a number that it stores. Percent, fixed decimals, thousands separators,
// scaling commas ("0.0,," shows millions) and the text beside them. Dates are in xlsx.ts.

/** Formats that a file may name without giving their code. 5 to 8 and 41 to 44 also show the currency of the reader's country, which is not in the file. */
const BUILT_IN: Record<number, string> = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%" };
for (const id of [5, 6, 37, 38, 41, 42]) BUILT_IN[id] = "#,##0;(#,##0)";
for (const id of [7, 8, 39, 40, 43, 44]) BUILT_IN[id] = "#,##0.00;(#,##0.00)";

/** Quoted or escaped text, a space as wide as a character, a fill character, a currency, a colour. */
const TEXT = String.raw`"[^"]*"|\\[^]|[_*][^]|\[\$[^\]]*\]|\[(?:black|blue|cyan|green|magenta|red|white|yellow|color ?\d+)\]`;
const BESIDE = String.raw`((?:${TEXT}|[-+%(): ]|\p{Sc})*)`;
/** One number between texts. Fractions, exponents, conditions, dates and numbers in several pieces do not match. */
const SECTION = new RegExp(String.raw`^${BESIDE}(?=\.?[#0?])([#0?][#0?,]*)?(?:\.([#0?]*)(,*))?${BESIDE}$`, "iu");

const PARTS = new RegExp(`${TEXT}|[^]`, "giu");
const literal = (s: string) => s.replace(/"([^"]*)"|\\([^])|[_*][^]|\[\$([^\]-]*)[^\]]*\]|\[[^\]]*\]/gu, (_, quoted?: string, escaped?: string, currency?: string) => quoted ?? escaped ?? currency ?? "");

function readSection(section: string): ((n: number) => string | undefined) | undefined {
  const m = SECTION.exec(section);
  if (!m) return undefined;
  const whole = (m[2] ?? "").replace(/,+$/, ""), decimals = m[3] ?? "", before = literal(m[1]!), after = literal(m[5]!);
  if (whole.length + decimals.length > 50) return undefined; // no real format has so many places, and every cell would pay for them
  const commas = (m[2] ?? "").length - whole.length + (m[4] ?? "").length;
  const percents = [...(m[1]! + m[5]!).matchAll(PARTS)].filter(([part]) => part === "%").length;
  const unit = /[\p{L}\p{N}\p{Sc}%]/u.test(before + after), least = whole.replaceAll(",", "").replace(/^[^0]+/, "").length;

  return (n) => {
    // Excel keeps 15 significant digits and rounds halves up in decimal: 1.005 shows as 1.01, though the stored double is a little less.
    const [, first, rest, exponent] = /^(\d)\.(\d+)e(.+)$/.exec(Math.abs(n).toExponential(14))!, digits = first! + rest;
    const keep = Number(exponent) + 1 + 2 * percents - 3 * commas + decimals.length;
    const rounded = keep < 0 ? 0n : BigInt(digits.slice(0, keep)) + (digits[keep]! >= "5" ? 1n : 0n);
    if (!rounded && !/0/.test(whole + decimals)) return undefined; // the cell shows no digit
    const all = (rounded + "0".repeat(Math.max(0, keep - digits.length))).padStart(decimals.length + 1, "0"), point = all.length - decimals.length;
    let fraction = all.slice(point);
    while (fraction.length > decimals.lastIndexOf("0") + 1 && fraction.endsWith("0")) fraction = fraction.slice(0, -1);
    let integer = all.slice(0, point).replace(/^0+(?=\d)/, "").padStart(least, "0");
    const tail = fraction && `.${fraction}`;
    // "1,234.50" for 1234.5 says nothing new. "₹1,234.50" does: the unit.
    if (!unit && Number(integer + tail) === Math.abs(n)) return undefined;
    if (whole.includes(",")) for (let i = integer.length - 3; i > 0; i -= 3) integer = `${integer.slice(0, i)},${integer.slice(i)}`;
    return before + integer + tail + after;
  };
}

/**
 * What a cell shows for the number `n` under a format, when that is another number or adds a unit.
 * Undefined when it adds nothing, or when the format is not understood. ".57" is given as "0.57".
 */
export function numberFormat(id: string, custom: string | undefined): (n: number) => string | undefined {
  const code = custom ?? BUILT_IN[Number(id)] ?? "General", sections = [""];
  if (code.length > 255) return () => undefined; // Excel writes no longer codes
  for (const [part] of code.matchAll(PARTS)) if (part === ";") sections.push(""); else sections[sections.length - 1] += part;
  // A condition, such as [<100], decides which section counts.
  if (sections.some((s) => /^(?:\[[^\]]*\])*\[[<>=]/.test(s))) return () => undefined;
  const [positive, negative, zero] = sections.map(readSection);
  return (n) => {
    if (n === 0 && sections.length > 2) return zero?.(n)?.trim();
    if (n < 0 && sections.length > 1) return negative?.(n)?.trim(); // the section has its own sign, or parentheses
    const shown = positive?.(n)?.trim();
    return shown && n < 0 ? `-${shown}` : shown;
  };
}
