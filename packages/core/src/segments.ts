// Clause-level segmentation. Port of segments() in reference/extract.py.

const SENTENCE_END = /(?<=[.;:])\s+(?=[A-Z(["“])/;

/** Length in code points, as Python's len(). */
const length = (s: string): number => {
  let n = s.length;
  for (let i = 0; i < s.length - 1; i++) {
    if (s.charCodeAt(i) >= 0xd800 && s.charCodeAt(i) < 0xdc00 && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) < 0xe000) { n--; i++; }
  }
  return n;
};

/** Split paragraphs longer than maxLen at sentence ends, packing pieces up to maxLen. */
export function segments(paragraphs: string[], maxLen = 600): string[] {
  const out: string[] = [];
  for (const p of paragraphs) {
    if (length(p) <= maxLen) { out.push(p); continue; }
    let buf = "";
    for (const s of p.split(SENTENCE_END)) {
      if (length(buf) + length(s) < maxLen) buf = `${buf} ${s}`.trim();
      else { if (buf) out.push(buf); buf = s; }
    }
    if (buf) out.push(buf);
  }
  return out;
}

/** Non-empty trimmed lines. CRLF, CR and LF give the same result. */
export const lines = (text: string): string[] =>
  text.split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
