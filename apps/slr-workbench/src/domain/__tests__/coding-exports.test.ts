import { describe, expect, it } from 'vitest';
import {
  generateCodingLongCsv,
  generateCodingWideCsv,
  generateEvidenceSupplementCsv,
  type CodingExportPaperRecord,
} from '../coding/exports';
import type { CodebookDef } from '../coding/validate';

const SAMPLE_CODEBOOK: CodebookDef = {
  fields: [
    {
      id: 'twin_label',
      type: 'single_choice',
      codes: [{ code: 'DT_SELF', label: 'Self-labelled DT' }, { code: 'DT_UNLABELED' }],
    },
    {
      id: 'domain',
      type: 'multi_choice',
      codes: [
        { code: 'MANUF', label: 'Manufacturing' },
        { code: 'ENERGY', label: 'Energy' },
      ],
    },
    {
      id: 'runtime_measurements',
      type: 'item_list',
    },
  ],
};

const SAMPLE_RECORDS: readonly CodingExportPaperRecord[] = [
  {
    recordId: 'rec-001',
    bibtexKey: 'smith2026edge',
    coderType: 'AI',
    codebookVersion: '1.0.0',
    payload: {
      evidence: [
        {
          id: 'E1',
          quote: 'We built a self-labelled digital twin',
          location: 'p. 2',
          quote_verified: 'EXACT',
        },
        {
          id: 'E2',
          quote: 'Inference latency was 125 us',
          location: 'Table IV',
          quote_verified: 'FUZZY',
        },
      ],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'LATENCY',
              metric_verbatim: 'inference time',
              value: '125',
              unit: 'us',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              location: 'Table IV',
              evidence_ids: ['E2'],
            },
          ],
        },
      },
    },
    derived: {
      status_LATENCY: 'R',
      status_MEMORY: 'N',
      status_ENERGY: 'N',
      status_THERMAL: 'N',
      status_NETWORK: 'N',
      status_COMPUTE_UTIL: 'N',
      status_SIZE_MASS: 'N',
      lowest_twin_tier: 'MCU',
      agri_label: 'Non-agricultural',
      full_footprint: false,
      hil_flag: false,
    },
  },
  {
    recordId: 'rec-002',
    bibtexKey: 'doe2026twin',
    coderType: 'HUMAN',
    codebookVersion: '1.0.0',
    payload: {
      evidence: [],
      fields: {
        twin_label: { codes: ['DT_UNLABELED'], evidence_ids: [] },
        domain: { codes: ['ENERGY'], other_text: 'smart grid', evidence_ids: [] },
        runtime_measurements: {
          status: 'NR',
          items: [],
        },
      },
    },
    derived: {
      status_LATENCY: 'N',
      status_MEMORY: 'N',
      status_ENERGY: 'N',
      status_THERMAL: 'N',
      status_NETWORK: 'N',
      status_COMPUTE_UTIL: 'N',
      status_SIZE_MASS: 'N',
      lowest_twin_tier: 'NR',
      agri_label: 'Non-agricultural',
      full_footprint: false,
      hil_flag: false,
    },
  },
];

