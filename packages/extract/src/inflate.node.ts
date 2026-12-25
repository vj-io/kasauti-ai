// Node. Browsers get inflate.browser.ts through the "imports" map in package.json.
import { inflateRawSync, inflateSync } from "node:zlib";

/** Inflate, stopping as soon as the output passes `limit` bytes; the result is then null. Throws on damaged data. */
export async function inflate(data: Uint8Array, limit: number, format: "deflate-raw" | "deflate"): Promise<Uint8Array | null> {
  try {
    return (format === "deflate" ? inflateSync : inflateRawSync)(data, { maxOutputLength: Math.max(limit, 1) });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") return null;
    throw e;
  }
}
