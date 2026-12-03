import { describe, expect, it, vi } from 'vitest';
import { GUEST_USER } from './guestUser';
import { canCloudSyncLibrary, loadCloudLibrary, saveCloudLibrary } from './libraryClient';

const googleUser = {
  email: 'jane@example.com',
  name: 'Jane',
  isGoogle: true,
};

describe('canCloudSyncLibrary', () => {
  it('allows only verified Google users', () => {
    expect(canCloudSyncLibrary(googleUser)).toBe(true);
    expect(canCloudSyncLibrary(GUEST_USER)).toBe(false);
    expect(canCloudSyncLibrary({ email: 'typed@example.com', isGoogle: false })).toBe(false);
    expect(canCloudSyncLibrary(null)).toBe(false);
  });
});

describe('library client', () => {
  it('never calls /api/library for Guest or email users', async () => {
    const fetchImpl = vi.fn();
    await expect(loadCloudLibrary({ user: GUEST_USER, getAccessToken: async () => 'tok', fetchImpl })).resolves.toEqual({
      ok: false,
      reason: 'device-only',
    });
    await expect(
      saveCloudLibrary({
        user: { email: 'typed@example.com', isGoogle: false },
        getAccessToken: async () => 'tok',
        data: { libraryItems: [] },
        fetchImpl,
      })
    ).resolves.toEqual({ ok: false, reason: 'device-only' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stays device-only when there is no valid token', async () => {
    const fetchImpl = vi.fn();
    await expect(
      loadCloudLibrary({ user: googleUser, getAccessToken: async () => null, fetchImpl })
    ).resolves.toEqual({ ok: false, reason: 'no-token' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends the bearer token and ignores client-supplied emails', async () => {
    const fetchImpl = vi.fn(async (url, options) => {
      expect(url).toBe('/api/library');
      expect(options.headers.Authorization).toBe('Bearer id-token');
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        expect(body.email).toBeUndefined();
        return { ok: true, status: 200, json: async () => ({ status: 'success' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'success', data: { libraryItems: [{ name: 'Aspirin' }] } }),
      };
    });

    await expect(
      loadCloudLibrary({ user: googleUser, getAccessToken: async () => 'id-token', fetchImpl })
    ).resolves.toEqual({
      ok: true,
      data: { libraryItems: [{ name: 'Aspirin' }] },
    });

    await expect(
      saveCloudLibrary({
        user: googleUser,
        getAccessToken: async () => 'id-token',
        data: { libraryItems: [] },
        fetchImpl,
      })
    ).resolves.toEqual({ ok: true });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('treats 401 as unauthorized so the app can fall back to the device', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ status: 'error', message: 'Unauthorized' }),
    }));
    await expect(
      loadCloudLibrary({ user: googleUser, getAccessToken: async () => 'expired', fetchImpl })
    ).resolves.toEqual({ ok: false, reason: 'unauthorized' });
  });
});
