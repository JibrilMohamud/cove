// Reader transport and archive expansion are separate safety limits.
export const MAX_READER_EPUB_BYTES = 60 * 1024 * 1024;

export class EpubReadError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Bound actual bytes, including when a response has no Content-Length.
 * For identity-encoded known-length objects, avoid retaining a second full copy.
 */
export async function readReaderEpub(response: Response, knownSize?: number) {
  const limit = MAX_READER_EPUB_BYTES;
  const header = response.headers.get("content-length");
  const declared =
    knownSize ??
    (!response.headers.get("content-encoding") && header !== null ? Number(header) : undefined);
  if (declared !== undefined && (!Number.isSafeInteger(declared) || declared < 0)) {
    await response.body?.cancel();
    throw new EpubReadError(400, "Invalid EPUB content length.");
  }
  if (declared !== undefined && declared > limit) {
    await response.body?.cancel();
    throw new EpubReadError(413, "This EPUB exceeds the 60 MiB reading download limit.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new EpubReadError(400, "The EPUB download was empty.");
  const chunks: Uint8Array[] = [];
  let out = declared === undefined ? undefined : new Uint8Array(declared);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = size + value.byteLength;
      if (next > limit)
        throw new EpubReadError(413, "This EPUB exceeds the 60 MiB reading download limit.");
      if (declared !== undefined && next > declared)
        throw new EpubReadError(400, "EPUB content length mismatch.");
      if (!out && next > 8 * 1024 * 1024) {
        out = new Uint8Array(limit);
        let offset = 0;
        for (const chunk of chunks) {
          out.set(chunk, offset);
          offset += chunk.byteLength;
        }
        chunks.length = 0;
      }
      if (out) out.set(value, size);
      else chunks.push(value);
      size = next;
    }
    if (!size || (declared !== undefined && size !== declared))
      throw new EpubReadError(400, "The EPUB download was empty or truncated.");
    if (!out) {
      out = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
    }
    return out.subarray(0, size);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function readerEpubArrayBuffer(response: Response): Promise<ArrayBuffer> {
  const bytes = await readReaderEpub(response);
  return bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
}
