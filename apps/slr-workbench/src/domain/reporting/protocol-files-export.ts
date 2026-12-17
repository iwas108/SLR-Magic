import { renderCodebookPromptBlock } from '../protocol/codebook-renderer';
import type { ProtocolVersion } from '../protocol/protocol-version';
import { sha256Hex } from '../shared/sha256';

export interface ProtocolExportFileEntry {
  readonly path: string;
  readonly content: string;
  readonly sha256: string;
  readonly sizeBytes: number;
}

function makeEntry(filePath: string, rawContent: string): ProtocolExportFileEntry {
  const content = rawContent.replace(/\r\n/g, '\n');
  return {
    path: filePath,
    content,
    sha256: sha256Hex(content),
    sizeBytes: new TextEncoder().encode(content).length,
  };
}

/**
 * Builds the complete active-protocol files package (prompts, schemas, rendered codebook,
 * codebook JSON, and SHA-256 manifest) from the frozen/active ProtocolVersion record.
 */
export function buildProtocolFilesPackage(
  protocol: ProtocolVersion
): ReadonlyArray<ProtocolExportFileEntry> {
  const codebookVersion = protocol.codebook?.version || protocol.semver;
  const codebookJson = JSON.stringify(protocol.codebook, null, 2);
  const renderedCodebook = renderCodebookPromptBlock(protocol.codebook);

  const entries: ProtocolExportFileEntry[] = [
    makeEntry('protocol/stage1_system.md', protocol.prompts.stage1.systemPrompt),
    makeEntry('protocol/stage1_user.md', protocol.prompts.stage1.userPrompt),
    makeEntry('protocol/stage1_schema.json', JSON.stringify(protocol.schemas.stage1, null, 2)),
    makeEntry('protocol/stage2_system.md', protocol.prompts.stage2.systemPrompt),
    makeEntry('protocol/stage2_user.md', protocol.prompts.stage2.userPrompt),
    makeEntry('protocol/stage2_schema.json', JSON.stringify(protocol.schemas.stage2, null, 2)),
    makeEntry('protocol/stage3_system.md', protocol.prompts.stage3.systemPrompt),
    makeEntry('protocol/stage3_user.md', protocol.prompts.stage3.userPrompt),
    makeEntry('protocol/stage3_schema.json', JSON.stringify(protocol.schemas.stage3, null, 2)),
    makeEntry('protocol/stage4_system.md', protocol.prompts.stage4.systemPrompt),
    makeEntry('protocol/stage4_user.md', protocol.prompts.stage4.userPrompt),
    makeEntry('protocol/stage4_schema.json', JSON.stringify(protocol.schemas.stage4, null, 2)),
    makeEntry('protocol/stage4_codebook_rendered.md', renderedCodebook),
    makeEntry(`protocol/codebook_v${codebookVersion}.json`, codebookJson),
  ];

  const hashesJson = JSON.stringify(
    {
      protocolVersionId: protocol.id,
      semver: protocol.semver,
      versionNumber: protocol.versionNumber,
      status: protocol.status,
      contentSha256: protocol.contentSha256,
      codebookVersion,
      files: entries.map((e) => ({
        path: e.path,
        sha256: e.sha256,
        sizeBytes: e.sizeBytes,
      })),
    },
    null,
    2
  );

  entries.push(makeEntry('protocol/protocol_hashes.json', hashesJson));
  return entries;
}

export function serializeProtocolFilesJson(protocol: ProtocolVersion): string {
  const entries = buildProtocolFilesPackage(protocol);
  return JSON.stringify(
    {
      protocolVersionId: protocol.id,
      semver: protocol.semver,
      versionNumber: protocol.versionNumber,
      status: protocol.status,
      contentSha256: protocol.contentSha256,
      codebookVersion: protocol.codebook?.version || protocol.semver,
      files: entries,
    },
    null,
    2
  );
}
