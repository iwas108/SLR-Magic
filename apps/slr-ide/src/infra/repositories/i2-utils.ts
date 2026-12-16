import crypto from 'node:crypto';
import { generateUlid } from '@/domain/shared/ulid';

export function ulid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

export function normalizeDoi(doi: string | null | undefined): string | null {
  if (!doi) return null;
  const d = doi.trim().toLowerCase();
  const clean = d.replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '').trim();
  return clean || null;
}

export function normalizeTitle(t: string | null | undefined): string {
  if (!t) return '';
  return t.toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}
