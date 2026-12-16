import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { countCsvDataRows } from '@/domain/reporting/additional-exports';
import { exportStage4PilotAgreementCsv, type CodingCheckExportDeps } from './coding-check-export-use-case';
import { exportIndependentCoreAgreementCsv } from './independent-core-export-use-case';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import type { ValidationUseCaseDeps } from './validation-dto';

export function resolveOsUsername(): string | null {
  try {
    const name = os.userInfo().username?.trim();
    if (name) return name;
  } catch { /* ignore os.userInfo errors */ }
  const envUser = (process.env.USERNAME ?? process.env.USER ?? '').trim();
  return envUser || null;
}

export function resolveBundleFileCountAndUnit(
  filePath: string,
  content: string,
  rowCountOverride?: number
): { readonly count: number; readonly unit: 'rows' | 'reports' | 'file' } {
  if (filePath === 'included_studies.csv') {
    return { count: rowCountOverride ?? countCsvDataRows(content), unit: 'reports' };
  }
  if (filePath.endsWith('.csv')) {
    return { count: rowCountOverride ?? countCsvDataRows(content), unit: 'rows' };
  }
  return { count: 1, unit: 'file' };
}

export function resolveResearcherEmail(deps: ReportingUseCaseDeps): string | null {
  const appSettings = (deps as { readonly appSettings?: { get: <T>(k: string) => T | null } }).appSettings;
  if (!appSettings) return null;
  const unpaywallCfg = appSettings.get<{ contactEmail?: string }>('unpaywall_config');
  if (unpaywallCfg?.contactEmail?.trim()) return unpaywallCfg.contactEmail.trim();
  const uiSettings = appSettings.get<{ unpaywallEmail?: string }>('ui.settings');
  return uiSettings?.unpaywallEmail?.trim() || null;
}

export interface BundleFileEntry {
  readonly path: string;
  readonly content: string;
  readonly encoding: 'utf8' | 'base64';
  readonly sha256Override?: string;
  readonly sizeBytesOverride?: number;
  readonly count?: number;
  readonly unit?: 'rows' | 'reports' | 'file';
}

function resolveDocsDir(): string {
  const cwd = process.cwd();
  const directDocs = path.resolve(cwd, 'docs');
  return fs.existsSync(directDocs) ? directDocs : path.resolve(cwd, '..', 'docs');
}

export function loadFallbackDocsPromptFiles(): ReadonlyArray<{ path: string; content: string }> {
  const docsDir = resolveDocsDir();
  const result: Array<{ path: string; content: string }> = [];
  const promptsDir = path.join(docsDir, 'prompts_v2');
  if (fs.existsSync(promptsDir)) {
    const files = [
      'stage1_system.md',
      'stage1_user.md',
      'stage1_schema.json',
      'stage2_system.md',
      'stage2_user.md',
      'stage2_schema.json',
      'stage3_system.md',
      'stage3_user.md',
      'stage3_schema.json',
      'stage4_system.md',
      'stage4_user.md',
      'stage4_schema.json',
      'stage4_codebook_rendered.md',
    ];
    for (const f of files) {
      const fullPath = path.join(promptsDir, f);
      if (fs.existsSync(fullPath)) {
        result.push({
          path: `prompts_v2/${f}`,
          content: fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n'),
        });
      }
    }
  }

  const codebookPath = path.join(docsDir, 'codebook_v1.json');
  if (fs.existsSync(codebookPath)) {
    result.push({
      path: 'codebook_v1.json',
      content: fs.readFileSync(codebookPath, 'utf8').replace(/\r\n/g, '\n'),
    });
  }

  return result;
}

export function collectValidationAgreementBundleFiles(
  deps: ReportingUseCaseDeps,
  projectId: string
): BundleFileEntry[] {
  const entries: BundleFileEntry[] = [];
  const ccDeps = deps as unknown as CodingCheckExportDeps;
  if (ccDeps.validation && ccDeps.coding) {
    const pilotRes = exportStage4PilotAgreementCsv(ccDeps, projectId, 'detail');
    if (pilotRes.ok) {
      entries.push({ path: 'stage4_pilot_agreement.csv', content: pilotRes.value, encoding: 'utf8' });
    }
  }

  const valDeps = deps as unknown as ValidationUseCaseDeps;
  if (valDeps.validation) {
    const d38Detail = exportIndependentCoreAgreementCsv(valDeps, projectId, 'detail');
    if (d38Detail.ok) {
      entries.push({ path: 'd38_independent_core_agreement.csv', content: d38Detail.value, encoding: 'utf8' });
    }
    const d38Summary = exportIndependentCoreAgreementCsv(valDeps, projectId, 'summary');
    if (d38Summary.ok) {
      entries.push({ path: 'd38_independent_core_summary.csv', content: d38Summary.value, encoding: 'utf8' });
    }
    const superseded = valDeps.validation
      .listSamples(projectId)
      .filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE' && Boolean(s.supersededAt));
    for (const s of superseded) {
      const shortId = s.id.slice(-8);
      const supDetail = exportIndependentCoreAgreementCsv(valDeps, projectId, 'detail', s.id);
      if (supDetail.ok) {
        entries.push({ path: `d38_superseded_${shortId}_agreement.csv`, content: supDetail.value, encoding: 'utf8' });
      }
      const supSummary = exportIndependentCoreAgreementCsv(valDeps, projectId, 'summary', s.id);
      if (supSummary.ok) {
        entries.push({ path: `d38_superseded_${shortId}_summary.csv`, content: supSummary.value, encoding: 'utf8' });
      }
    }
  }

  return entries;
}
