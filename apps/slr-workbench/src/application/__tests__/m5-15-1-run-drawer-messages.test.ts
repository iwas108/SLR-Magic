import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NewRunPreviewCard } from '@/ui/screens/screening/NewRunPreviewCard';
import { NewRunDrawer } from '@/ui/screens/screening/NewRunDrawer';
import { resolveInheritedStageAutoSwitch } from '@/ui/screens/screening/NewRunFormSections';
import type { ProtocolVersionUiDto } from '@/ui/types';
import { mockProtocol } from './fixtures/rendered-labels-fixtures';

function makeProtocolVersion(
  id: string,
  semver: string,
  stage2Inheritance: {
    readonly status: 'own' | 'inherited';
    readonly sourceVersionId: string;
    readonly sourceSemver: string;
  }
): ProtocolVersionUiDto {
  return {
    ...(mockProtocol as unknown as ProtocolVersionUiDto),
    id,
    projectId: 'proj-1',
    versionNumber: semver === '1.3.0' ? 3 : 2,
    semver,
    status: 'FROZEN',
    contentSha256: 'a'.repeat(64),
    stageInheritance: {
      STAGE_1: { status: 'own', sourceVersionId: id, sourceSemver: semver, parentFingerprint: null, reason: 'own' },
      STAGE_2: { ...stage2Inheritance, parentFingerprint: null, reason: stage2Inheritance.status },
      STAGE_3: { status: 'own', sourceVersionId: id, sourceSemver: semver, parentFingerprint: null, reason: 'own' },
      STAGE_4: { status: 'own', sourceVersionId: id, sourceSemver: semver, parentFingerprint: null, reason: 'own' },
    },
  };
}

describe('M5.15.1 Run Drawer Messages', () => {
  it('1. automatically switches protocol selector to the source version when chosen stage is inherited (e.g. Stage 2 on v1.3.0 -> v1.2.0)', () => {
    const v130 = makeProtocolVersion('pv-130', '1.3.0', {
      status: 'inherited',
      sourceVersionId: 'pv-120',
      sourceSemver: '1.2.0',
    });
    const v120 = makeProtocolVersion('pv-120', '1.2.0', {
      status: 'own',
      sourceVersionId: 'pv-120',
      sourceSemver: '1.2.0',
    });

    const sw = resolveInheritedStageAutoSwitch('STAGE_2', 'pv-130', [v130, v120]);
    expect(sw.targetProtocolId).toBe('pv-120');
    expect(sw.autoSwitchedMessage).toBe(
      'Stage 2 in v1.3.0 is inherited from v1.2.0 — switched protocol selector to v1.2.0.'
    );

    const unchanged = resolveInheritedStageAutoSwitch('STAGE_1', 'pv-130', [v130, v120]);
    expect(unchanged.targetProtocolId).toBe('pv-130');
    expect(unchanged.autoSwitchedMessage).toBeNull();
  });

  it('2. disables Estimate Cost & Preview and shows the reason next to the button when left on an inherited version', () => {
    const html = renderToStaticMarkup(
      React.createElement(NewRunPreviewCard, {
        projectId: 'proj-1',
        preview: null,
        busy: false,
        stage: 'STAGE_2',
        provider: 'MOCK',
        isInheritedStage: true,
        inheritedReason: 'Stage 2 is inherited from v1.2.0 — select v1.2.0 to preview or start.',
        onEstimate: () => {},
      })
    );

    expect(html).toContain('disabled=""');
    expect(html).toContain('data-testid="preview-inherited-stage-reason"');
    expect(html).toContain('Stage 2 is inherited from v1.2.0 — select v1.2.0 to preview or start.');
  });

  it('3. shows "Unlock the API key first (Settings / Worker)" for Estimate Cost & Preview and Start when worker key is locked', () => {
    const cardHtml = renderToStaticMarkup(
      React.createElement(NewRunPreviewCard, {
        projectId: 'proj-1',
        preview: null,
        busy: false,
        stage: 'STAGE_2',
        provider: 'GEMINI',
        workerOnline: true,
        workerHasKey: false,
        onEstimate: () => {},
      })
    );

    expect(cardHtml).toContain('disabled=""');
    expect(cardHtml).toContain('data-testid="preview-locked-key-reason"');
    expect(cardHtml).toContain('Unlock the API key first (Settings / Worker)');

    const v120 = makeProtocolVersion('pv-120', '1.2.0', {
      status: 'own',
      sourceVersionId: 'pv-120',
      sourceSemver: '1.2.0',
    });
    const drawerHtml = renderToStaticMarkup(
      React.createElement(NewRunDrawer, {
        open: true,
        projectId: 'proj-1',
        onClose: () => {},
        frozenProtocols: [v120],
        pricing: [],
        preview: null,
        busy: false,
        workerOnline: true,
        workerHasKey: false,
        onPreview: async () => null,
        onStartRun: async () => {},
      })
    );
    expect(drawerHtml).toContain('Estimate Cost &amp; Preview');
  });
});
