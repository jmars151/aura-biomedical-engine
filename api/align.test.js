/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from './align.js';

function mockReq({ method = 'POST', headers = {}, query = {}, body = {} } = {}) {
  return { method, headers, query, body };
}

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writableEnded: false,
    setHeader(key, value) {
      this.headers[key] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      this.writableEnded = true;
      return this;
    },
    end() {
      this.writableEnded = true;
    },
  };
}

describe('align API email handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('submits a fixed RPA contact email and never forwards the user email', async () => {
    const fetchMock = vi.fn(async (url, options) => {
      if (String(url).includes('uniprot.org')) {
        return {
          ok: true,
          text: async () => '>sp|P38398|BRCA1\nMEEPQSD',
        };
      }
      if (String(url).includes('clustalo/run')) {
        const body = String(options.body);
        expect(body).toContain(encodeURIComponent('rpa@aurabiomedical.org'));
        expect(body).not.toContain('user@example.com');
        expect(body).not.toContain(encodeURIComponent('user@example.com'));
        return { ok: true, text: async () => 'job-123' };
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = mockRes();
    await handler(
      mockReq({
        method: 'POST',
        body: {
          accessions: ['P38398', 'P04637'],
          email: 'user@example.com',
        },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.jobId).toBe('job-123');
    expect(fetchMock).toHaveBeenCalled();
  });
});
