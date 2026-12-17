import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileTemplateLoader, isSafeTemplateBasename } from '@/infra/visual/file-template-loader';

describe('FileTemplateLoader (read-only templates/ loader & path-traversal guard)', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const d of tmpDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('lists valid/invalid YAML files read-only and rejects path traversal attempts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-tpl-'));
    tmpDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'a.yaml'), 'template_id: a\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'b.yml'), 'template_id: b\r\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'ignore.txt'), 'not yaml', 'utf8');
    fs.mkdirSync(path.join(dir, 'sub.yaml'));

    const loader = new FileTemplateLoader(dir);
    const listed = loader.listTemplateFiles();
    expect(listed.map((f) => f.fileName)).toEqual(['a.yaml', 'b.yml']);
    expect(listed[1]?.yamlText).toBe('template_id: b\n');
    expect(listed[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);

    expect(loader.readTemplateFileByName('a.yaml')?.fileName).toBe('a.yaml');
    expect(loader.readTemplateFileByName('missing.yaml')).toBeNull();
    expect(loader.readTemplateFileByName('sub.yaml')).toBeNull();

    for (const bad of ['../x.yaml', '..\\x.yaml', 'sub/a.yaml', '/etc/passwd', '', 'a.yaml\0.txt']) {
      expect(isSafeTemplateBasename(bad)).toBe(false);
      expect(loader.readTemplateFileByName(bad)).toBeNull();
    }
  });

  it('returns empty array when templates directory does not exist', () => {
    const loader = new FileTemplateLoader(path.join(os.tmpdir(), 'nonexistent-slr-tpl-dir-999'));
    expect(loader.listTemplateFiles()).toEqual([]);
  });
});
