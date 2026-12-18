import crypto from 'node:crypto';
import type { ApiRequest, ApiResponse } from './httpTypes.js';
import { getDatabase, isMongoConfigured } from './mongodb.js';

export const MAX_STAFF_USERS = 2;

export interface UserDoc {
  email: string;
  username: string;
  name: string;
  role: 'admin' | 'staff';
  passwordHash: string;
  createdAt: string;
}

export interface AuthPayload {
  email: string;
  username: string;
  name: string;
  role: 'admin' | 'staff';
  exp: number;
}

const globalWithAuth = globalThis as typeof globalThis & {
  __ephemeralAuthSecret?: string;
};

async function getSigningSecret(): Promise<string> {
  const envSecret = process.env.AUTH_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  if (isMongoConfigured()) {
    try {
      const db = await getDatabase();
      const cfgCol = db.collection<{ key: string; value: string }>('app_config');
      const existing = await cfgCol.findOne({ key: 'auth_signing_secret' });
      if (existing?.value) {
        return existing.value;
      }
      const generated = crypto.randomBytes(32).toString('hex');
      await cfgCol.updateOne(
        { key: 'auth_signing_secret' },
        { $setOnInsert: { key: 'auth_signing_secret', value: generated } },
        { upsert: true }
      );
      const saved = await cfgCol.findOne({ key: 'auth_signing_secret' });
      if (saved?.value) return saved.value;
    } catch {
      // Fall back to process-local secret
    }
  }

  if (!globalWithAuth.__ephemeralAuthSecret) {
    globalWithAuth.__ephemeralAuthSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalWithAuth.__ephemeralAuthSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export async function signAuthToken(user: {
  email: string;
  username: string;
  name: string;
  role: 'admin' | 'staff';
}): Promise<string> {
  const secret = await getSigningSecret();
  const payload: AuthPayload = {
    email: user.email,
    username: user.username,
    name: user.name,
    role: user.role,
    exp: Date.now() + 12 * 60 * 60 * 1000
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export async function verifyAuthToken(authHeader: string | undefined): Promise<AuthPayload | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const secret = await getSigningSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthPayload;
    if (!parsed.email || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: ApiRequest,
  res: ApiResponse
): Promise<AuthPayload | null> {
  const user = await verifyAuthToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized. Please sign in.' });
    return null;
  }
  return user;
}
