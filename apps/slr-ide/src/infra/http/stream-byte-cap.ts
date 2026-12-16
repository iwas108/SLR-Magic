export async function readResponseBytesWithCap(
  res: Response,
  maxBytes: number,
  label = 'Payload'
): Promise<Buffer> {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`${label} exceeds ${maxBytes} B cap`);
        }
        chunks.push(Buffer.from(value));
      }
    }
    return Buffer.concat(chunks, total);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > maxBytes) {
    throw new Error(`${label} exceeds ${maxBytes} B cap`);
  }
  return bytes;
}
