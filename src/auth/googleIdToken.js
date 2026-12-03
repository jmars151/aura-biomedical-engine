import { decodeJwt, GOOGLE_WEB_CLIENT_ID } from './googleAuth';

export const ID_TOKEN_STORAGE_KEY = 'aura_google_id_token';

let memoryToken = null;

export function storeGoogleIdToken(token, storage = globalThis.localStorage) {
  memoryToken = token || null;
  if (!storage) return;
  try {
    if (token) {
      storage.setItem(ID_TOKEN_STORAGE_KEY, token);
    } else {
      storage.removeItem(ID_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore quota / private-mode failures
  }
}

export function readGoogleIdToken(storage = globalThis.localStorage) {
  if (memoryToken) return memoryToken;
  if (!storage) return null;
  try {
    const stored = storage.getItem(ID_TOKEN_STORAGE_KEY);
    if (stored) memoryToken = stored;
    return stored;
  } catch {
    return memoryToken;
  }
}

export function clearGoogleIdToken(storage = globalThis.localStorage) {
  memoryToken = null;
  if (!storage) return;
  try {
    storage.removeItem(ID_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isGoogleIdTokenFresh(token, nowMs = Date.now(), skewMs = 60_000) {
  if (!token) return false;
  const payload = decodeJwt(token);
  if (!payload?.exp || typeof payload.exp !== 'number') return false;
  return payload.exp * 1000 > nowMs + skewMs;
}

export function refreshWebGoogleIdToken({
  google = globalThis.google,
  clientId = GOOGLE_WEB_CLIENT_ID,
  timeoutMs = 8_000,
} = {}) {
  return new Promise((resolve) => {
    if (!google?.accounts?.id?.initialize) {
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    try {
      google.accounts.id.initialize({
        client_id: clientId,
        auto_select: true,
        callback: (response) => {
          clearTimeout(timer);
          finish(response?.credential || null);
        },
      });
      google.accounts.id.prompt?.((notification) => {
        if (
          notification?.isNotDisplayed?.() ||
          notification?.isSkippedMoment?.() ||
          notification?.isDismissedMoment?.()
        ) {
          clearTimeout(timer);
          finish(null);
        }
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * Return a still-valid Google ID token, attempting a silent refresh when the
 * stored one is missing or expired. Returns null so callers can stay device-only.
 */
export async function ensureGoogleIdToken({
  storage = globalThis.localStorage,
  isNative = false,
  refreshNative,
  refreshWeb,
} = {}) {
  const existing = readGoogleIdToken(storage);
  if (isGoogleIdTokenFresh(existing)) return existing;

  try {
    let refreshed = null;
    if (isNative && typeof refreshNative === 'function') {
      refreshed = await refreshNative();
    } else if (!isNative && typeof refreshWeb === 'function') {
      refreshed = await refreshWeb();
    }
    if (refreshed && isGoogleIdTokenFresh(refreshed)) {
      storeGoogleIdToken(refreshed, storage);
      return refreshed;
    }
  } catch (error) {
    console.warn('Google ID token refresh failed; library stays on this device', error);
  }

  return null;
}
