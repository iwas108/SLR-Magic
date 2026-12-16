import { describe, expect, it } from 'vitest';
import {
  assertPdfishEnabled,
  assertWithinPdfishBatchCap,
  planAcquisitionOrder,
  resolveOversizedPdfMaxBytes,
} from '../fulltext/acquisition-hierarchy';

describe('acquisition-hierarchy', () => {
  it('resolves configurable oversized PDF threshold up to 250 MiB', () => {
    expect(resolveOversizedPdfMaxBytes()).toBe(50 * 1024 * 1024);
    expect(resolveOversizedPdfMaxBytes(0)).toBe(1 * 1024 * 1024);
    expect(resolveOversizedPdfMaxBytes(120)).toBe(120 * 1024 * 1024);
    expect(resolveOversizedPdfMaxBytes(999)).toBe(250 * 1024 * 1024);
  });

  it('enforces disabled-by-default PDFish guard and 2x batch cap', () => {
    expect(
      assertPdfishEnabled({
        enabled: false,
        maxFileSizeMb: 50,
        maxTotalMultiplier: 2,
        timeoutMs: 30000,
      }).ok
    ).toBe(false);

    expect(
      assertPdfishEnabled({
        enabled: true,
        baseUrl: '',
        maxFileSizeMb: 50,
        maxTotalMultiplier: 2,
        timeoutMs: 30000,
      }).ok
    ).toBe(false);

    expect(
      assertPdfishEnabled({
        enabled: true,
        baseUrl: 'http://127.0.0.1:5000',
        maxFileSizeMb: 50,
        maxTotalMultiplier: 2,
        timeoutMs: 30000,
      }).ok
    ).toBe(true);

    expect(assertWithinPdfishBatchCap(100 * 1024 * 1024, 50, 2).ok).toBe(true);
    expect(assertWithinPdfishBatchCap(100 * 1024 * 1024 + 1, 50, 2).ok).toBe(false);
  });

  it('plans acquisition priority order: Official OA -> Local PDF -> External PDFish', () => {
    expect(
      planAcquisitionOrder({
        hasDoi: true,
        hasLocalPdf: true,
        pdfishConfig: {
          enabled: false,
          maxFileSizeMb: 50,
          maxTotalMultiplier: 2,
          timeoutMs: 30000,
        },
      })
    ).toEqual(['OFFICIAL_OA', 'LOCAL_PDF']);

    expect(
      planAcquisitionOrder({
        hasDoi: false,
        hasLocalPdf: false,
        pdfishConfig: {
          enabled: true,
          baseUrl: 'http://127.0.0.1:5000',
          maxFileSizeMb: 50,
          maxTotalMultiplier: 2,
          timeoutMs: 30000,
        },
      })
    ).toEqual(['LOCAL_PDF', 'EXTERNAL_PDFISH']);
  });
});
