// Browsers. Node 18 has no "deflate-raw" in DecompressionStream, so Node gets inflate.node.ts.

/** Inflate, stopping as soon as the output passes `limit` bytes; the result is then null. Throws on damaged data. */
export async function inflate(data: Uint8Array, limit: number, format: "deflate-raw" | "deflate"): Promise<Uint8Array | null> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > limit) { await reader.cancel(); return null; }
    chunks.push(r.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
