/** @vitest-environment node */
import { describe, expect, it, vi } from 'vitest';
import {
  blobNameForSub,
  createLibraryHandler,
  extractBearerToken,
  getAllowedGoogleAudiences,
  isAllowedLibraryOrigin,
  legacyBlobNameForEmail,
} from './library.js';

function mockReq({ method = 'GET', headers = {}, query = {}, body = {} } = {}) {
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

function memoryStore(initial = {}) {
  const data = { ...initial };
  return {
    data,
    readUserRecord: async (key) => data[key] ?? null,
    writeUserRecord: async (key, value) => {
      data[key] = value;
    },
  };
}

describe('library auth helpers', () => {
  it('builds the audience list from the web client and Android env IDs', () => {
    expect(
      getAllowedGoogleAudiences({
        webClientId: 'web.apps.googleusercontent.com',
        androidClientIds: 'android-a.apps.googleusercontent.com, android-b.apps.googleusercontent.com',
      })
    ).toEqual([
      'web.apps.googleusercontent.com',
      'android-a.apps.googleusercontent.com',
      'android-b.apps.googleusercontent.com',
    ]);
  });

  it('keys blobs by Google sub, not the request email', () => {
    expect(blobNameForSub('110169484474386276334')).toBe('aura_user_sub_110169484474386276334.json');
    expect(legacyBlobNameForEmail('guest@aurabiomedical.org')).toBe(
      'aura_user_guest_aurabiomedical.org.json'
    );
  });

  it('extracts a bearer token and rejects other schemes', () => {
    expect(extractBearerToken(mockReq({ headers: { authorization: 'Bearer abc.def' } }))).toBe('abc.def');
    expect(extractBearerToken(mockReq({ headers: { authorization: 'Basic nope' } }))).toBeNull();
    expect(extractBearerToken(mockReq({ headers: {} }))).toBeNull();
  });

  it('restricts CORS to the AURA web, Vercel, Capacitor, and Windows origins', () => {
    expect(isAllowedLibraryOrigin('https://www.aurabiomedical.com')).toBe(true);
    expect(isAllowedLibraryOrigin('https://aurabiomedical.com')).toBe(true);
    expect(isAllowedLibraryOrigin('https://aura-biomedical-engine.vercel.app')).toBe(true);
    expect(isAllowedLibraryOrigin('capacitor://localhost')).toBe(true);
    expect(isAllowedLibraryOrigin('https://localhost')).toBe(true);
    expect(isAllowedLibraryOrigin('https://app.aura.redplanetapps.example')).toBe(true);
    expect(isAllowedLibraryOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedLibraryOrigin('https://evil.example')).toBe(false);
    expect(isAllowedLibraryOrigin('*')).toBe(false);
  });
});

describe('library API authorization', () => {
  const identity = { sub: 'sub-jane', email: 'jane@example.com', emailVerified: true };

  it('rejects a missing token with 401 and no diagnostics', async () => {
    const store = memoryStore();
    const handler = createLibraryHandler({
      verifyGoogleIdToken: vi.fn(),
      readUserRecord: store.readUserRecord,
      writeUserRecord: store.writeUserRecord,
    });
    const res = mockRes();
    await handler(
      mockReq({
        method: 'GET',
        headers: { origin: 'https://evil.example' },
        query: { email: 'anyone@example.com' },
      }),
      res
    );

    expect(res.statusCode).toBe(401);
    expect(res.body.status).toBe('error');
    expect(res.body.message).toMatch(/missing bearer token/i);
    expect(res.body.diagnostics).toBeUndefined();
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('rejects an invalid token with 401', async () => {
    const store = memoryStore();
    const handler = createLibraryHandler({
      verifyGoogleIdToken: vi.fn(async () => {
        throw new Error('bad token');
      }),
      readUserRecord: store.readUserRecord,
      writeUserRecord: store.writeUserRecord,
    });
    const res = mockRes();
    await handler(
      mockReq({
        method: 'GET',
        headers: { authorization: 'Bearer not-a-google-token' },
      }),
      res
    );
    expect(res.statusCode).toBe(401);
    expect(res.body.message).toMatch(/invalid token/i);
  });

  it('blocks Guest (and any unauthenticated caller) from reading or writing', async () => {
    const store = memoryStore({
      [legacyBlobNameForEmail('guest@aurabiomedical.org')]: { libraryItems: [{ name: 'shared' }] },
    });
    const handler = createLibraryHandler({
      verifyGoogleIdToken: vi.fn(),
      readUserRecord: store.readUserRecord,
      writeUserRecord: store.writeUserRecord,
    });

    const getRes = mockRes();
    await handler(
      mockReq({
        method: 'GET',
        query: { email: 'guest@aurabiomedical.org' },
      }),
      getRes
    );
    expect(getRes.statusCode).toBe(401);

    const postRes = mockRes();
    await handler(
      mockReq({
        method: 'POST',
        body: { email: 'guest@aurabiomedical.org', libraryItems: [{ name: 'hack' }] },
      }),
      postRes
    );
    expect(postRes.statusCode).toBe(401);
    expect(store.data[legacyBlobNameForEmail('guest@aurabiomedical.org')].libraryItems[0].name).toBe(
      'shared'
    );
  });

  it('returns the sub-keyed record for a valid token and never echoes diagnostics', async () => {
    const key = blobNameForSub(identity.sub);
    const store = memoryStore({
      [key]: { libraryItems: [{ name: 'Imatinib' }], darkMode: true },
    });
    const verifyGoogleIdToken = vi.fn(async (token) => {
      expect(token).toBe('valid-google-id-token');
      return identity;
    });
    const handler = createLibraryHandler({
      verifyGoogleIdToken,
      readUserRecord: store.readUserRecord,
      writeUserRecord: store.writeUserRecord,
    });
    const res = mockRes();
    await handler(
      mockReq({
        method: 'GET',
        headers: {
          authorization: 'Bearer valid-google-id-token',
          origin: 'https://www.aurabiomedical.com',
        },
        query: { email: 'attacker@example.com' },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      status: 'success',
      data: { libraryItems: [{ name: 'Imatinib' }], darkMode: true },
    });
    expect(res.body.diagnostics).toBeUndefined();
    expect(res.body).not.toHaveProperty('tokenPresent');
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://www.aurabiomedical.com');
  });

  it('migrates a legacy email-keyed blob onto the verified sub once', async () => {
    const legacyKey = legacyBlobNameForEmail(identity.email);
    const newKey = blobNameForSub(identity.sub);
    const store = memoryStore({
      [legacyKey]: { libraryItems: [{ name: 'Aspirin' }], glassmorphismIntensity: 70 },
    });
    const handler = createLibraryHandler({
      verifyGoogleIdToken: async () => identity,
      readUserRecord: store.readUserRecord,
      writeUserRecord: store.writeUserRecord,
    });

    const res = mockRes();
    await handler(
      mockReq({
        method: 'GET',
        headers: { authorization: 'Bearer valid' },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.data.libraryItems[0].name).toBe('Aspirin');
    expect(store.data[newKey].libraryItems[0].name).toBe('Aspirin');
    expect(store.data[newKey].migratedFromEmail).toBe(identity.email);
  });

  it('writes POST bodies under the verified sub and ignores a spoofed email', async () => {
    const store = memoryStore();
    const handler = createLibraryHandler({
      verifyGoogleIdToken: async () => identity,
      readUserRecord: store.readUserRecord,
      writeUserRecord: store.writeUserRecord,
    });
    const res = mockRes();
    await handler(
      mockReq({
        method: 'POST',
        headers: { authorization: 'Bearer valid' },
        body: {
          email: 'victim@example.com',
          libraryItems: [{ name: 'BRCA1' }],
        },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(store.data[legacyBlobNameForEmail('victim@example.com')]).toBeUndefined();
    expect(store.data[blobNameForSub(identity.sub)].libraryItems[0].name).toBe('BRCA1');
  });

  it('answers CORS preflight without requiring a token', async () => {
    const handler = createLibraryHandler({
      verifyGoogleIdToken: vi.fn(),
    });
    const res = mockRes();
    await handler(
      mockReq({
        method: 'OPTIONS',
        headers: { origin: 'https://localhost' },
      }),
      res
    );
    expect(res.statusCode).toBe(204);
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://localhost');
    expect(res.headers['Access-Control-Allow-Headers']).toMatch(/Authorization/);
  });
});
