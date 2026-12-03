import { Capacitor } from '@capacitor/core';
import { isNativePlatform } from '../auth/googleAuth';

/** Production site that hosts the Vercel /api routes. */
export const PRODUCTION_API_ORIGIN = 'https://www.aurabiomedical.com';

/**
 * Capacitor Android/iOS load the UI from a local WebView origin
 * (`https://localhost` / `capacitor://localhost`), so relative `/api/*`
 * never reaches Vercel. Point those builds at the live site, matching
 * the Windows WebView2 host rewrite.
 */
export function resolveApiUrl(path, { native = false } = {}) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (native) {
    return `${PRODUCTION_API_ORIGIN}${normalized}`;
  }
  return normalized;
}

export function apiUrl(path, capacitor = Capacitor) {
  return resolveApiUrl(path, { native: isNativePlatform(capacitor) });
}
