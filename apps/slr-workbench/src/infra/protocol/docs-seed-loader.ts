import fs from 'node:fs';
import path from 'node:path';
import type {
  ProtocolSeedLoaderPort,
  ProtocolSeedPack,
} from '@/application/ports';
import type { Codebook } from '@/domain/protocol/codebook-types';
import { extractMaxQuoteWordsFromSchema } from '@/domain/screening/stage2-validator';
import { extractMaxQuoteWordsFromStage3Schema } from '@/domain/screening/stage3-validator';
import { getIdeRoot, getWorkspaceRoot } from '../paths/workspace-paths';

function resolveDocsDir(customDocsDir?: string): string {
  if (customDocsDir) {
    return customDocsDir;
  }
  const ideDocs = path.resolve(getIdeRoot(), 'docs');
  if (fs.existsSync(ideDocs)) {
    return ideDocs;
  }
  const wsDocs = path.resolve(getWorkspaceRoot(), 'docs');
  if (fs.existsSync(wsDocs)) {
    return wsDocs;
  }
  return path.resolve(process.cwd(), 'docs');
}

function readUtf8Normalized(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
}

export class DocsProtocolSeedLoader implements ProtocolSeedLoaderPort {
  private readonly docsDir: string;

  constructor(customDocsDir?: string) {
    this.docsDir = resolveDocsDir(customDocsDir);
  }

  loadDocsSeedPack(): ProtocolSeedPack {
    const promptsDir = path.join(this.docsDir, 'prompts_v2');
    const codebookPath = path.join(this.docsDir, 'codebook_v1.json');

    const stage1System = readUtf8Normalized(
      path.join(promptsDir, 'stage1_system.md')
    );
    const stage1User = readUtf8Normalized(
      path.join(promptsDir, 'stage1_user.md')
    );
    const stage1Schema = JSON.parse(
      readUtf8Normalized(path.join(promptsDir, 'stage1_schema.json'))
    ) as Record<string, unknown>;

    const stage2System = readUtf8Normalized(
      path.join(promptsDir, 'stage2_system.md')
    );
    const stage2User = readUtf8Normalized(
      path.join(promptsDir, 'stage2_user.md')
    );
    const stage2Schema = JSON.parse(
      readUtf8Normalized(path.join(promptsDir, 'stage2_schema.json'))
    ) as Record<string, unknown>;
    extractMaxQuoteWordsFromSchema(stage2Schema);

    const stage3System = readUtf8Normalized(
      path.join(promptsDir, 'stage3_system.md')
    );
    const stage3User = readUtf8Normalized(
      path.join(promptsDir, 'stage3_user.md')
    );
    const stage3Schema = JSON.parse(
      readUtf8Normalized(path.join(promptsDir, 'stage3_schema.json'))
    ) as Record<string, unknown>;
    extractMaxQuoteWordsFromStage3Schema(stage3Schema);

    const stage4System = readUtf8Normalized(
      path.join(promptsDir, 'stage4_system.md')
    );
    const stage4User = readUtf8Normalized(
      path.join(promptsDir, 'stage4_user.md')
    );
    const stage4SchemaPath = path.join(promptsDir, 'stage4_schema.json');
    const stage4Schema = fs.existsSync(stage4SchemaPath)
      ? (JSON.parse(readUtf8Normalized(stage4SchemaPath)) as Record<string, unknown>)
      : undefined;

    const codebook = JSON.parse(
      readUtf8Normalized(codebookPath)
    ) as Codebook;

    return {
      prompts: {
        stage1: {
          systemPrompt: stage1System,
          userPrompt: stage1User,
        },
        stage2: {
          systemPrompt: stage2System,
          userPrompt: stage2User,
        },
        stage3: {
          systemPrompt: stage3System,
          userPrompt: stage3User,
        },
        stage4: {
          systemPrompt: stage4System,
          userPrompt: stage4User,
        },
      },
      stage1to3Schemas: {
        stage1: stage1Schema,
        stage2: stage2Schema,
        stage3: stage3Schema,
        stage4: stage4Schema,
      },
      codebook,
    };
  }
}
