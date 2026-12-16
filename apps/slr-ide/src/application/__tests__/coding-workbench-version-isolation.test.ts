import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as containerModule from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import { deriveCodingVariables } from '@/domain/coding/derive';
import type { Stage4Payload } from '@/domain/coding/types';
import fs from 'node:fs';
import path from 'node:path';

function recordHumanStage2Inclusion(
  container: containerModule.AppContainer,
  projectId: string,
  recordId: string
) {
  const nowIso = container.clock.nowIso();
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s1-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_1',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Stage 1 include',
    protocolVersionId: null,
    createdAt: nowIso,
  });
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s2-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_2',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Confirmed Stage 2 human inclusion',
    protocolVersionId: null,
    createdAt: nowIso,
  });
}

describe('Coding Workbench version isolation & derivation', () => {
  let container: containerModule.AppContainer;

  beforeEach(async () => {
    container = await containerModule.createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
    vi.restoreAllMocks();
  });

  it('a v1 record shown while v1.3.0 is the active protocol is derived with v1 rules', async () => {
    // 1. Create project and seed v1.0.0
    const projectRes = createProject(container, {
      name: 'Version Isolation Project',
      description: 'Tests that v1 records derive with v1 rules when v1.3.0 is active',
    });
    expect(projectRes.ok).toBe(true);
    if (!projectRes.ok) throw new Error('Project creation failed');
    const project = projectRes.value;

    const seedRes = seedProtocolFromDocs(container, project.id);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) throw new Error('Seed failed');
    const v1 = seedRes.value;
    const freezeRes = freezeProtocol(container, project.id, v1.id);
    expect(freezeRes.ok).toBe(true);

    // 2. Add an included study record
    const recordRes = createManualRecord(container, project.id, {
      title: 'Edge Twin Drone Flight Study',
      authors: 'Smith et al.',
      year: '2024',
    });
    expect(recordRes.ok).toBe(true);
    if (!recordRes.ok || !recordRes.value.recordId) throw new Error('Record creation failed');
    const recordId = recordRes.value.recordId;

    await attachManualFullText(container, project.id, {
      recordId,
      fileName: 'drone_study.pdf',
      rawContent: await createSimpleTestPdf(
        'Edge Twin Drone Flight Study',
        'We weighed 500g at runtime on target.'
      ),
    });

    recordHumanStage2Inclusion(container, project.id, recordId);

    // 3. Create a v1 coding record (has SIZE_MASS dimension with TARGET runtime measurement)
    const v1Payload: Stage4Payload = {
      evidence: [{ id: 'ev1', quote: 'weighed 500g at runtime on target', location: 'p. 2' }],
      fields: {
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'SIZE_MASS',
              value: '500',
              unit: 'g',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              location: 'p. 2',
              evidence_ids: ['ev1'],
            },
          ],
        },
      },
    };
    const v1Derived = deriveCodingVariables(v1Payload, v1.codebook);
    expect(v1Derived.status_SIZE_MASS).toBe('R');
    expect(v1Derived.full_footprint).toBe(false);

    const nowIso = container.clock.nowIso();
    const codingId = 'coding-rec-1';
    container.coding.insertCodingRecord(project.id, {
      id: codingId,
      projectId: project.id,
      recordId,
      protocolVersionId: v1.id,
      coderType: 'HUMAN',
      coderId: 'reviewer-1',
      codebookVersion: '1.0.0',
      codebookSha256: 'sha-v1',
      promptTemplateId: 'stage4_v1',
      promptHash: 'prompt-hash-1',
      llmAuditLogId: null,
      payload: v1Payload,
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: v1Derived,
      status: 'VALID',
      studyStatus: 'VERIFIED',
      supersededBy: null,
      createdAt: nowIso,
    });

    // 4. Create and activate protocol v1.3.0 with codebook v2
    const codebookV2Path = path.resolve(process.cwd(), 'docs/codebook_v2_draft.json');
    const codebookV2 = JSON.parse(fs.readFileSync(codebookV2Path, 'utf8'));

    const v13Id = 'proto-v1-3-0';
    container.protocols.insert(project.id, {
      ...v1,
      id: v13Id,
      projectId: project.id,
      parentVersionId: v1.id,
      versionNumber: 2,
      semver: '1.3.0',
      status: 'FROZEN',
      codebook: codebookV2,
      createdAt: nowIso,
      frozenAt: nowIso,
    });

    // 5. Mock container and query coding workbench
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);

    const response = await handleGetCodingWorkbench(
      project.id,
      new Request(`http://127.0.0.1/api/projects/${project.id}/coding?recordId=${recordId}`)
    );
    expect(response.status).toBe(200);
    const body = await response.json();

    // Verify active protocol is v1.3.0 with v2 codebook
    expect(body.activeProtocol.semver).toBe('1.3.0');
    expect(body.codebook.version).toMatch(/^2\./);

    // Verify the record's item retains its own v1 codebook
    expect(body.items.length).toBe(1);
    const item = body.items[0];
    expect(item.record.id).toBe(recordId);
    expect(item.codingRecord.codebookVersion).toBe('1.0.0');
    expect(item.codebook.version).toBe('1.0.0');

    // Deriving with the item's codebook uses v1 rules
    const derivedWithItemCodebook = deriveCodingVariables(
      item.codingRecord.payload,
      item.codebook
    );
    expect(derivedWithItemCodebook.status_SIZE_MASS).toBe('R');
    expect(derivedWithItemCodebook.full_footprint).toBe(false);

    // Contrasting with v2 rules where SIZE_MASS is never 'R' and full_footprint alias is dropped
    const derivedWithV2Codebook = deriveCodingVariables(
      item.codingRecord.payload,
      body.codebook
    );
    expect(derivedWithV2Codebook.status_SIZE_MASS).toBe('N');
    expect(derivedWithV2Codebook.full_footprint).toBeUndefined();
  });
});
