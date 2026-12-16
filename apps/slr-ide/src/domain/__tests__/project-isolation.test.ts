import { describe, expect, it } from 'vitest';
import {
  assertProjectScope,
  DEFAULT_PDFISH_CONFIG,
  parseProjectPdfishConfig,
  validateDomainContext,
  validateHostingMode,
} from '../project/project-isolation';
import { createProjectEntity, renameProjectEntity } from '../project/project';

const VALID_ULID = '01J123456789ABCDEFGHJKMNPR';

describe('project-isolation & Project entity v2 fields', () => {
  it('validates domain context slugs cleanly', () => {
    expect(validateDomainContext(undefined)).toEqual({ ok: true, value: 'general' });
    expect(validateDomainContext('   ')).toEqual({ ok: true, value: 'general' });
    expect(validateDomainContext('Biomedical_Clinical')).toEqual({
      ok: true,
      value: 'biomedical_clinical',
    });
    expect(validateDomainContext('-invalid')).toMatchObject({ ok: false });
    expect(validateDomainContext('bad space!')).toMatchObject({ ok: false });
  });

  it('validates hosting mode cleanly', () => {
    expect(validateHostingMode(undefined)).toEqual({ ok: true, value: 'loopback' });
    expect(validateHostingMode('')).toEqual({ ok: true, value: 'loopback' });
    expect(validateHostingMode('LAN')).toEqual({ ok: true, value: 'lan' });
    expect(validateHostingMode('public')).toMatchObject({ ok: false });
  });

  it('parses pdfish config with safe defaults and caps', () => {
    expect(parseProjectPdfishConfig(null)).toEqual(DEFAULT_PDFISH_CONFIG);
    expect(parseProjectPdfishConfig('  ')).toEqual(DEFAULT_PDFISH_CONFIG);
    expect(parseProjectPdfishConfig('{bad json')).toEqual(DEFAULT_PDFISH_CONFIG);
    expect(parseProjectPdfishConfig(JSON.stringify({ maxFileSizeMb: 999 }))).toEqual(
      DEFAULT_PDFISH_CONFIG
    );
    const valid = parseProjectPdfishConfig(
      JSON.stringify({
        enabled: true,
        baseUrl: 'http://127.0.0.1:4100',
        maxFileSizeMb: 120,
        maxTotalMultiplier: 2,
        timeoutMs: 15000,
      })
    );
    expect(valid.enabled).toBe(true);
    expect(valid.maxFileSizeMb).toBe(120);
  });

  it('enforces assertProjectScope', () => {
    expect(() => assertProjectScope('p1', 'p1', 'record')).not.toThrow();
    expect(() => assertProjectScope('p1', 'p2', 'record')).toThrow(
      /Cross-project isolation violation on record/
    );
  });

  it('validates v2 fields in createProjectEntity and renameProjectEntity', () => {
    expect(
      createProjectEntity({
        id: 'bad-id',
        name: 'Test',
        nowIso: '2026-01-01T00:00:00Z',
      }).ok
    ).toBe(false);

    expect(
      createProjectEntity({
        id: VALID_ULID,
        name: '   ',
        nowIso: '2026-01-01T00:00:00Z',
      }).ok
    ).toBe(false);

    expect(
      createProjectEntity({
        id: VALID_ULID,
        name: 'Test',
        description: 'x'.repeat(1001),
        nowIso: '2026-01-01T00:00:00Z',
      }).ok
    ).toBe(false);

    expect(
      createProjectEntity({
        id: VALID_ULID,
        name: 'Test',
        domainContext: 'bad slug!',
        nowIso: '2026-01-01T00:00:00Z',
      }).ok
    ).toBe(false);

    expect(
      createProjectEntity({
        id: VALID_ULID,
        name: 'Test',
        hostingMode: 'invalid' as 'loopback',
        nowIso: '2026-01-01T00:00:00Z',
      }).ok
    ).toBe(false);

    const created = createProjectEntity({
      id: VALID_ULID,
      name: 'Clinical Review',
      domainContext: 'biomedical_clinical',
      hostingMode: 'lan',
      nowIso: '2026-01-01T00:00:00Z',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(
      renameProjectEntity(created.value, {
        name: '   ',
        nowIso: '2026-01-02T00:00:00Z',
      }).ok
    ).toBe(false);
    expect(
      renameProjectEntity(created.value, {
        name: 'Updated',
        description: 'x'.repeat(1001),
        nowIso: '2026-01-02T00:00:00Z',
      }).ok
    ).toBe(false);
    expect(
      renameProjectEntity(created.value, {
        name: 'Updated',
        domainContext: 'bad!',
        nowIso: '2026-01-02T00:00:00Z',
      }).ok
    ).toBe(false);
    expect(
      renameProjectEntity(created.value, {
        name: 'Updated',
        hostingMode: 'bad' as 'loopback',
        nowIso: '2026-01-02T00:00:00Z',
      }).ok
    ).toBe(false);

    const renamed = renameProjectEntity(created.value, {
      name: 'Clinical Review v2',
      nowIso: '2026-01-02T00:00:00Z',
    });
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.value.domainContext).toBe('biomedical_clinical');
      expect(renamed.value.hostingMode).toBe('lan');
    }

    const legacyShape = {
      id: VALID_ULID,
      name: 'Legacy',
      description: 'Desc',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const renamedLegacy = renameProjectEntity(legacyShape, {
      name: 'Legacy 2',
      description: 'Updated',
      nowIso: '2026-01-02T00:00:00Z',
    });
    expect(renamedLegacy.ok).toBe(true);
    if (renamedLegacy.ok) {
      expect(renamedLegacy.value.domainContext).toBe('general');
      expect(renamedLegacy.value.hostingMode).toBe('loopback');
    }
  });
});
