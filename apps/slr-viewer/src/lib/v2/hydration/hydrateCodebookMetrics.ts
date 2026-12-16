import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import {
  aggregateCodebookFieldMetrics,
  compileTemplate3dScene,
  renderTemplate2dFallbackSvg,
} from '@slr-magic/visual';

export function buildCodebookMetrics(snapshot: SlrViewerSnapshotV2) {
  const fields = snapshot.protocol.codebook.fields;
  const firstField = fields[0];
  const mappedFields = fields.map((f) => {
    const summary = aggregateCodebookFieldMetrics(snapshot.records, f);
    return {
      fieldKey: f.key,
      section: 'Protocol Codebook',
      question: f.description || f.label,
      fieldType: f.type,
      totalCodedPapers: summary.populatedRecords,
      totalTagInstances: summary.totalTagMentions,
      tags: summary.metrics.map((m) => ({
        token: m.token,
        uniquePaperCount: m.uniquePaperCount,
        uniquePaperPrevalencePct: m.uniquePaperPrevalencePct,
        tagShareCount: m.tagShareCount,
        tagSharePct: m.tagSharePct,
      })),
    };
  });

  const template2dSvg = firstField
    ? renderTemplate2dFallbackSvg(
        compileTemplate3dScene(
          {
            templateId: `${snapshot.projectId}_overview`,
            title: `${snapshot.projectTitle} — Dynamic Codebook Overview`,
            primaryAxisFieldKey: firstField.key,
            layout: 'grid_pillars',
            palette: ['#2563eb', '#0891b2', '#16a34a', '#d97706', '#dc2626', '#7c3aed'],
          },
          snapshot.records,
          fields,
        ),
      )
    : null;

  return {
    codebookId: `${snapshot.projectId}-cb-${snapshot.protocol.version}`,
    projectTitle: snapshot.projectTitle,
    totalCodedStudies: snapshot.records.length,
    isLegacyRmn: false,
    fields: mappedFields,
    template2dSvg,
    contractFields: fields,
    portableRecords: snapshot.records,
    prismaCounts: snapshot.prismaCounts,
    consistencyRuns: snapshot.consistencyRuns,
    provenanceSummary: snapshot.provenanceSummary,
  };
}
