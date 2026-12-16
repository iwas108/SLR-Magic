import { describe, expect, it } from 'vitest';
import {
  assertReplicationBundleChunkSecurity,
  createBundleChunkSecurityChecker,
  sanitizeLocalPathsDeep,
  stripLocalPathsFromText,
  stripPathToBasename,
} from '@/domain/reporting/bundle-security';

describe('createBundleChunkSecurityChecker', () => {
  it('preserves http/https URLs and xmlns attributes while stripping Windows/POSIX local paths', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>';
    expect(stripPathToBasename('   ')).toBe('');
    expect(stripPathToBasename('///')).toBe('');
    expect(stripLocalPathsFromText('file:///a')).toBe('a');
    expect(stripLocalPathsFromText('plain text')).toBe('plain text');
    expect(stripLocalPathsFromText(svg)).toBe(svg);
    expect(
      sanitizeLocalPathsDeep({
        svg,
        bad: 'C:\\Users\\alice\\secret.pdf',
        list: ['ok', 42],
        backupPath: 'C:\\Users\\alice\\bak.db',
        workPath: 'C:\\Users\\alice\\dir',
      })
    ).toEqual({
      svg,
      bad: 'secret.pdf',
      list: ['ok', 42],
      backupFileName: 'bak.db',
      workPath: 'dir',
    });
    expect(
      sanitizeLocalPathsDeep({ backupFileName: 'keep.db', backupPath: 'C:\\Users\\alice\\other.db' })
    ).toEqual({ backupFileName: 'keep.db' });
  });

  it('covers all security branches including OS username with spaces and email', () => {
    const checker = createBundleChunkSecurityChecker('Researcher@Example.com', 'Jane Doe');
    expect(() => checker('summary.csv', 'clean content')).not.toThrow();
    expect(() => checker('leak.pdf', 'not pdf')).toThrow(/never contain PDF/);
    expect(() => checker('prisma_2020_flow.pdf', '%PDF-1.4')).not.toThrow();
    expect(() => checker('bad.txt', '%PDF-1.4')).toThrow(/binary PDF content/);
    expect(() => checker('key.txt', 'AIzaSy123456789012345678901234567890123')).toThrow(/API key/);
    expect(() => checker('mail.txt', 'contact researcher@example.com')).toThrow(/researcher email/);
    expect(() => checker('win.txt', 'C:\\Users\\foo')).toThrow(/local Windows path/);
    expect(() => checker('unc.txt', '\\\\server\\share')).toThrow(/local Windows path/);
    expect(() => checker('uri.txt', 'file:///tmp/foo')).toThrow(/local Windows path/);
    expect(() => checker('unix.txt', '/Users/foo/bar')).toThrow(/local Unix path/);
    expect(() => checker('user1.txt', 'owned by Jane Doe')).toThrow(/OS username/);
    expect(() => checker('user2.txt', 'file/Jane%20Doe/ok')).toThrow(/OS username/);

    const genericChecker = createBundleChunkSecurityChecker('a@b', 'admin');
    expect(() => genericChecker('ok.txt', 'admin a@b')).not.toThrow();
    expect(() => assertReplicationBundleChunkSecurity('ok.txt', 'safe', null, null)).not.toThrow();
  });
});
