// Small helpers shared by the core. Pure, no platform APIs.

/** Python's round(x, d) for non-negative x: exact ties go to the even digit. */
export function roundHalfEven(x: number, d: number): number {
  const up = Number(x.toFixed(d)); // toFixed is exact, but sends ties up
  const scaled = x * 2 ** (d + 1); // exact: only the exponent changes
  if (!Number.isInteger(scaled) || scaled % 2 === 0) return up;
  const lower = x.toFixed(d + 1).slice(0, d ? -1 : -2);
  return "02468".includes(lower[lower.length - 1]!) ? Number(lower) : up;
}

/** Compare strings by code point, as Python does. `<` compares UTF-16 units. */
export function compareCodePoints(a: string, b: string): number {
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < x.length && i < y.length; i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
}

/** UTF-8 encode without depending on TextEncoder typings. Lone surrogates become U+FFFD. */
export function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

const K = new Uint32Array(64);
const H0 = new Uint32Array(8);
{
  // The constants are the fractional bits of the roots of the first primes (FIPS 180-4).
  const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
  let n = 0;
  for (let c = 2; n < 64; c++) {
    let prime = true;
    for (let i = 2; i * i <= c; i++) if (c % i === 0) { prime = false; break; }
    if (!prime) continue;
    if (n < 8) H0[n] = frac(Math.sqrt(c));
    K[n++] = frac(Math.cbrt(c));
  }
}

/** Synchronous SHA-256, hex. Synchronous because every core function is. */
export function sha256(input: string | Uint8Array): string {
  const msg = typeof input === "string" ? utf8(input) : input;
  const total = (Math.floor((msg.length + 8) / 64) + 1) * 64;
  const data = new Uint8Array(total);
  data.set(msg);
  data[msg.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, Math.floor(msg.length / 2 ** 29));
  view.setUint32(total - 4, (msg.length * 8) >>> 0);
  const h = H0.slice(), w = new Uint32Array(64);
  const rotr = (x: number, r: number) => (x >>> r) | (x << (32 - r));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3), s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = w[i - 16]! + s0 + w[i - 7]! + s1;
    }
    let [a, b, c, d, e, f, g, k] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      k = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => { h[i] = h[i]! + v; });
  }
  return Array.from(h, (v) => v.toString(16).padStart(8, "0")).join("");
}
