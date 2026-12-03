import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ID_TOKEN_STORAGE_KEY,
  clearGoogleIdToken,
  ensureGoogleIdToken,
  isGoogleIdTokenFresh,
  readGoogleIdToken,
  refreshWebGoogleIdToken,
  storeGoogleIdToken,
} from './googleIdToken';

function makeJwt(payload) {
  const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const body = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${header}.${body}.sig`;
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
    removeItem: (key) => {
      delete data[key];
    },
    get data() {
      return data;
    },
  };
}

describe('Google ID token storage', () => {
  afterEach(() => {
    clearGoogleIdToken(memoryStorage());
  });

  it('treats tokens as fresh until near expiry', () => {
    const fresh = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    const expired = makeJwt({ exp: Math.floor(Date.now() / 1000) - 10 });
    expect(isGoogleIdTokenFresh(fresh)).toBe(true);
    expect(isGoogleIdTokenFresh(expired)).toBe(false);
    expect(isGoogleIdTokenFresh(null)).toBe(false);
  });

  it('round-trips the token through storage', () => {
    const storage = memoryStorage();
    const token = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: '1' });
    storeGoogleIdToken(token, storage);
    expect(storage.data[ID_TOKEN_STORAGE_KEY]).toBe(token);
    expect(readGoogleIdToken(storage)).toBe(token);
    clearGoogleIdToken(storage);
    expect(storage.data[ID_TOKEN_STORAGE_KEY]).toBeUndefined();
  });

  it('returns the stored token when it is still valid', async () => {
    const storage = memoryStorage();
    const token = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    storeGoogleIdToken(token, storage);
    const refreshWeb = vi.fn();
    await expect(ensureGoogleIdToken({ storage, refreshWeb })).resolves.toBe(token);
    expect(refreshWeb).not.toHaveBeenCalled();
  });

  it('refreshes an expired token and falls back to device-only on failure', async () => {
    const storage = memoryStorage();
    storeGoogleIdToken(makeJwt({ exp: Math.floor(Date.now() / 1000) - 5 }), storage);

    const next = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    await expect(
      ensureGoogleIdToken({
        storage,
        refreshWeb: async () => next,
      })
    ).resolves.toBe(next);

    clearGoogleIdToken(storage);
    await expect(
      ensureGoogleIdToken({
        storage: memoryStorage(),
        refreshWeb: async () => {
          throw new Error('prompt closed');
        },
      })
    ).resolves.toBeNull();
  });

  it('uses native refresh only on native platforms', async () => {
    const refreshNative = vi.fn(async () => makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 }));
    const refreshWeb = vi.fn(async () => makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 }));
    const storage = memoryStorage();

    await ensureGoogleIdToken({ storage, isNative: true, refreshNative, refreshWeb });
    expect(refreshNative).toHaveBeenCalledTimes(1);
    expect(refreshWeb).not.toHaveBeenCalled();
  });
});

describe('refreshWebGoogleIdToken', () => {
  it('resolves null when GIS is unavailable', async () => {
    await expect(refreshWebGoogleIdToken({ google: {} })).resolves.toBeNull();
  });

  it('returns the credential from a silent GIS prompt', async () => {
    const token = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    const google = {
      accounts: {
        id: {
          initialize: ({ callback }) => {
            callback({ credential: token });
          },
          prompt: () => {},
        },
      },
    };
    await expect(refreshWebGoogleIdToken({ google, timeoutMs: 200 })).resolves.toBe(token);
  });
});