describe('domain/coding/exports', () => {
  it('generates a long CSV export covering codes, items, and evidence references', () => {
    const csv = generateCodingLongCsv(SAMPLE_RECORDS, SAMPLE_CODEBOOK);
    expect(csv).toContain('paper_id,bibtex_key,field_id,item_index,subfield,code,label,other_text,value,unit');
    expect(csv).toContain('rec-001,smith2026edge,twin_label,0,,DT_SELF,Self-labelled DT');
    expect(csv).toContain('rec-001,smith2026edge,runtime_measurements,1,LATENCY,inference time,,,125,us,E2');
    expect(csv).toContain('rec-002,doe2026twin,runtime_measurements,0,,NR,Not reported');
  });

  it('generates a wide CSV export with 0/1 indicators and derived variables', () => {
    const csv = generateCodingWideCsv(SAMPLE_RECORDS, SAMPLE_CODEBOOK);
    expect(csv).toContain('paper_id,bibtex_key,coder_type,codebook_version,companion_record_ids,companion_dois,twin_label,domain__MANUF,domain__ENERGY,status_LATENCY');
    expect(csv).toContain('rec-001,smith2026edge,AI,1.0.0,,,DT_SELF,1,0,R,N,N,N,N,N,N,MCU,Non-agricultural,0,0');
    expect(csv).toContain('rec-002,doe2026twin,HUMAN,1.0.0,,,DT_UNLABELED,0,1,N,N,N,N,N,N,N,NR,Non-agricultural,0,0');
  });

  it('generates an evidence supplement CSV', () => {
    const csv = generateEvidenceSupplementCsv(SAMPLE_RECORDS);
    expect(csv).toContain('paper_id,bibtex_key,field_id,code,quote,location,quote_verified');
    expect(csv).toContain('rec-001,smith2026edge,twin_label,DT_SELF,We built a self-labelled digital twin,p. 2,EXACT');
  });

  it('escapes CSV special characters and handles nullish/edge structures', () => {
    const edgeRecords: readonly CodingExportPaperRecord[] = [
      {
        recordId: 'rec-special',
        bibtexKey: 'key,"with,commas\nand\rnewlines"',
        coderType: 'AI',
        codebookVersion: '1.0.0',
        payload: {
          evidence: [
            { id: 'E_UNVERIFIED', quote: 'unverified quote', location: 'p. 1', quote_verified: 'UNVERIFIED' },
            { id: 'E_NO_STATUS', quote: 'no status quote', location: 'p. 2' },
          ],
          fields: {
            twin_label: { codes: [], evidence_ids: ['NON_EXISTENT_REF'] },
            domain: { codes: ['MANUF', 'ENERGY'], other_text: 'note "quoted", text', evidence_ids: ['E_UNVERIFIED', 'E_NO_STATUS'] },
            runtime_measurements: { status: 'CODED', items: [] },
          },
        },
        derived: {
          status_LATENCY: 'N',
          status_MEMORY: 'N',
          status_ENERGY: 'N',
          status_THERMAL: 'N',
          status_NETWORK: 'N',
          status_COMPUTE_UTIL: 'N',
          status_SIZE_MASS: 'N',
          lowest_twin_tier: 'NR',
          agri_label: 'Non-agricultural',
          full_footprint: true,
          hil_flag: true,
        },
      },
      {
        recordId: 'rec-missing-fields',
        bibtexKey: 'missing-key',
        coderType: 'HUMAN',
        codebookVersion: '1.0.0',
        payload: {
          evidence: undefined as unknown as [],
          fields: {
            twin_label: { status: 'CODED', items: [] },
            domain: { status: 'CODED', items: [] },
            runtime_measurements: {
              status: 'CODED',
              items: [{ evidence_ids: undefined as unknown as string[], value: null as unknown as string }],
            },
          },
        },
        derived: {
          status_LATENCY: 'N',
          status_MEMORY: 'N',
          status_ENERGY: 'N',
          status_THERMAL: 'N',
          status_NETWORK: 'N',
          status_COMPUTE_UTIL: 'N',
          status_SIZE_MASS: 'N',
          lowest_twin_tier: 'NR',
          agri_label: 'Non-agricultural',
          full_footprint: false,
          hil_flag: false,
        },
      },
      {
        recordId: 'rec-null-payload',
        bibtexKey: 'null-key',
        coderType: 'AI',
        codebookVersion: '1.0.0',
        payload: {
          evidence: undefined as unknown as [],
          fields: undefined as unknown as Record<string, never>,
        },
        derived: {
          status_LATENCY: 'N',
          status_MEMORY: 'N',
          status_ENERGY: 'N',
          status_THERMAL: 'N',
          status_NETWORK: 'N',
          status_COMPUTE_UTIL: 'N',
          status_SIZE_MASS: 'N',
          lowest_twin_tier: 'NR',
          agri_label: 'Non-agricultural',
          full_footprint: false,
          hil_flag: false,
        },
      },
      {
        recordId: 'rec-undef-codes',
        bibtexKey: 'undef-key',
        coderType: 'AI',
        codebookVersion: '1.0.0',
        payload: {
          evidence: [],
          fields: {
            twin_label: { codes: ['DT_SELF'], evidence_ids: undefined as unknown as string[] },
            domain: { codes: undefined as unknown as string[], evidence_ids: undefined as unknown as string[] },
          },
        },
        derived: {
          status_LATENCY: 'N',
          status_MEMORY: 'N',
          status_ENERGY: 'N',
          status_THERMAL: 'N',
          status_NETWORK: 'N',
          status_COMPUTE_UTIL: 'N',
          status_SIZE_MASS: 'N',
          lowest_twin_tier: 'NR',
          agri_label: 'Non-agricultural',
          full_footprint: false,
          hil_flag: false,
        },
      },
    ];

    const codebookWithNullCodes: CodebookDef = {
      fields: [
        { id: 'twin_label', type: 'single_choice', codes: undefined },
        { id: 'domain', type: 'multi_choice', codes: undefined },
      ],
    };

    const longCsv = generateCodingLongCsv(edgeRecords, codebookWithNullCodes);
    expect(longCsv).toContain('"note ""quoted"", text"');

    const wideCsvNull = generateCodingWideCsv(edgeRecords, codebookWithNullCodes);
    expect(wideCsvNull).toContain('undef-key');

    const wideCsv = generateCodingWideCsv(edgeRecords, SAMPLE_CODEBOOK);
    expect(wideCsv).toContain('"key,""with,commas\nand\rnewlines"""');
    expect(wideCsv).toContain(',1,1'); // full_footprint=1, hil_flag=1

    const suppCsv = generateEvidenceSupplementCsv(edgeRecords);
    expect(suppCsv).toContain('rec-special,"key,""with,commas\nand\rnewlines""",domain,MANUF,unverified quote,p. 1,UNVERIFIED');
  });
});
