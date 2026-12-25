// Read-only zip reader for docx and xlsx. Entry names are only ever compared, never used as paths.
import { inflate } from "#inflate";

export const MAX_INFLATED_BYTES = 200 * 1024 * 1024;

/** Every tag costs time and memory, however short it is. The largest real document measured has 41,000. */
const MAX_TAGS = 10_000_000;

export interface Zip { names: string[]; read(name: string): Promise<Uint8Array | null> }

const DAMAGED = "The file is damaged or incomplete. Get a new copy, or open it in Office and save it again.";

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(data: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

export function openZip(data: Uint8Array): Zip {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  if (data.length > 8 && view.getUint32(0) === 0xd0cf11e0) {
    throw new Error("The file is password-protected or in the old .doc/.xls format. Remove the password, or save it as .docx or .xlsx.");
  }
  if (data.length < 4 || view.getUint16(0) !== 0x504b) {
    throw new Error("This is not a .docx or .xlsx file, although its name says so. Open it in the program that made it and save it as .docx or .xlsx.");
  }
  let end = data.length - 22;
  while (end >= 0 && end >= data.length - 22 - 0xffff && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error(DAMAGED);

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error("The file uses the ZIP64 format, which is not supported. Open it in Office and save it again.");

  const entries = new Map<string, { flags: number; method: number; crc: number; packed: number; size: number; offset: number }>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || view.getUint32(at, true) !== 0x02014b50) throw new Error(DAMAGED);
    const nameEnd = at + 46 + view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, nameEnd));
    // Two entries with one name: Word and this reader could each read a different one.
    if (entries.has(name)) throw new Error(`The file holds two parts named "${name}". Open it in Office and save it again.`);
    entries.set(name, {
      flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), offset: view.getUint32(at + 42, true),
    });
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  let budget = MAX_INFLATED_BYTES, tags = 0;
  return {
    names: [...entries.keys()],
    async read(name) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.flags & 1) throw new Error("The file is encrypted. Remove the password and save it again.");
      if (e.size === 0xffffffff || e.packed === 0xffffffff || e.offset === 0xffffffff) throw new Error("The file uses the ZIP64 format, which is not supported. Open it in Office and save it again.");
      if (e.size > budget) throw new Error("The file unpacks to more than 200 MB. Split it, or export it to text.");
      budget -= e.size;
      if (e.offset + 30 > data.length || view.getUint32(e.offset, true) !== 0x04034b50) throw new Error(DAMAGED);
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
      const packed = data.subarray(start, start + e.packed);
      if (e.method !== 0 && e.method !== 8) throw new Error("The file uses a compression method that is not supported. Open it in Office and save it again.");
      // The declared size is the limit, so an entry that lies about its size stops there.
      const out = e.method === 0 ? packed : await inflate(packed, e.size, "deflate-raw").catch(() => { throw new Error(DAMAGED); });
      if (out?.length !== e.size || crc32(out) !== e.crc) throw new Error(DAMAGED);
      for (let i = 0; i < out.length; i++) if (out[i] === 60) tags++;
      if (tags > MAX_TAGS) throw new Error("The file holds more than 10 million XML tags, which mark its cells and paragraphs. Split it, or export it to text.");
      return out;
    },
  };
}
