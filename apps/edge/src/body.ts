const MAX_BYTES = 12 * 1024;

export async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  const bytes = new Uint8Array(MAX_BYTES);
  let used = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (used + value.byteLength > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, used);
    used += value.byteLength;
  }
  try {
    const raw: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)),
    );
    return raw;
  } catch {
    return null;
  }
}
