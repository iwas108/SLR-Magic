import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchExplorerMeta } from '@/ui/screens/reports/reporting-downloads';

describe('Reporting explorer abort forwarding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('forwards AbortSignal to fetch in fetchExplorerMeta', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        fileName: 'a.html',
        byteLength: 100,
        exceeds50Mb: false,
        dataBlockSha256: 'abc',
        withheldRecordCount: 0,
        studyCount: 1,
        recordCount: 1,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await fetchExplorerMeta('proj_1', null, 'light', true, controller.signal);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects/proj_1/reports/explorer?variant=light&includeHumanNotes=true&metaOnly=true',
      { signal: controller.signal }
    );
  });
});
