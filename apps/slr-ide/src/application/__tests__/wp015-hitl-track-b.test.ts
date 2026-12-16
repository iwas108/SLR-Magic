import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import {
  adjudicateOrVerifyPaperTrackB,
  exportAuthoritativeCohort,
  recordTrackBBlindCalibration,
  revealProposalsAfterCalibration,
  signOffSupervisedUnanimousTrackB,
} from '../use-cases/hitl-track-b-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';

describe('WP-015 Track B Single-Human HITL Governance', () => {
  it('enforces blind calibration -> reveal gating -> audited sample sign-off -> authoritative export', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, { name: 'Track B Project' });
      if (!proj.ok) throw new Error('Project creation failed');
      const projectId = proj.value.id;

      const seed = seedProtocolFromDocs(container, projectId);
      if (!seed.ok) throw new Error('Seed failed');
      const frozen = freezeProtocol(container, projectId, seed.value.id);
      if (!frozen.ok) throw new Error('Freeze failed');
      const protocolId = seed.value.id;

      const runGroupId = 'rg_track_b_01';
      const insertProposal = (
        id: string,
        paperId: string,
        modelProfileId: string,
        decision: string,
        groundingStatus: 'VERIFIED' | 'PARTIAL' | 'UNVERIFIED'
      ) => {
        container.llmProposals.insertProposal(projectId, {
          id,
          projectId,
          paperId,
          protocolVersionId: protocolId,
          stage: 2,
          modelProfileId,
          runGroupId,
          authority: 'PROPOSAL',
          decision,
          rationale: 'AI proposal rationale',
          extracted: {},
          quality: {},
          quoteSpans: [{ fieldKey: 'ec', pageNumber: 1, quoteText: 'quote', verified: groundingStatus === 'VERIFIED' }],
          groundingStatus,
          schemaValid: true,
          tokenUsageJson: '{}',
          costUsd: 0,
          createdAt: '2026-12-10T10:00:00Z',
        });
      };

      // p1, p2: unanimous verified; p3: model disagreement; p4: unverified quote
      insertProposal('pr1', 'p1', 'qwen', 'INCLUDE', 'VERIFIED');
      insertProposal('pr2', 'p1', 'gemma', 'INCLUDE', 'VERIFIED');
      insertProposal('pr3', 'p2', 'qwen', 'INCLUDE', 'VERIFIED');
      insertProposal('pr4', 'p2', 'gemma', 'INCLUDE', 'VERIFIED');
      insertProposal('pr5', 'p3', 'qwen', 'INCLUDE', 'VERIFIED');
      insertProposal('pr6', 'p3', 'gemma', 'EXCLUDE', 'VERIFIED');
      insertProposal('pr7', 'p4', 'qwen', 'INCLUDE', 'VERIFIED');
      insertProposal('pr8', 'p4', 'gemma', 'INCLUDE', 'UNVERIFIED');

      // 1. Reveal MUST fail before blind calibration
      const blockedReveal = revealProposalsAfterCalibration(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        runGroupId,
        reviewerId: 'researcher-1',
        calibrationPaperIds: ['p1'],
      });
      expect(blockedReveal.ok).toBe(false);
      if (!blockedReveal.ok) expect(blockedReveal.code).toBe('CONFLICT');

      // 2. Record blind calibration
      const calRes = recordTrackBBlindCalibration(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        paperId: 'p1',
        reviewerId: 'researcher-1',
        decision: 'INCLUDE',
        rationale: 'Independent blind check confirmed edge DT.',
      });
      expect(calRes.ok).toBe(true);

      // 3. Reveal succeeds after calibration & partitions cleanly
      const revealed = revealProposalsAfterCalibration(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        runGroupId,
        reviewerId: 'researcher-1',
        calibrationPaperIds: ['p1'],
      });
      expect(revealed.ok).toBe(true);
      if (!revealed.ok) return;
      expect(revealed.value.eligibleUnanimousIds).toEqual(['p1', 'p2']);
      expect(revealed.value.mandatoryAdjudicationIds).toEqual(['p3', 'p4']);

      // 4. Bulk sign-off blocked before audited sample p2 is verified (or under RAPID_PROOF_VERIFY)
      const rapidBlocked = signOffSupervisedUnanimousTrackB(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        runGroupId,
        mode: 'RAPID_PROOF_VERIFY',
        auditedSampleIds: ['p2'],
        reviewerId: 'researcher-1',
        signOffNote: 'Attempt under rapid mode',
        cohortPaperIds: ['p1', 'p2', 'p3', 'p4'],
      });
      expect(rapidBlocked.ok).toBe(false);

      const sampleBlocked = signOffSupervisedUnanimousTrackB(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        runGroupId,
        mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
        auditedSampleIds: ['p2'],
        reviewerId: 'researcher-1',
        signOffNote: 'Attempt before auditing p2',
        cohortPaperIds: ['p1', 'p2', 'p3', 'p4'],
      });
      expect(sampleBlocked.ok).toBe(false);

      // 5. Audited sample p1 is already HUMAN_VERIFIED -> p2 signed as HUMAN_SUPERVISED_UNANIMOUS
      const signed = signOffSupervisedUnanimousTrackB(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        runGroupId,
        mode: 'SUPERVISED_SAMPLE_SIGN_OFF',
        auditedSampleIds: ['p1'],
        reviewerId: 'researcher-1',
        signOffNote: 'Sample p1 verified; remaining unanimous papers signed off.',
        cohortPaperIds: ['p1', 'p2', 'p3', 'p4'],
      });
      expect(signed.ok).toBe(true);
      if (!signed.ok) return;
      expect(signed.value.signedPaperIds).toEqual(['p2']);

      expect(signed.value.provenanceSummary).toEqual({
        totalIncluded: 2,
        humanVerifiedCount: 1,
        humanSupervisedUnanimousCount: 1,
        pendingCount: 2,
      });

      const adj = adjudicateOrVerifyPaperTrackB(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        paperId: 'p3',
        reviewerId: 'researcher-1',
        decision: 'EXCLUDE',
        rationale: 'Paper p3 uses cloud-only simulation.',
      });
      expect(adj.ok).toBe(true);

      const exported = exportAuthoritativeCohort(container, {
        projectId,
        protocolVersionId: protocolId,
        stage: 2,
        cohortPaperIds: ['p1', 'p2', 'p3', 'p4'],
      });
      expect(exported.ok).toBe(true);
      if (exported.ok) {
        expect(exported.value.decisions).toHaveLength(3);
        expect(exported.value.provenanceSummary).toEqual({
          totalIncluded: 2,
          humanVerifiedCount: 2,
          humanSupervisedUnanimousCount: 1,
          pendingCount: 1,
        });
      }
    } finally {
      container.close();
    }
  });
});
