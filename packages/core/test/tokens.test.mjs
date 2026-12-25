// Numbers, words, rounding, segments and hashing. Expected values are worked out by hand.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { numbers, words, toks, hardNumbers, fold, formatNumber, segments, lines, sha256, roundHalfEven, compareCodePoints, utf8 } from "./helpers.mjs";

const nums = (t) => [...numbers(t)].sort();

test("every row of the token table in system-design section 2", () => {
  for (const [text, want] of [
    ["$94,000,000", ["#94000000"]],
    ["$94 million", ["#94", "#94000000"]],
    ["4.25%", ["#4.25", "%4.25"]],
    ["4.25 per cent", ["#4.25", "%4.25"]],
    ["4.25 percent", ["#4.25", "%4.25"]],
    ["425 bps", ["#4.25", "#425", "%4.25"]],
    ["425 basis points", ["#4.25", "#425", "%4.25"]],
    ["$1.2B", ["#1.2", "#1200000000"]],
    ["₹5 crore", ["#5", "#50000000"]],
    ["Section 6.56", ["#6.56"]],
  ]) assert.deepEqual(nums(text), want, text);
});

test("every unit multiplies by its own magnitude", () => {
  for (const [unit, value] of [
    ["thousand", "2000"], ["k", "2000"], ["K", "2000"], [" million", "2000000"], ["m", "2000000"], ["mm", "2000000"],
    [" billion", "2000000000"], ["b", "2000000000"], [" lakh", "200000"], [" lakhs", "200000"],
    [" crore", "20000000"], [" crores", "20000000"], ["MILLION", "2000000"],
  ]) assert.deepEqual(nums(`2${unit}`), ["#2", `#${value}`].sort(), unit);
});

test("a letter that starts a longer word is not a unit", () => {
  assert.deepEqual(nums("5 km"), ["#5"]);
  assert.deepEqual(nums("5mbps"), ["#5"]);
  assert.deepEqual(nums("5mü"), ["#5"]); // Unicode letter after the unit
  assert.deepEqual(nums("5mb"), ["#5"]); // matches [mb]{2}, which is no known unit
});

test("Indian units and digit grouping", () => {
  assert.deepEqual(nums("₹1,25,00,000"), ["#12500000"]);
  assert.deepEqual(nums("1.25 crore"), ["#1.25", "#12500000"]);
  assert.deepEqual(nums("12.5 lakh"), ["#12.5", "#1250000"]);
});

test("Devanagari and other Unicode digits read as ASCII", () => {
  assert.deepEqual(nums("५०,००० रुपये"), ["#50000"]);
  assert.deepEqual(nums("४.२५%"), ["#4.25", "%4.25"]);
  assert.deepEqual(nums("𝟗𝟒"), ["#94"]); // mathematical bold digits, a block that follows other digit blocks
  assert.deepEqual(nums("١٢"), ["#12"]);
});

test("$4.1 million equals $4,100,000 despite binary arithmetic", () => {
  assert.ok(numbers("$4.1 million").has("#4100000"));
  assert.ok(numbers("$4,100,000").has("#4100000"));
  assert.ok(numbers("25 bps").has("%0.25") && numbers("0.25%").has("%0.25"));
});

test("formatNumber: integers bare, others as Python repr(round(f, 6))", () => {
  for (const [f, want] of [
    [0, "0"], [5, "5"], [-0, "0"], [4.25, "4.25"], [0.1234567, "0.123457"], [2.0000001, "2.0"],
    [1e-10, "0"], [1e-7, "0.0"], [0.000002, "2e-06"], [0.0000949, "9.5e-05"], [0.0001, "0.0001"], [0.00001, "1e-05"],
    [1e21, "1000000000000000000000"], [123456789012.5, "123456789012.5"], [4099999.9999999995, "4100000"],
  ]) assert.equal(formatNumber(f), want, String(f));
});

test("very small and very large values", () => {
  assert.deepEqual(nums("0.000002"), ["#2e-06"]);
  assert.deepEqual(nums("1000000000000000000000"), ["#1000000000000000000000"]);
  assert.deepEqual(nums(`${"9".repeat(400)} and 7`), ["#7"]); // not a finite quantity
  assert.deepEqual(nums(`1${"0".repeat(300)}`), []); // finite, but would overflow after a unit
});

