import { list, put, get } from '@vercel/blob';
import fs from 'fs/promises';
import path from 'path';
import { OAuth2Client } from 'google-auth-library';

const DB_PATH = path.join(process.cwd(), 'api', 'library_db.json');
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

export const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '410691676577-k3e48h90p08r87u9ecgfhdrr6s3ml76h.apps.googleusercontent.com';

const WINDOWS_APP_ORIGIN = 'https://app.aura.redplanetapps.example';

const EXACT_ALLOWED_ORIGINS = new Set([
  'https://aurabiomedical.com',
  'https://www.aurabiomedical.com',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  WINDOWS_APP_ORIGIN,
]);

function isBlobConfigured() {
  return !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

export function getAllowedGoogleAudiences({
  webClientId = process.env.GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID,
  androidClientIds = process.env.GOOGLE_ANDROID_CLIENT_IDS || '',
} = {}) {
  const android = String(androidClientIds)
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set([webClientId, ...android].filter(Boolean))];
}

export function isAllowedLibraryOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  if (EXACT_ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol === 'https:' && url.hostname.endsWith('.vercel.app')) {
      return true;
    }
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function applyLibraryCors(req, res) {
  const origin = getHeader(req, 'origin');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, X-Requested-With'
  );
  if (origin && isAllowedLibraryOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
}

function getHeader(req, name) {
  const headers = req.headers || {};
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const direct = headers[name] || headers[name.toLowerCase()] || headers[name.toUpperCase()];
  return Array.isArray(direct) ? direct[0] : direct;
}

export function extractBearerToken(req) {
  const header = getHeader(req, 'authorization');
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function blobNameForSub(sub) {
  const safe = String(sub).replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `aura_user_sub_${safe}.json`;
}

export function legacyBlobNameForEmail(email) {
  return `aura_user_${String(email).replace(/[^a-zA-Z0-9_.-]/g, '_')}.json`;
}

function blobAuthOptions() {
  return BLOB_TOKEN ? { token: BLOB_TOKEN } : {};
}

async function readBlobByPathname(filename) {
  const auth = blobAuthOptions();

  try {
    const result = await get(filename, { access: 'private', ...auth });
    if (result && result.statusCode && result.statusCode !== 200) {
      // fall through to public/legacy
    } else if (result?.stream) {
      const text = await new Response(result.stream).text();
      if (text) return JSON.parse(text);
    }
  } catch {
    // Store may be public-only, or the object may not exist yet.
  }

  try {
    const { blobs } = await list({ prefix: filename, ...auth });
    const exactBlob = blobs?.find((b) => b.pathname === filename);
    if (exactBlob?.url) {
      const response = await fetch(exactBlob.url);
      if (response.ok) {
        return await response.json();
      }
    }
  } catch (err) {
    console.error('Error reading from Vercel Blob:', err);
    throw err;
  }

  return null;
}

async function writeBlobByPathname(filename, data) {
  const payload = JSON.stringify(data);
  const baseOptions = {
    addRandomSuffix: false,
    allowOverwrite: true,
    ...blobAuthOptions(),
  };

  try {
    await put(filename, payload, { ...baseOptions, access: 'private' });
    return;
  } catch (privateErr) {
    // Public Blob stores reject access: 'private'. Keep the pathname keyed by
    // Google `sub` (unguessable compared to email) and never return the URL.
    try {
      await put(filename, payload, { ...baseOptions, access: 'public' });
      return;
    } catch (publicErr) {
      console.error('Error writing to Vercel Blob:', privateErr, publicErr);
      throw publicErr;
    }
  }
}

async function readLocalDb(key) {
  try {
    const content = await fs.readFile(DB_PATH, 'utf-8');
    const db = JSON.parse(content);
    return db[key] || null;
  } catch {
    return null;
  }
}

async function writeLocalDb(key, data) {
  let db = {};
  try {
    const content = await fs.readFile(DB_PATH, 'utf-8');
    db = JSON.parse(content);
  } catch {
    // start empty
  }
  db[key] = data;
  await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

export async function defaultReadUserRecord(key) {
  if (isBlobConfigured()) {
    return readBlobByPathname(key);
  }
  return readLocalDb(key);
}

export async function defaultWriteUserRecord(key, data) {
  if (isBlobConfigured()) {
    await writeBlobByPathname(key, data);
    return;
  }
  await writeLocalDb(key, data);
}

export async function defaultVerifyGoogleIdToken(idToken, audiences = getAllowedGoogleAudiences()) {
  const client = new OAuth2Client();
  const ticket = await client.verifyIdToken({
    idToken,
    audience: audiences,
  });
  const payload = ticket.getPayload();
  if (!payload?.sub) {
    const error = new Error('Token missing subject');
    error.statusCode = 401;
    throw error;
  }
  return {
    sub: payload.sub,
    email: payload.email || null,
    emailVerified: payload.email_verified === true,
  };
}

function unauthorized(res, message = 'Unauthorized') {
  return res.status(401).json({ status: 'error', message });
}

export function createLibraryHandler({
  verifyGoogleIdToken = defaultVerifyGoogleIdToken,
  readUserRecord = defaultReadUserRecord,
  writeUserRecord = defaultWriteUserRecord,
} = {}) {
  return async function handler(req, res) {
    applyLibraryCors(req, res);

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    try {
      const token = extractBearerToken(req);
      if (!token) {
        return unauthorized(res, 'Missing bearer token');
      }

      let identity;
      try {
        identity = await verifyGoogleIdToken(token);
      } catch {
        return unauthorized(res, 'Invalid token');
      }

      if (!identity?.sub) {
        return unauthorized(res, 'Invalid token');
      }

      const recordKey = blobNameForSub(identity.sub);

      const readWithMigration = async () => {
        const existing = await readUserRecord(recordKey);
        if (existing) return existing;

        if (identity.email) {
          const legacyKey = legacyBlobNameForEmail(identity.email);
          const legacy = await readUserRecord(legacyKey);
          if (legacy) {
            const migrated = {
              ...legacy,
              migratedFromEmail: identity.email,
              migratedAt: new Date().toISOString(),
            };
            await writeUserRecord(recordKey, migrated);
            return migrated;
          }
        }

        return null;
      };

      if (req.method === 'GET') {
        const userData = await readWithMigration();
        return res.status(200).json({
          status: 'success',
          data: userData,
        });
      }

      if (req.method === 'POST') {
        const body = req.body || {};
        const userData = {
          libraryItems: body.libraryItems || [],
          glassmorphismIntensity: body.glassmorphismIntensity ?? 80,
          darkMode: body.darkMode ?? true,
          pendingAnalyses: body.pendingAnalyses || [],
          notifications: body.notifications || [],
          updatedAt: new Date().toISOString(),
        };
        await writeUserRecord(recordKey, userData);
        return res.status(200).json({
          status: 'success',
          message: 'User settings saved successfully',
        });
      }

      return res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    } catch (error) {
      console.error('Error in library API handler:', error);
      return res.status(500).json({ status: 'error', message: 'Internal Server Error' });
    }
  };
}

export default createLibraryHandler();
