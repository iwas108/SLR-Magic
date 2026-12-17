import { renderCodebookPromptBlock, renderStage4SystemPrompt } from '@/domain/protocol/codebook-renderer';
import {
  computeProtocolComponentHashes,
  type ProtocolComponentHashes,
  type ProtocolVersion,
} from '@/domain/protocol/protocol-version';

export interface ProtocolVersionDto extends ProtocolVersion {
  readonly componentHashes: ProtocolComponentHashes;
  readonly renderedCodebookBlock: string;
  readonly renderedStage4SystemPrompt: string;
}

export function enrichProtocolVersion(version: ProtocolVersion): ProtocolVersionDto {
  return {
    ...version,
    componentHashes: computeProtocolComponentHashes({
      semver: version.semver,
      criteria: version.criteria,
      prompts: version.prompts,
      schemas: version.schemas,
      codebook: version.codebook,
      consistencyRules: version.consistencyRules,
      vizTemplateYaml: version.vizTemplateYaml,
      qaThresholds: version.qaThresholds,
      stageSettingsSnapshot: version.stageSettingsSnapshot,
      hashScheme: version.hashScheme,
    }),
    renderedCodebookBlock: renderCodebookPromptBlock(version.codebook),
    renderedStage4SystemPrompt: renderStage4SystemPrompt(
      version.prompts.stage4.systemPrompt,
      version.codebook
    ),
  };
}