test("roundHalfEven sends exact ties to the even digit", () => {
  for (const [x, d, want] of [
    [0.125, 2, 0.12], [0.375, 2, 0.38], [0.0625, 3, 0.062], [0.1875, 3, 0.188],
    [0.625, 2, 0.62], [1.005, 2, 1], [2.6, 0, 3], [3.5, 0, 4], [0.1234, 3, 0.123], [12.25, 1, 12.2], [12.35, 1, 12.3],
  ]) assert.equal(roundHalfEven(x, d), want, `${x},${d}`);
});

test("words: three letters or more, lower-cased, folded, stop list removed", () => {
  assert.deepEqual([...words("The Borrower's Zürich co-agent shall pay an ox")].sort(), ["borrower's", "co-agent", "pay", "zurich"]);
  assert.deepEqual([...words("123 . ,")], []);
  assert.equal(fold("Zürich ﬁle ①"), "Zurich file 1");
});

test("toks is numbers and words; hardNumbers needs two characters and sorts", () => {
  assert.deepEqual([...toks("pay 5 dollars")].sort(), ["#5", "dollars", "pay"]);
  assert.deepEqual(hardNumbers("(1) pay 250, 10 or 9% of 30"), ["#10", "#250", "#30"]);
});

test("segments: boundary at 600 code points, split only at sentence ends", () => {
  const exact = "a".repeat(600), astral = "😀".repeat(600);
  assert.deepEqual(segments([exact, astral]), [exact, astral]);
  const long = `${"a".repeat(297)}. ${"B".repeat(297)}. C end.`;
  assert.deepEqual(segments([long], 600), [`${"a".repeat(297)}. ${"B".repeat(297)}.`, "C end."]);
  // 298 + 298 = 596 < 600 packs; a limit of 596 does not.
  assert.equal(segments([long], 596)[0], `${"a".repeat(297)}.`);
  assert.equal(segments([long], 597)[0], `${"a".repeat(297)}. ${"B".repeat(297)}.`);
  // Surrogate pairs count once, as Python's len() does: 6 + 5 < 12 packs.
  const [a, b, c] = [`${"😀".repeat(5)}.`, `(${"😀".repeat(3)}.`, `(${"😀".repeat(8)}.`];
  assert.deepEqual(segments([`${a} ${b} ${c}`], 12), [`${a} ${b}`, c]);
  assert.deepEqual(segments([`${a} ${b}`], 12), [`${a} ${b}`]); // 12 code points, not longer than the limit
});

test("segments: no split before lower case or without punctuation", () => {
  const p = `${"a".repeat(400)}. and ${"a".repeat(400)}`;
  assert.deepEqual(segments([p]), [p]);
  for (const sep of [". ", "; ", ": "]) assert.equal(segments([`${"a".repeat(400)}${sep}(b${"a".repeat(400)}`]).length, 2, sep);
});

test("lines: CRLF, CR and LF give the same result", () => {
  for (const eol of ["\n", "\r\n", "\r"]) assert.deepEqual(lines(`  one ${eol}${eol} two${eol}`), ["one", "two"]);
});

test("sha256 matches node:crypto for every padding length and for non-ASCII", () => {
  const ref = (s) => createHash("sha256").update(s).digest("hex");
  for (let n = 0; n <= 200; n++) assert.equal(sha256("a".repeat(n)), ref("a".repeat(n)), `length ${n}`);
  for (const s of ["é€😀\u0000", "\ud800x", "\udfff", "߿ࠀ￿𐀀", "\x7f\x80"]) assert.equal(sha256(s), ref(s), JSON.stringify(s));
  const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 31) & 255);
  assert.equal(sha256(bytes), ref(bytes));
  assert.deepEqual(utf8("a€"), Uint8Array.from([97, 0xe2, 0x82, 0xac]));
});

test("compareCodePoints orders by code point, not UTF-16 unit", () => {
  assert.ok(compareCodePoints("\uff01", "😀") < 0); // UTF-16 order would reverse this
  assert.ok(compareCodePoints("ab", "a") > 0);
  assert.equal(compareCodePoints("a", "a"), 0);
});

// Bugs and gaps found while writing these tests. Each is a failing assertion kept as a todo.
test("bn is a billion, as system-design section 2 lists", { todo: "the unit pattern [kKmMbB] cannot match bn (reference does the same)" }, () => {
  assert.ok(numbers("$2bn").has("#2000000000"));
});
test("roundHalfEven breaks ties to even at 0 places", { todo: "util.ts: returns 3 for 2.5; no caller uses 0 places" }, () => {
  assert.equal(roundHalfEven(2.5, 0), 2);
});
