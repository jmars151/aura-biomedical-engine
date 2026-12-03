import { apiUrl } from '../lib/apiOrigin';
import { isGuestUser } from './guestUser';

/** Cloud library sync is Google-verified users only. Guest and email stay on-device. */
export function canCloudSyncLibrary(user) {
  return Boolean(user && user.isGoogle === true && user.email && !isGuestUser(user));
}

export async function loadCloudLibrary({ user, getAccessToken, fetchImpl = fetch } = {}) {
  if (!canCloudSyncLibrary(user)) {
    return { ok: false, reason: 'device-only' };
  }
  const token = await getAccessToken?.();
  if (!token) {
    return { ok: false, reason: 'no-token' };
  }

  const response = await fetchImpl(apiUrl('/api/library'), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (response.status === 401) {
    return { ok: false, reason: 'unauthorized' };
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch library (${response.status})`);
  }

  const json = await response.json();
  if (json.status !== 'success') {
    throw new Error(json.message || 'Failed to fetch library');
  }
  return { ok: true, data: json.data ?? null };
}

export async function saveCloudLibrary({ user, getAccessToken, data, fetchImpl = fetch } = {}) {
  if (!canCloudSyncLibrary(user)) {
    return { ok: false, reason: 'device-only' };
  }
  const token = await getAccessToken?.();
  if (!token) {
    return { ok: false, reason: 'no-token' };
  }

  const response = await fetchImpl(apiUrl('/api/library'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data || {}),
  });

  if (response.status === 401) {
    return { ok: false, reason: 'unauthorized' };
  }
  if (!response.ok) {
    throw new Error(`Failed to save library (${response.status})`);
  }
  return { ok: true };
}
