import type { AppContainer } from '@/infra/container';
import { drawAuditSample } from '@/application/use-cases/validation-use-cases';
import {
  executeStage4Run,
  reviewCodingRecord,
} from '@/application/use-cases/coding-use-cases';
import type { SampleMemberRecord } from '@/domain/validation/types';

export async function seedBlindCodingSampleHelper(
  container: AppContainer,
  projectId: string,
  data: { targetSize?: number; seed?: string }
): Promise<{ ok: true; sampleId: string; codedCount: number } | { ok: false; error: string; status: number }> {
  const samples = container.validation.listSamples(projectId);
  let sample = samples.find((s) => s.sampleType === 'BLIND_CODING');
  let members: readonly SampleMemberRecord[] = sample
    ? container.validation.listSampleMembers(projectId, sample.id)
    : [];

  if (!sample) {
    const drawn = drawAuditSample(container, {
      projectId,
      sampleType: 'BLIND_CODING',
      stage: 'STAGE_4',
      targetSize: data.targetSize ?? 10,
      seed: data.seed ?? 'seed-blind-coding',
    });
    if (!drawn.ok) {
      return { ok: false, error: drawn.error, status: 400 };
    }
    sample = drawn.value.sample;
    members = drawn.value.members;
  }

  const recordIds = members.map((m) => m.recordId);
  const protocols = container.protocols.listByProject(projectId);
  const activeProtocol = protocols.find((p) => p.status === 'FROZEN') ?? protocols[0];
  if (!activeProtocol) {
    return { ok: false, error: 'No protocol version found for project', status: 400 };
  }
  await executeStage4Run(container, {
    projectId,
    protocolVersionId: activeProtocol.id,
    modelId: 'deterministic-mock',
    thinkingLevel: 'LOW',
    provider: 'MOCK',
    recordIds,
  });

  for (let idx = 0; idx < recordIds.length; idx++) {
    const recId = recordIds[idx]!;
    const aiRecord = container.coding.getCurrentByRecordId(projectId, recId);
    if (!aiRecord) continue;

    const payload = JSON.parse(JSON.stringify(aiRecord.payload));
    if (idx === 0 && payload.fields?.power_source) {
      payload.fields.power_source = { ...payload.fields.power_source, codes: ['BATTERY'] };
    } else if (idx === 1 && payload.fields?.domain) {
      payload.fields.domain = { ...payload.fields.domain, codes: ['AGRI_CEA'] };
    } else if (idx === 2 && payload.fields?.trial_duration) {
      payload.fields.trial_duration = { status: 'CODED', value: '48', unit: 'h', single_run: true };
    } else if (idx === 3) {
      if (payload.fields?.runtime_measurements?.items?.[0]) {
        payload.fields.runtime_measurements.items[0].value = '14.2';
      }
      if (payload.fields?.hardware_units?.items?.[0]) {
        payload.fields.hardware_units.items[0].role = 'GATEWAY';
      }
      if (payload.fields?.resource_budget?.items?.[0]) {
        payload.fields.resource_budget.items[0].limit_value = '1024';
      }
    } else if (idx === 4) {
      if (payload.fields?.runtime_measurements?.items) {
        payload.fields.runtime_measurements.items = payload.fields.runtime_measurements.items.slice(0, 2);
      }
      if (payload.fields?.hardware_units) {
        payload.fields.hardware_units = { status: 'NR', items: [] };
      }
      if (payload.fields?.resource_budget?.items) {
        payload.fields.resource_budget.items = payload.fields.resource_budget.items.slice(0, 1);
      }
      if (payload.fields?.models) {
        payload.fields.models = { status: 'NR', items: [] };
      }
      if (payload.fields?.protocols) {
        payload.fields.protocols = { status: 'NR', items: [] };
      }
    } else if (idx === 5) {
      if (payload.fields?.runtime_measurements?.items) {
        payload.fields.runtime_measurements.items.push({
          dimension: 'THERMAL', metric_verbatim: 'chip temperature', metric: 'chip temperature',
          value: '42.5', unit: '°C', measured_on: 'TARGET', phase: 'RUNTIME',
          location: 'Page 10', evidence_text: 'temperature was 42.5 °C', evidence_ids: ['E6'],
        });
      }
      if (payload.fields?.hardware_units?.items) {
        payload.fields.hardware_units.items.push({
          role: 'GATEWAY', tier: 'SBC', device_name: 'Raspberry Pi', model_verbatim: 'Raspberry Pi 4B',
          location: 'Page 8', evidence_text: 'gateway node', evidence_ids: ['E2'],
        });
      }
      if (payload.fields?.resource_budget?.items) {
        payload.fields.resource_budget.items.push({
          resource: 'SRAM3 memory', limit_value: '288', unit: 'KB',
          location: 'Page 7', evidence_text: '288 KB SRAM3', evidence_ids: ['E4'],
        });
      }
    } else if (idx === 6) {
      if (payload.fields?.models?.items?.[0]) {
        payload.fields.models.items[0].role = 'CONTROL';
      }
      if (payload.fields?.protocols?.items?.[0]) {
        payload.fields.protocols.items[0].layer = 'NETWORK';
      }
    } else if (idx === 7) {
      if (payload.fields?.models?.items) {
        payload.fields.models.items.push({
          name_verbatim: 'Neural Network', family: 'MLP', role: 'PREDICTION',
          host: 'TARGET', asset_nature: 'PHYSICAL', location: 'Page 5', evidence_text: 'neural network',
        });
      }
      if (payload.fields?.protocols?.items) {
        payload.fields.protocols.items.push({
          name_verbatim: 'MQTT', layer: 'APPLICATION', location: 'Page 6', evidence_text: 'MQTT client',
        });
      }
    }

    reviewCodingRecord(container, {
      projectId,
      recordId: recId,
      payload,
      reviewerId: 'reviewer-human-1',
    });
  }

  return { ok: true, sampleId: sample.id, codedCount: recordIds.length };
}
