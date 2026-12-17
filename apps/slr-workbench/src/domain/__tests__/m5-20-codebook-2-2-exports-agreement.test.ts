import { describe, expect, it } from 'vitest';
import type { CodebookDef } from '../coding/validate';
import { generateCodingLongCsv, generateCodingWideCsv, type CodingExportPaperRecord } from '../coding/exports';
import { CodingAgreementUseCases } from '../../application/use-cases/coding-agreement-use-cases';
import type { CodingRecordEntity } from '../coding/types';
import type { ProtocolRepositoryPort, CodingRepositoryPort } from '../../application/ports';

describe('M5.20 Codebook 2.2.0 (Exports and Agreement)', () => {
  const codebook220: CodebookDef = {
    version: '2.2.0',
    fields: [
      { id: 'twin_label', type: 'single_choice', codes: [{ code: 'DT_SELF' }] },
      { id: 'optimisation', type: 'multi_choice', codes: [{ code: 'QUANT' }, { code: 'NONE' }, { code: 'NR' }] },
      { id: 'hardware_units', type: 'item_list' },
      { id: 'models', type: 'item_list' },
    ],
  };

  describe('Exports (Wide and Long CSV)', () => {
    it('includes accuracy subfields in Long CSV and derived columns in Wide CSV', () => {
      const records: readonly CodingExportPaperRecord[] = [
        {
          recordId: 'rec-220',
          bibtexKey: 'author2026',
          coderType: 'AI',
          codebookVersion: '2.2.0',
          payload: {
            evidence: [{ id: 'ev1', quote: 'RMSE 1.2 on target', location: 'sec4' }],
            fields: {
              twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
              models: {
                status: 'CODED',
                items: [
                  {
                    name_verbatim: 'Model A',
                    role: 'DEPLOYED',
                    family: 'NN_CNN',
                    function: 'FORECAST',
                    model_update: 'STATIC',
                    accuracy_reporting: 'ON_TARGET',
                    accuracy_metric_verbatim: 'RMSE 1.2',
                    evidence_ids: ['ev1'],
                  },
                ],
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
            lowest_twin_tier: 'MCU',
            lowest_edge_twin_tier: 'MCU',
            agri_label: 'Non-agricultural',
            core_triad_R: false,
            hil_flag: false,
            partial_emulation_flag: false,
            TARGET_NOT_EDGE_TWIN_HOST: false,
            NO_R_DESPITE_EC6: true,
            footprint_status: 'NR',
            function: ['FORECAST'],
            model_update: ['STATIC'],
            edge_functions: ['FORECAST'],
            edge_model_families: ['NN_CNN'],
            updated_on_edge: false,
            accuracy_on_edge_level: 'ON_TARGET',
            accuracy_off_target_after_optimisation: false,
          },
        },
      ];

      const longCsv = generateCodingLongCsv(records, codebook220);
      expect(longCsv).toContain('accuracy_reporting,accuracy_metric_verbatim');
      expect(longCsv).toContain('ON_TARGET,RMSE 1.2');

      const wideCsv = generateCodingWideCsv(records, codebook220);
      expect(wideCsv).toContain('accuracy_on_edge_level,accuracy_off_target_after_optimisation');
      expect(wideCsv).toContain('ON_TARGET,0');
    });
  });

  describe('Agreement (per-field kappa table)', () => {
    it('computes Cohen kappa for accuracy_on_edge_level', () => {
      const entityAi: CodingRecordEntity = {
        id: 'rec-ai',
        projectId: 'p1',
        recordId: 'rec-1',
        protocolVersionId: null,
        coderType: 'AI',
        coderId: 'ai',
        codebookVersion: '2.2.0',
        codebookSha256: 'sha',
        promptTemplateId: 'tpl',
        promptHash: 'phash',
        llmAuditLogId: null,
        payload: {
          evidence: [],
          fields: {
            twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
            models: { status: 'CODED', items: [] },
          },
        },
        validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
        derived: {
          status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
          status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'MCU',
          agri_label: 'Non-agricultural', hil_flag: false,
          accuracy_on_edge_level: 'ON_TARGET',
        },
        status: 'VALID',
        createdAt: '2026-11-06T00:00:00Z',
        supersededBy: null,
      };

      const entityHuman: CodingRecordEntity = {
        ...entityAi,
        id: 'rec-hu',
        coderType: 'HUMAN',
        coderId: 'hu',
        createdAt: '2026-11-06T00:01:00Z',
        derived: {
          ...entityAi.derived,
          accuracy_on_edge_level: 'ON_TARGET',
        },
      };

      const mockProtocolsRepo = {
        listByProject: () => [
          {
            id: 'proto-1',
            status: 'FROZEN',
            codebook: codebook220,
          },
        ],
      } as unknown as ProtocolRepositoryPort;

      const mockCodingRepo = {
        listAll: () => [entityAi, entityHuman],
      } as unknown as CodingRepositoryPort;

      const useCases = new CodingAgreementUseCases({ protocols: mockProtocolsRepo, coding: mockCodingRepo });
      const csv = useCases.computeCodingAgreement('p1');
      expect(csv).toContain('"accuracy_on_edge_level","single_choice",1,100.0,');
      expect(csv).toContain("Cohen's kappa on derived accuracy_on_edge_level");
    });

    it('leaves pair out of kappa when either side lacks the value', () => {
      const entityAi: CodingRecordEntity = {
        id: 'rec-ai-missing',
        projectId: 'p1',
        recordId: 'rec-missing',
        protocolVersionId: null,
        coderType: 'AI',
        coderId: 'ai',
        codebookVersion: '2.2.0',
        codebookSha256: 'sha',
        promptTemplateId: 'tpl',
        promptHash: 'phash',
        llmAuditLogId: null,
        payload: { evidence: [], fields: { models: { status: 'CODED', items: [] } } },
        validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
        derived: {
          status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
          status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'MCU',
          agri_label: 'Non-agricultural', hil_flag: false,
          accuracy_on_edge_level: 'ON_TARGET',
        },
        status: 'VALID',
        createdAt: '2026-11-06T00:00:00Z',
        supersededBy: null,
      };

      const entityHuman: CodingRecordEntity = {
        ...entityAi,
        id: 'rec-hu-missing',
        coderType: 'HUMAN',
        coderId: 'hu',
        createdAt: '2026-11-06T00:01:00Z',
        derived: {
          ...entityAi.derived,
          accuracy_on_edge_level: undefined,
        },
      };

      const mockProtocols = {
        listByProject: () => [{ id: 'proto-1', status: 'FROZEN', codebook: codebook220 }],
      } as unknown as ProtocolRepositoryPort;

      const mockCoding = {
        listAll: () => [entityAi, entityHuman],
      } as unknown as CodingRepositoryPort;

      const csv = new CodingAgreementUseCases({ protocols: mockProtocols, coding: mockCoding }).computeCodingAgreement('p1');
      expect(csv).toContain('"accuracy_on_edge_level","single_choice",0,');
    });

    it('leaves pair out when either record was coded with codebook older than 2.2.0', () => {
      const entityAi: CodingRecordEntity = {
        id: 'rec-ai-210',
        projectId: 'p1',
        recordId: 'rec-old',
        protocolVersionId: null,
        coderType: 'AI',
        coderId: 'ai',
        codebookVersion: '2.1.0',
        codebookSha256: 'sha',
        promptTemplateId: 'tpl',
        promptHash: 'phash',
        llmAuditLogId: null,
        payload: { evidence: [], fields: { models: { status: 'CODED', items: [] } } },
        validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
        derived: {
          status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
          status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'MCU',
          agri_label: 'Non-agricultural', hil_flag: false,
          accuracy_on_edge_level: 'NR',
        },
        status: 'VALID',
        createdAt: '2026-11-06T00:00:00Z',
        supersededBy: null,
      };

      const entityHuman: CodingRecordEntity = {
        ...entityAi,
        id: 'rec-hu-210',
        coderType: 'HUMAN',
        coderId: 'hu',
        createdAt: '2026-11-06T00:01:00Z',
        derived: {
          ...entityAi.derived,
          accuracy_on_edge_level: 'NR',
        },
      };

      const mockProtocols = {
        listByProject: () => [{ id: 'proto-1', status: 'FROZEN', codebook: codebook220 }],
      } as unknown as ProtocolRepositoryPort;

      const mockCoding = {
        listAll: () => [entityAi, entityHuman],
      } as unknown as CodingRepositoryPort;

      const csv = new CodingAgreementUseCases({ protocols: mockProtocols, coding: mockCoding }).computeCodingAgreement('p1');
      expect(csv).toContain('"accuracy_on_edge_level","single_choice",0,');
    });
  });
});
