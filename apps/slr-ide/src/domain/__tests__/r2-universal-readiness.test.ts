import { describe, expect, it } from 'vitest';
import {
  derivePrismaColumn,
  SOURCE_DATABASES,
} from '@/domain/identification/types';
import { parseBibtex, parseRis } from '@/domain/identification/ris-bibtex-parser';
import { autoMapCsvColumns } from '@/domain/identification/csv-parser';
import {
  getReviewTypeStagePreset,
  validateProjectWorkflowConfig,
} from '@/domain/project/workflow-config';
import { isEligibleSeedRecord } from '@/domain/snowballing/snowball-engine';
import { isLocalHostUrl } from '@/domain/llm/model-profile-policy';
import { isRetryableErrorCode } from '@/domain/screening/retry-policy';

describe('R2 Universal SLR Domain Hardening', () => {
  it('supports biomedical & custom databases in PRISMA column derivation', () => {
    expect(SOURCE_DATABASES).toContain('PubMed / MEDLINE');
    expect(SOURCE_DATABASES).toContain('Embase');
    expect(SOURCE_DATABASES).toContain('Cochrane CENTRAL');
    expect(derivePrismaColumn('S1', 'PubMed / MEDLINE')).toBe('DATABASES');
    expect(derivePrismaColumn('S1', 'Custom Specialty DB')).toBe('DATABASES');
    expect(derivePrismaColumn('GS1', 'Google Scholar')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('MANUAL', 'Manual')).toBe('OTHER_METHODS');
  });

  it('parses multi-paragraph RIS AB/N2 and skips BibTeX @string/@preamble/@comment', () => {
    const ris = [
      'TY  - JOUR',
      'TI  - Clinical Trial A',
      'AB  - Background paragraph.',
      'N2 - Methods paragraph.',
      'ER  -',
    ].join('\n');
    const risRows = parseRis(ris);
    expect(risRows).toHaveLength(1);
    expect(risRows[0]?.abstract).toBe('Background paragraph. Methods paragraph.');

    const bib = [
      '@string{jmlr = {Journal of Machine Learning Research}}',
      '@preamble{"Preamble"}',
      '@article{key2025,',
      '  title = {A Study with \\{Escaped\\} Braces},',
      '  author = {Alice Smith and Bob Jones},',
      '  year = {2025},',
      '  note = {Funded by NIH}',
      '}',
    ].join('\n');
    const bibRows = parseBibtex(bib);
    expect(bibRows).toHaveLength(1);
    expect(bibRows[0]?.title).toContain('Escaped');
    expect(bibRows[0]?.citationCount).toBe('');
  });

  it('maps PubMed CSV PMID/PMCID and Journal/Book columns', () => {
    const mapping = autoMapCsvColumns(['Title', 'PMID', 'Journal/Book', 'Publication Year']);
    expect(mapping.dbRecordId).toBe('PMID');
    expect(mapping.venue).toBe('Journal/Book');
  });

  it('validates snowballing stage toggle and Stage 1 seed fallback when stage2 is disabled', () => {
    const rapid = getReviewTypeStagePreset('RAPID_REVIEW');
    expect(rapid.stage3).toBe(false);
    expect(rapid.snowballing).toBe(false);

    const cfg = validateProjectWorkflowConfig({
      reviewType: 'SCOPING_REVIEW',
      domainContext: 'clinical',
      enabledStages: { stage1: true, stage2: false, stage3: false, stage4: true, snowballing: false },
    });
    expect(cfg.ok).toBe(true);
    if (cfg.ok) {
      expect(cfg.value.enabledStages.stage2).toBe(false);
      expect(cfg.value.enabledStages.snowballing).toBe(false);
    }

    expect(isEligibleSeedRecord({ id: 'r1', humanStage1Decision: 'INCLUDE', stage2Enabled: false })).toBe(true);
    expect(isEligibleSeedRecord({ id: 'r2', humanStage1Decision: 'INCLUDE', stage2Enabled: true })).toBe(false);
  });

  it('recognizes RFC 1918 LAN IPs as local and retries HTTP_429/HTTP_5XX/IDLE_TIMEOUT/NETWORK_ERROR', () => {
    expect(isLocalHostUrl('http://192.168.0.193:11434')).toBe(true);
    expect(isLocalHostUrl('http://10.0.1.25:8080')).toBe(true);
    expect(isLocalHostUrl('http://172.16.5.10:11434')).toBe(true);
    expect(isLocalHostUrl('https://api.openai.com')).toBe(false);

    expect(isRetryableErrorCode('HTTP_429')).toBe(true);
    expect(isRetryableErrorCode('HTTP_5XX')).toBe(true);
    expect(isRetryableErrorCode('IDLE_TIMEOUT')).toBe(true);
    expect(isRetryableErrorCode('NETWORK_ERROR')).toBe(true);
  });
});
