import { list, put, get } from '@vercel/blob';
import fs from 'fs/promises';
import path from 'path';
import { OAuth2Client } from 'google-auth-library';

const DB_PATH = path.join(process.cwd(), 'api', 'library_db.json');

export const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '410691676577-k3e48h90p08r87u9ecgfhdrr6s3ml76h.apps.googleusercontent.com';

/** New private Blob store. All sub-keyed library records are read/written here. */
export const PRIVATE_BLOB_TOKEN_ENV = 'BLOB_PRIVATE_READ_WRITE_TOKEN';
/** Old public Blob store. Used only to read legacy email-keyed blobs during migration. */
export const PUBLIC_BLOB_TOKEN_ENV = 'BLOB_READ_WRITE_TOKEN';

export const PRIVATE_STORAGE_UNAVAILABLE_MESSAGE =
  'Private library storage is not configured';

const WINDOWS_APP_ORIGIN = 'https://app.aura.redplanetapps.example';

const EXACT_ALLOWED_ORIGINS = new Set([
  'https://aurabiomedical.com',
  'https://www.aurabiomedical.com',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  WINDOWS_APP_ORIGIN,
]);

export function getLibraryStorageMode({
  privateToken = process.env[PRIVATE_BLOB_TOKEN_ENV],
  publicToken = process.env[PUBLIC_BLOB_TOKEN_ENV],
  storeId = process.env.BLOB_STORE_ID,
} = {}) {
  if (privateToken) return 'private';
  if (publicToken || storeId) return 'unavailable';
  return 'local';
}

/**
 * Auth for reading the old public store. Master already listed blobs with no
 * token when BLOB_STORE_ID was set (Vercel OIDC). A static public RW token is
 * optional and must not be required for migration.
 *
 * Returns `{ token }` when a public RW token exists, `{ storeId }` for OIDC,
 * or null when the public store is not configured at all.
 */
export function getPublicBlobListOptions({
  publicToken = process.env[PUBLIC_BLOB_TOKEN_ENV],
  storeId = process.env.BLOB_STORE_ID,
} = {}) {
  if (publicToken) return { token: publicToken };
  if (storeId) return { storeId };
  return null;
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

function privateStoreError(message = PRIVATE_STORAGE_UNAVAILABLE_MESSAGE) {
  const error = new Error(message);
  error.statusCode = 503;
  error.code = 'PRIVATE_BLOB_UNAVAILABLE';
  return error;
}

async function parseBlobStream(result) {
  if (!result) return null;
  if (result.statusCode && result.statusCode !== 200) return null;
  if (result.stream) {
    const text = await new Response(result.stream).text();
    return text ? JSON.parse(text) : null;
  }
  return null;
}

async function readPrivateBlob(filename) {
  const token = process.env[PRIVATE_BLOB_TOKEN_ENV];
  if (!token) throw privateStoreError();
  try {
    const result = await get(filename, { access: 'private', token });
    return await parseBlobStream(result);
  } catch (err) {
    if (err?.statusCode === 404 || err?.name === 'BlobNotFoundError') return null;
    console.error('Error reading from private Vercel Blob:', err);
    throw privateStoreError('Private library storage is unavailable');
  }
}

async function writePrivateBlob(filename, data) {
  const token = process.env[PRIVATE_BLOB_TOKEN_ENV];
  if (!token) throw privateStoreError();
  try {
    await put(filename, JSON.stringify(data), {
      access: 'private',
      token,
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  } catch (err) {
    console.error('Error writing to private Vercel Blob:', err);
    throw privateStoreError('Private library storage is unavailable');
  }
}

export async function readPublicLegacyBlob(
  filename,
  {
    publicToken = process.env[PUBLIC_BLOB_TOKEN_ENV],
    storeId = process.env.BLOB_STORE_ID,
    listBlobs = list,
    fetchImpl = fetch,
  } = {}
) {
  const auth = getPublicBlobListOptions({ publicToken, storeId });
  if (!auth) return null;
  try {
    const { blobs } = await listBlobs({ prefix: filename, ...auth });
    const exactBlob = blobs?.find((b) => b.pathname === filename);
    if (!exactBlob?.url) return null;
    const response = await fetchImpl(exactBlob.url);
    if (!response.ok) return null;
    return await response.json();
  } catch (err) {
    console.error('Error reading legacy blob from public store:', err);
    return null;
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

export async function defaultReadPrivateRecord(key) {
  const mode = getLibraryStorageMode();
  if (mode === 'unavailable') throw privateStoreError();
  if (mode === 'local') return readLocalDb(key);
  return readPrivateBlob(key);
}

export async function defaultWritePrivateRecord(key, data) {
  const mode = getLibraryStorageMode();
  if (mode === 'unavailable') throw privateStoreError();
  if (mode === 'local') {
    await writeLocalDb(key, data);
    return;
  }
  await writePrivateBlob(key, data);
}

export async function defaultReadLegacyRecord(key) {
  const mode = getLibraryStorageMode();
  if (mode === 'local') return readLocalDb(key);
  return readPublicLegacyBlob(key);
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

function serviceUnavailable(res, message = PRIVATE_STORAGE_UNAVAILABLE_MESSAGE) {
  return res.status(503).json({ status: 'error', message });
}

export function createLibraryHandler({
  verifyGoogleIdToken = defaultVerifyGoogleIdToken,
  getStorageMode = getLibraryStorageMode,
  readPrivateRecord,
  writePrivateRecord,
  readLegacyRecord,
  readUserRecord,
  writeUserRecord,
} = {}) {
  const readPrivate = readPrivateRecord || readUserRecord || defaultReadPrivateRecord;
  const writePrivate = writePrivateRecord || writeUserRecord || defaultWritePrivateRecord;
  const readLegacy = readLegacyRecord || readUserRecord || defaultReadLegacyRecord;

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

      const mode = getStorageMode();
      if (mode === 'unavailable') {
        return serviceUnavailable(res);
      }

      const recordKey = blobNameForSub(identity.sub);

      const readWithMigration = async () => {
        const existing = await readPrivate(recordKey);
        if (existing) return existing;

        if (identity.email) {
          const legacyKey = legacyBlobNameForEmail(identity.email);
          const legacy = await readLegacy(legacyKey);
          if (legacy) {
            const migrated = {
              ...legacy,
              migratedFromEmail: identity.email,
              migratedAt: new Date().toISOString(),
            };
            await writePrivate(recordKey, migrated);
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
        await writePrivate(recordKey, userData);
        return res.status(200).json({
          status: 'success',
          message: 'User settings saved successfully',
        });
      }

      return res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    } catch (error) {
      if (error.statusCode === 503 || error.code === 'PRIVATE_BLOB_UNAVAILABLE') {
        return serviceUnavailable(res, error.message || PRIVATE_STORAGE_UNAVAILABLE_MESSAGE);
      }
      console.error('Error in library API handler:', error);
      return res.status(500).json({ status: 'error', message: 'Internal Server Error' });
    }
  };
}

export default createLibraryHandler();
