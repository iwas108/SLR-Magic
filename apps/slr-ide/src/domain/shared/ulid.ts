const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_REGEX = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

export function encodeTimePart(timestampMs: number): string {
  if (!Number.isInteger(timestampMs) || timestampMs < 0 || timestampMs > 0xffffffffffff) {
    throw new Error('Timestamp must be a non-negative 48-bit integer.');
  }
  let value = timestampMs;
  const chars = new Array<string>(10);
  for (let i = 9; i >= 0; i -= 1) {
    const mod = value % 32;
    chars[i] = CROCKFORD_ALPHABET[mod] as string;
    value = (value - mod) / 32;
  }
  return chars.join('');
}

export function encodeRandomPart(randomBytes: Uint8Array): string {
  if (randomBytes.length !== 10) {
    throw new Error('ULID random component requires exactly 10 bytes.');
  }
  let bits = 0n;
  for (const byte of randomBytes) {
    bits = (bits << 8n) | BigInt(byte);
  }
  const chars = new Array<string>(16);
  for (let i = 15; i >= 0; i -= 1) {
    const idx = Number(bits & 31n);
    chars[i] = CROCKFORD_ALPHABET[idx] as string;
    bits >>= 5n;
  }
  return chars.join('');
}

export function generateUlid(timestampMs: number, randomBytes: Uint8Array): string {
  return `${encodeTimePart(timestampMs)}${encodeRandomPart(randomBytes)}`;
}

export function isValidUlid(value: string): boolean {
  return ULID_REGEX.test(value);
}
