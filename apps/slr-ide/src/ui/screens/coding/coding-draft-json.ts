import {
  buildCleanStage4ExportPayload,
  buildCodingJsonFileName,
  countDraftContent,
  serializeStage4PayloadForExport,
} from '@/domain/coding/parse-stage4-text';
import type { Stage4Payload } from '@/domain/coding/types';
import { toast } from '@/ui/components/Sonner';

export function cloneStage4Payload(payload: Stage4Payload | null | undefined): Stage4Payload {
  if (!payload) return { evidence: [], fields: {} };
  const parsed = JSON.parse(JSON.stringify(payload)) as Partial<Stage4Payload>;
  return { evidence: parsed?.evidence ?? [], fields: parsed?.fields ?? {} };
}

export function downloadCodingDraftJson(recordId: string, payload: Stage4Payload): void {
  const cleanPayload = buildCleanStage4ExportPayload(payload);
  const jsonText = serializeStage4PayloadForExport(cleanPayload);
  const fileName = buildCodingJsonFileName(recordId);
  const counts = countDraftContent(cleanPayload);

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  toast.success(
    `Exported ${fileName} (${counts.codedFieldCount} coded fields, ${counts.evidenceCount} quotes).`
  );
}
