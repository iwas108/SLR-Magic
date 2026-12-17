import { describe, expect, it } from 'vitest';
import { MultiSourceOaClient } from '../oa/multi-source-oa-client';

const SAMPLE_PDF_BYTES = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

describe('MultiSourceOaClient (Priority 1 OA cascade)', () => {
  it('refuses live calls in test environment without injected fetchFn', () => {
    expect(() => new MultiSourceOaClient()).toThrow(/disabled in tests/i);
  });

  it('cascades OpenAlex OA -> Europe PMC -> arXiv and validates %PDF- header', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.openalex.org')) {
        return new Response(
          JSON.stringify({
            open_access: { is_oa: true },
            best_oa_location: { pdf_url: 'https://oa.example/paper.pdf' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://oa.example/paper.pdf') {
        return new Response(SAMPLE_PDF_BYTES, { status: 200 });
      }
      return new Response('', { status: 404 });
    };

    const client = new MultiSourceOaClient({
      fetchFn: mockFetch,
      contactEmail: 'researcher@example.org',
    });
    const res = await client.acquireOfficialOaPdf({
      doi: '10.1016/j.compag.2024.01',
    });
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('OPENALEX_OA');
    expect(res.sha256).toHaveLength(64);
  });

  it('rejects HTML error pages disguised as PDF and falls through to arXiv', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.openalex.org')) {
        return new Response(
          JSON.stringify({
            open_access: { is_oa: true },
            best_oa_location: { pdf_url: 'https://bad.example/login.html' },
          }),
          { status: 200 }
        );
      }
      if (url === 'https://bad.example/login.html') {
        return new Response('<html>blocked</html>', { status: 200 });
      }
      if (url.includes('arxiv.org/pdf/2401.12345.pdf')) {
        return new Response(SAMPLE_PDF_BYTES, { status: 200 });
      }
      return new Response('', { status: 404 });
    };

    const client = new MultiSourceOaClient({ fetchFn: mockFetch });
    const res = await client.acquireOfficialOaPdf({
      doi: '10.48550/arXiv.2401.12345',
    });
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('ARXIV');
  });
});
