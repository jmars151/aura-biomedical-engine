import { describe, expect, it } from 'vitest';
import { PRODUCTION_API_ORIGIN, apiUrl, resolveApiUrl } from './apiOrigin';

describe('resolveApiUrl', () => {
  it('keeps relative /api paths on web so the Vite/Vercel host serves them', () => {
    expect(resolveApiUrl('/api/library')).toBe('/api/library');
    expect(resolveApiUrl('api/align')).toBe('/api/align');
  });

  it('rewrites native Capacitor calls to the production site', () => {
    expect(resolveApiUrl('/api/library', { native: true })).toBe(
      `${PRODUCTION_API_ORIGIN}/api/library`
    );
  });
});

describe('apiUrl', () => {
  it('uses the Capacitor native flag when provided', () => {
    expect(apiUrl('/api/contact', { isNativePlatform: () => true })).toBe(
      `${PRODUCTION_API_ORIGIN}/api/contact`
    );
    expect(apiUrl('/api/contact', { isNativePlatform: () => false })).toBe('/api/contact');
  });
});
