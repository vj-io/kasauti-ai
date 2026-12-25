// Check `path:line` citations in an agent's answer against the files they point to.

export type CitationStatus = "exact" | "moved" | "unverified" | "wrong" | "missing_file" | "out_of_range";
export interface Citation {
  path: string; line: number; endLine: number; status: CitationStatus;
  /** Where the cited content actually is, when it was found. */
  foundAt: number | null; message: string;
}

// path:line, path:line-line and path:line:column, with either slash.
const CITATION = /(?<![\w/\\.-])((?:[\w@.-]{1,100}[/\\]){0,30}[\w@-][\w@.-]{0,150}\.[A-Za-z][A-Za-z0-9]{0,9}):(\d{1,7})(?:-(\d{1,7})|:\d{1,7})?(?!\w)/g;
const QUOTED = /`([^`\n]{2,200})`/g;
const NEAR = 10;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Each sentence of a line with the code its citations are compared with: its own, or that of the sentences before it that cite nothing. */
function claims(row: string): { text: string; quotes: string[] }[] {
  let waiting: string[] = [];
  // A full stop inside inline code does not end a sentence, so code is blanked before looking for the ends.
  const blank = row.replace(QUOTED, (m) => `\`${"_".repeat(m.length - 2)}\``);
  const starts = [0, ...[...blank.matchAll(/[.!?]\s+(?=[A-Z`"'(\[])/g)].map((m) => m.index + m[0].length)];
  return starts.map((from, i) => row.slice(from, starts[i + 1])).map((text) => {
    const own = [...text.matchAll(QUOTED)].map((m) => squash(m[1]!)).filter((q) => q && !new RegExp(CITATION.source).test(q));
    const cites = new RegExp(CITATION.source).test(text), quotes = own.length ? own : waiting;
    waiting = cites ? [] : [...waiting, ...own];
    return { text, quotes };
  });
}

/**
 * Compare each citation with the file it names. `read` returns the file text, or null when there is none.
 * The expected content is the inline code in the same sentence of the answer. Without any, the citation
 * can only be shown to point at an existing line, which is reported as "unverified".
 */
export function checkCitations(answer: string, read: (path: string) => string | null): Citation[] {
  const files = new Map<string, string[] | null>();
  const open = (path: string) => {
    if (!files.has(path)) files.set(path, read(path)?.split(/\r\n|\r|\n/).map(squash) ?? null);
    return files.get(path)!;
  };
  return answer.split(/\r\n|\r|\n/).flatMap(claims).flatMap(({ text: row, quotes }) => {
    const found = new Map<string, Set<number>>(); // per file, the lines that hold any of these quotes
    return [...row.matchAll(CITATION)].map((m): Citation => {
      const path = m[1]!.replaceAll("\\", "/"), line = Number(m[2]), endLine = m[3] ? Number(m[3]) : line;
      const done = (status: CitationStatus, foundAt: number | null, message: string): Citation => ({ path, line, endLine, status, foundAt, message });
      const file = open(path);
      if (!file) return done("missing_file", null, `${path} does not exist under the root.`);
      if (line < 1 || endLine < line || endLine > file.length) return done("out_of_range", null, `${path} has ${file.length} lines.`);
      if (!quotes.length) return done("unverified", null, "The line exists. The answer quotes no code to compare it with.");
      if (!found.has(path)) found.set(path, new Set(file.flatMap((l, i) => (quotes.some((q) => l.includes(q)) ? [i] : []))));
      const hits = found.get(path)!, has = (i: number) => hits.has(i);
      for (let i = line - 1; i < endLine; i++) if (has(i)) return done("exact", line, "The quoted code is on the cited line.");
      for (let d = 1; d <= NEAR; d++) {
        for (const i of [line - 1 - d, endLine - 1 + d]) if (i >= 0 && i < file.length && has(i)) return done("moved", i + 1, `The quoted code is on line ${i + 1}, ${d} ${d === 1 ? "line" : "lines"} away.`);
      }
      const [far = -1] = hits;
      return done("wrong", far < 0 ? null : far + 1, far < 0 ? `The quoted code is not in ${path}.` : `The quoted code is on line ${far + 1}, not near the cited line.`);
    });
  });
}
