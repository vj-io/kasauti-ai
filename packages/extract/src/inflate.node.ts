// Node. Browsers get inflate.browser.ts through the "imports" map in package.json.
import { inflateRawSync, inflateSync } from "node:zlib";

/** Inflate, stopping as soon as the output passes `limit` bytes. */
export async function inflate(data: Uint8Array, limit: number, format: "deflate-raw" | "deflate"): Promise<Uint8Array> {
  return (format === "deflate" ? inflateSync : inflateRawSync)(data, { maxOutputLength: Math.max(limit, 1) });
}
