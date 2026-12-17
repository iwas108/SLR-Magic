import crypto from 'node:crypto';
import type { ClockPort } from '@/application/ports';

export class SystemClock implements ClockPort {
  nowMs(): number {
    return Date.now();
  }

  nowIso(): string {
    return new Date().toISOString();
  }

  randomBytes(size: number): Uint8Array {
    return new Uint8Array(crypto.randomBytes(size));
  }
}
