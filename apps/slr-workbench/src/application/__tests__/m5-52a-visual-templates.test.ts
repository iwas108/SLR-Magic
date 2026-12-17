import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { handleGetVisualAnatomy, handleGetVisualTemplates, handleValidateVisualTemplate } from '@/api/visual-handlers';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { createContainer } from '@/infra/container';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('M5.52a Visual Templates API & File Validation', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const d of tmpDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('lists valid, invalid, and duplicate templates; validates pasted YAML without saving; rejects path traversal', async () => {
    const tplDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-api-tpl-'));
    tmpDirs.push(tplDir);
    const builtinYaml = loadRepoFile('templates/edge-dt-anatomy.v1.yaml');
    fs.writeFileSync(path.join(tplDir, 'edge-dt-anatomy.v1.yaml'), builtinYaml, 'utf8');
    fs.writeFileSync(path.join(tplDir, 'dup-copy.yaml'), builtinYaml, 'utf8');
    fs.writeFileSync(path.join(tplDir, 'broken.yaml'), 'template_id: [invalid', 'utf8');

    const container = await createContainer({ dbPath: ':memory:', templatesDir: tplDir });
    try {
      const now = container.clock.nowIso();
      const projectId = 'proj-tpl-1';
      container.projects.insert({
        id: projectId,
        name: 'Visual Template Project',
        description: '',
        createdAt: now,
        updatedAt: now,
      });
      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error(seeded.error);
      container.dbHandle.sqlite
        .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
        .run(loadRepoFile('docs/codebook_v2_draft.json'), seeded.value.id);

      const listRes = await handleGetVisualTemplates(projectId, new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/templates'), container);
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as {
        templates: Array<{ fileName: string; valid: boolean; selectable: boolean; errors: string[] }>;
      };
      expect(listJson.templates.map((t) => t.fileName)).toEqual([
        'broken.yaml',
        'dup-copy.yaml',
        'edge-dt-anatomy.v1.yaml',
      ]);
      const broken = listJson.templates.find((t) => t.fileName === 'broken.yaml')!;
      expect(broken.valid).toBe(false);
      expect(broken.selectable).toBe(false);
      const dup1 = listJson.templates.find((t) => t.fileName === 'edge-dt-anatomy.v1.yaml')!;
      expect(dup1.selectable).toBe(false);
      expect(dup1.errors.some((e) => e.includes('Duplicate template_id'))).toBe(true);

      // Validate pasted YAML without saving to templatesDir
      const filesBefore = fs.readdirSync(tplDir);
      const valRes = await handleValidateVisualTemplate(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/templates/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ yaml: builtinYaml }),
        }),
        container
      );
      expect(valRes.status).toBe(200);
      const valJson = (await valRes.json()) as { ok: boolean; templateId: string };
      expect(valJson.ok).toBe(true);
      expect(valJson.templateId).toBe('edge-dt-anatomy');
      expect(fs.readdirSync(tplDir)).toEqual(filesBefore);

      // Validate invalid YAML & malformed JSON & missing project
      const badYamlRes = await handleValidateVisualTemplate(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/templates/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ yaml: 'template_id: [broken' }),
        }),
        container
      );
      expect(badYamlRes.status).toBe(200);
      expect(((await badYamlRes.json()) as { ok: boolean }).ok).toBe(false);

      const badJsonRes = await handleValidateVisualTemplate(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/templates/validate', {
          method: 'POST',
          body: '{not-json',
        }),
        container
      );
      expect(badJsonRes.status).toBe(400);

      const emptyBodyRes = await handleValidateVisualTemplate(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/templates/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ yaml: '' }),
        }),
        container
      );
      expect(emptyBodyRes.status).toBe(400);

      // Path traversal, missing template, broken template, missing record, not-found project
      const travRes = await handleGetVisualAnatomy(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/anatomy?template=../x.yaml'),
        container
      );
      expect(travRes.status).toBe(400);

      const missTplRes = await handleGetVisualAnatomy(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/anatomy?template=missing.yaml'),
        container
      );
      expect(missTplRes.status).toBe(400);

      const brokenRes = await handleGetVisualAnatomy(
        projectId,
        new Request('http://127.0.0.1/api/projects/proj-tpl-1/visual/anatomy?template=broken.yaml'),
        container
      );
      expect(brokenRes.status).toBe(400);

      const nfRes = await handleGetVisualTemplates('missing-proj', undefined, container);
      expect(nfRes.status).toBe(404);
      const nfAnatomyRes = await handleGetVisualAnatomy('missing-proj', undefined, container);
      expect(nfAnatomyRes.status).toBe(404);

      // Project without any protocol uses default codebook 2.3.0 fallback
      container.projects.insert({
        id: 'proj-no-proto',
        name: 'No Protocol',
        description: '',
        createdAt: now,
        updatedAt: now,
      });
      const noProtoAnatomy = await handleGetVisualAnatomy(
        'proj-no-proto',
        new Request('http://127.0.0.1/api/projects/proj-no-proto/visual/anatomy?template=broken.yaml'),
        container
      );
      expect(noProtoAnatomy.status).toBe(400);
      const noProtoDefault = await handleGetVisualAnatomy('proj-no-proto', undefined, container);
      expect(noProtoDefault.status).toBe(400);
    } finally {
      container.close();
    }
  });
});
