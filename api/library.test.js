/** @vitest-environment node */
import { describe, expect, it, vi } from 'vitest';
import {
  PRIVATE_BLOB_TOKEN_ENV,
  PRIVATE_STORAGE_UNAVAILABLE_MESSAGE,
  PUBLIC_BLOB_TOKEN_ENV,
  blobNameForSub,
  createLibraryHandler,
  extractBearerToken,
  getAllowedGoogleAudiences,
  getLibraryStorageMode,
  getPublicBlobListOptions,
  isAllowedLibraryOrigin,
  legacyBlobNameForEmail,
  readPublicLegacyBlob,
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

describe('dual-store blob migration', () => {
  const identity = { sub: 'sub-jane', email: 'jane@example.com', emailVerified: true };

  it('treats a missing private token as unavailable when the old public store is still configured', () => {
    expect(getLibraryStorageMode({ privateToken: 'priv', publicToken: 'pub' })).toBe('private');
    expect(getLibraryStorageMode({ publicToken: 'pub' })).toBe('unavailable');
    expect(getLibraryStorageMode({ storeId: 'store_abc' })).toBe('unavailable');
    expect(getLibraryStorageMode({})).toBe('local');
  });

  it('reads the email-keyed blob from the public store and writes the sub-keyed blob only to the private store', async () => {
    const legacyKey = legacyBlobNameForEmail(identity.email);
    const newKey = blobNameForSub(identity.sub);
    const publicStore = {
      [legacyKey]: { libraryItems: [{ name: 'Aspirin' }], glassmorphismIntensity: 70 },
    };
    const privateStore = {};
    const writePrivateRecord = vi.fn(async (key, value) => {
      privateStore[key] = value;
    });
    const readLegacyRecord = vi.fn(async (key) => publicStore[key] ?? null);

    const handler = createLibraryHandler({
      verifyGoogleIdToken: async () => identity,
      getStorageMode: () => 'private',
      readPrivateRecord: async (key) => privateStore[key] ?? null,
      writePrivateRecord,
      readLegacyRecord,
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
    expect(readLegacyRecord).toHaveBeenCalledWith(legacyKey);
    expect(writePrivateRecord).toHaveBeenCalledTimes(1);
    expect(privateStore[newKey].libraryItems[0].name).toBe('Aspirin');
    expect(privateStore[newKey].migratedFromEmail).toBe(identity.email);
    expect(publicStore[newKey]).toBeUndefined();
    expect(publicStore[legacyKey].libraryItems[0].name).toBe('Aspirin');
  });

  it('returns 503 and does not write to the public store when the private token is missing', async () => {
    const publicStore = {};
    const writePrivateRecord = vi.fn(async (key, value) => {
      publicStore[key] = value;
    });
    const handler = createLibraryHandler({
      verifyGoogleIdToken: async () => identity,
      getStorageMode: () => 'unavailable',
      readPrivateRecord: vi.fn(),
      writePrivateRecord,
      readLegacyRecord: vi.fn(),
    });

    const getRes = mockRes();
    await handler(
      mockReq({
        method: 'GET',
        headers: { authorization: 'Bearer valid' },
      }),
      getRes
    );
    expect(getRes.statusCode).toBe(503);
    expect(getRes.body.message).toBe(PRIVATE_STORAGE_UNAVAILABLE_MESSAGE);
    expect(writePrivateRecord).not.toHaveBeenCalled();

    const postRes = mockRes();
    await handler(
      mockReq({
        method: 'POST',
        headers: { authorization: 'Bearer valid' },
        body: { libraryItems: [{ name: 'should-not-persist' }] },
      }),
      postRes
    );
    expect(postRes.statusCode).toBe(503);
    expect(postRes.body.message).toBe(PRIVATE_STORAGE_UNAVAILABLE_MESSAGE);
    expect(writePrivateRecord).not.toHaveBeenCalled();
    expect(Object.keys(publicStore)).toEqual([]);
  });

  it('lists legacy public blobs via OIDC (no RW token) when BLOB_STORE_ID is set', async () => {
    expect(getPublicBlobListOptions({ publicToken: 'rw_public', storeId: 'store_public' })).toEqual({
      token: 'rw_public',
    });
    expect(getPublicBlobListOptions({ publicToken: '', storeId: 'store_public' })).toEqual({
      storeId: 'store_public',
    });
    expect(getPublicBlobListOptions({ publicToken: '', storeId: '' })).toBeNull();

    const filename = legacyBlobNameForEmail('jane@example.com');
    const listBlobs = vi.fn(async (options) => {
      expect(options.prefix).toBe(filename);
      expect(options.token).toBeUndefined();
      expect(options.storeId).toBe('store_oidc_public');
      return {
        blobs: [{ pathname: filename, url: 'https://public.blob.vercel-storage.com/' + filename }],
      };
    });
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ libraryItems: [{ name: 'MigratedFromOidc' }] }),
    }));

    const data = await readPublicLegacyBlob(filename, {
      publicToken: '',
      storeId: 'store_oidc_public',
      listBlobs,
      fetchImpl,
    });

    expect(data.libraryItems[0].name).toBe('MigratedFromOidc');
    expect(listBlobs).toHaveBeenCalledTimes(1);
    expect(listBlobs.mock.calls[0][0]).not.toHaveProperty('token');
  });

  it('migrates via the OIDC public-store path when BLOB_READ_WRITE_TOKEN is absent', async () => {
    const legacyKey = legacyBlobNameForEmail(identity.email);
    const newKey = blobNameForSub(identity.sub);
    const privateStore = {};
    const writePrivateRecord = vi.fn(async (key, value) => {
      privateStore[key] = value;
    });
    const readLegacyRecord = vi.fn(async (key) => {
      expect(key).toBe(legacyKey);
      return { libraryItems: [{ name: 'OidcGuestLib' }] };
    });

    const handler = createLibraryHandler({
      verifyGoogleIdToken: async () => identity,
      getStorageMode: () => 'private',
      readPrivateRecord: async (key) => privateStore[key] ?? null,
      writePrivateRecord,
      readLegacyRecord,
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
    expect(res.body.data.libraryItems[0].name).toBe('OidcGuestLib');
    expect(privateStore[newKey].libraryItems[0].name).toBe('OidcGuestLib');
    expect(writePrivateRecord).toHaveBeenCalledTimes(1);
  });

  it('does not list the public store when neither a public token nor store id is configured', async () => {
    const listBlobs = vi.fn();
    await expect(
      readPublicLegacyBlob('aura_user_nobody.json', {
        publicToken: '',
        storeId: '',
        listBlobs,
        fetchImpl: vi.fn(),
      })
    ).resolves.toBeNull();
    expect(listBlobs).not.toHaveBeenCalled();
  });

  it('fails closed with 503 from env when only the old public token is set', async () => {
    const previousPrivate = process.env[PRIVATE_BLOB_TOKEN_ENV];
    const previousPublic = process.env[PUBLIC_BLOB_TOKEN_ENV];
    delete process.env[PRIVATE_BLOB_TOKEN_ENV];
    process.env[PUBLIC_BLOB_TOKEN_ENV] = 'vercel_blob_rw_public_old';

    try {
      const writeUserRecord = vi.fn();
      const handler = createLibraryHandler({
        verifyGoogleIdToken: async () => identity,
        writeUserRecord,
      });
      const res = mockRes();
      await handler(
        mockReq({
          method: 'POST',
          headers: { authorization: 'Bearer valid' },
          body: { libraryItems: [{ name: 'nope' }] },
        }),
        res
      );
      expect(res.statusCode).toBe(503);
      expect(res.body.status).toBe('error');
      expect(writeUserRecord).not.toHaveBeenCalled();
    } finally {
      if (previousPrivate === undefined) delete process.env[PRIVATE_BLOB_TOKEN_ENV];
      else process.env[PRIVATE_BLOB_TOKEN_ENV] = previousPrivate;
      if (previousPublic === undefined) delete process.env[PUBLIC_BLOB_TOKEN_ENV];
      else process.env[PUBLIC_BLOB_TOKEN_ENV] = previousPublic;
    }
  });
});
