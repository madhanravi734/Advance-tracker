export interface AuthUser {
  email: string;
  username: string;
  name: string;
  role: 'admin' | 'staff';
  createdAt?: string;
}

export interface AuthStatus {
  mode: 'server' | 'local';
  needsSetup: boolean;
  staffCount: number;
  maxStaffUsers: number;
  emailConfigured: boolean;
  offlineCached: boolean;
  serverError?: string;
}

export interface AuthSession {
  mode: 'server' | 'local';
  token: string;
  user: AuthUser;
  offline?: boolean;
}

export const MAX_STAFF_USERS = 2;

const LOCAL_USERS_KEY = 'advance_tracker_local_users_v3';
const OFFLINE_VERIFIERS_KEY = 'advance_tracker_offline_verifiers_v1';

interface StoredUserRecord {
  email: string;
  username: string;
  name: string;
  role: 'admin' | 'staff';
  salt: string;
  hash: string;
  createdAt: string;
}

function loadUsersFromKey(key: string): StoredUserRecord[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsersToKey(key: string, users: StoredUserRecord[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(byteLen = 16): string {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function cleanDisplayUsername(val: string): string {
  return val.trim().replace(/\s+/g, ' ').slice(0, 60);
}

async function cacheOfflineVerifier(user: AuthUser, password: string): Promise<void> {
  const salt = randomHex(16);
  const hash = await sha256Hex(`${salt}:${password}`);
  const existing = loadUsersFromKey(OFFLINE_VERIFIERS_KEY).filter(
    (u) => u.email !== user.email && u.username !== user.username
  );
  saveUsersToKey(OFFLINE_VERIFIERS_KEY, [
    ...existing,
    {
      email: user.email,
      username: user.username || user.name.toLowerCase(),
      name: user.name,
      role: user.role,
      salt,
      hash,
      createdAt: user.createdAt || new Date().toISOString()
    }
  ]);
}

function findLocalAccount(users: StoredUserRecord[], identifier: string): StoredUserRecord | undefined {
  const norm = identifier.trim().toLowerCase();
  return users.find((u) => u.email === norm || u.username === norm);
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const offlineUsers = loadUsersFromKey(OFFLINE_VERIFIERS_KEY);
  try {
    const res = await fetch('/api/auth?action=status');
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        configured?: boolean;
        needsSetup?: boolean;
        staffCount?: number;
        maxStaffUsers?: number;
        emailConfigured?: boolean;
        fallback?: boolean;
        error?: string;
      };
      if (res.ok && data.configured) {
        return {
          mode: 'server',
          needsSetup: Boolean(data.needsSetup),
          staffCount: data.staffCount ?? 0,
          maxStaffUsers: data.maxStaffUsers ?? MAX_STAFF_USERS,
          emailConfigured: Boolean(data.emailConfigured),
          offlineCached: offlineUsers.length > 0
        };
      }
      // Only fall back silently to local mode when MONGODB_URI is intentionally absent (503 fallback)
      if (!res.ok && !(res.status === 503 && data.fallback)) {
        return {
          mode: 'server',
          needsSetup: false,
          staffCount: 0,
          maxStaffUsers: MAX_STAFF_USERS,
          emailConfigured: false,
          offlineCached: offlineUsers.length > 0,
          serverError:
            data.error ||
            `Database/Server error (HTTP ${res.status}). Check MONGODB_URI and MongoDB Atlas user permissions.`
        };
      }
    }
  } catch {
    // Offline or API unreachable
  }

  const localUsers = loadUsersFromKey(LOCAL_USERS_KEY);
  const effectiveUsers = offlineUsers.length > 0 && localUsers.length === 0 ? offlineUsers : localUsers;
  const adminCount = effectiveUsers.filter((u) => u.role === 'admin').length;
  const staffCount = effectiveUsers.filter((u) => u.role === 'staff').length;

  return {
    mode: 'local',
    needsSetup: adminCount === 0,
    staffCount,
    maxStaffUsers: MAX_STAFF_USERS,
    emailConfigured: false,
    offlineCached: offlineUsers.length > 0
  };
}

export async function setupAdminAccount(
  mode: 'server' | 'local',
  username: string,
  email: string,
  password: string
): Promise<AuthSession> {
  const displayUsername = cleanDisplayUsername(username);
  const normUsername = displayUsername.toLowerCase();
  const cleanEmail = email.trim().toLowerCase();

  if (normUsername.length < 2) {
    throw new Error('Please enter an Admin Username (min 2 characters).');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid Admin Email address.');
  }
  if (password.length < 6) {
    throw new Error('Admin password must be at least 6 characters.');
  }

  if (mode === 'server') {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'setup',
        username: displayUsername,
        email: cleanEmail,
        password
      })
    });
    const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || 'Failed to create Admin account.');
    }
    await cacheOfflineVerifier(data.user, password);
    return { mode: 'server', token: data.token, user: data.user };
  }

  const existing = loadUsersFromKey(LOCAL_USERS_KEY);
  if (existing.some((u) => u.role === 'admin')) {
    throw new Error('Admin account already exists. Please sign in.');
  }

  const salt = randomHex(16);
  const hash = await sha256Hex(`${salt}:${password}`);
  const adminRec: StoredUserRecord = {
    email: cleanEmail,
    username: normUsername,
    name: displayUsername,
    role: 'admin',
    salt,
    hash,
    createdAt: new Date().toISOString()
  };
  saveUsersToKey(LOCAL_USERS_KEY, [...existing, adminRec]);

  const user: AuthUser = {
    email: adminRec.email,
    username: adminRec.username,
    name: adminRec.name,
    role: adminRec.role,
    createdAt: adminRec.createdAt
  };
  await cacheOfflineVerifier(user, password);

  return {
    mode: 'local',
    token: `local-${randomHex(16)}`,
    user
  };
}

export async function loginWithCredentials(
  mode: 'server' | 'local',
  identifier: string,
  password: string,
  expectedRole?: 'admin' | 'staff'
): Promise<AuthSession> {
  const cleanId = identifier.trim().toLowerCase();
  if (!cleanId || !password) {
    throw new Error('Username/Email and password are required.');
  }

  if (mode === 'server') {
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          identifier: cleanId,
          password,
          expectedRole
        })
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Invalid username/email or password.');
      }
      await cacheOfflineVerifier(data.user, password);
      return { mode: 'server', token: data.token, user: data.user };
    } catch (err) {
      // If user already logged in once before and is now offline, allow cached offline login
      if (!navigator.onLine) {
        return loginFromLocalPool(OFFLINE_VERIFIERS_KEY, cleanId, password, expectedRole, true);
      }
      throw err;
    }
  }

  const localUsers = loadUsersFromKey(LOCAL_USERS_KEY);
  const poolKey = localUsers.length > 0 ? LOCAL_USERS_KEY : OFFLINE_VERIFIERS_KEY;
  return loginFromLocalPool(poolKey, cleanId, password, expectedRole, poolKey === OFFLINE_VERIFIERS_KEY);
}

async function loginFromLocalPool(
  storageKey: string,
  identifier: string,
  password: string,
  expectedRole?: 'admin' | 'staff',
  isOfflineSession = false
): Promise<AuthSession> {
  const users = loadUsersFromKey(storageKey);
  const found = findLocalAccount(users, identifier);
  if (!found) {
    throw new Error('Invalid username/email or password.');
  }
  const candidateHash = await sha256Hex(`${found.salt}:${password}`);
  if (candidateHash !== found.hash) {
    throw new Error('Invalid username/email or password.');
  }
  if (expectedRole && found.role !== expectedRole) {
    throw new Error(
      found.role === 'admin'
        ? "This is an Admin account. Please select 'Admin Login'."
        : "This is a Staff User account. Please select 'User (Staff)'."
    );
  }
  return {
    mode: 'local',
    token: `local-${randomHex(16)}`,
    offline: isOfflineSession,
    user: {
      email: found.email,
      username: found.username,
      name: found.name,
      role: found.role,
      createdAt: found.createdAt
    }
  };
}

export async function sendAdminResetCode(
  mode: 'server' | 'local'
): Promise<{ maskedEmail: string }> {
  if (mode !== 'server') {
    throw new Error(
      '2-Step Email Verification requires MongoDB + Vercel Email (RESEND_API_KEY or Gmail SMTP_USER/SMTP_PASS) while online. Codes are never displayed on screen for security.'
    );
  }

  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'send_reset_code' })
  });
  const data = (await res.json()) as { maskedEmail?: string; error?: string };
  if (!res.ok || !data.maskedEmail) {
    throw new Error(data.error || 'Could not send verification email.');
  }
  return { maskedEmail: data.maskedEmail };
}

export async function verifyAdminResetCode(
  mode: 'server' | 'local',
  code: string,
  newPassword: string
): Promise<AuthSession> {
  const cleanCode = code.trim();

  if (!cleanCode) {
    throw new Error('6-digit verification code is required.');
  }
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  if (mode !== 'server') {
    throw new Error(
      'Password reset is disabled offline for security. Reconnect to your live Vercel server to verify your email code.'
    );
  }

  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'verify_reset_code',
      code: cleanCode,
      newPassword
    })
  });
  const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Verification failed.');
  }
  await cacheOfflineVerifier(data.user, newPassword);
  return { mode: 'server', token: data.token, user: data.user };
}

export async function createStaffUserWithAdminCredentials(
  mode: 'server' | 'local',
  adminIdentifier: string,
  adminPassword: string,
  username: string,
  email: string,
  password: string
): Promise<AuthSession> {
  const cleanAdminId = adminIdentifier.trim().toLowerCase();
  const displayUsername = cleanDisplayUsername(username);
  const normUsername = displayUsername.toLowerCase();
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanAdminId || !adminPassword) {
    throw new Error('Enter Admin Username/Email & Password to authorize creating a User.');
  }
  if (normUsername.length < 2) {
    throw new Error('Please enter a Username for the new User (min 2 characters).');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address for the new User.');
  }
  if (password.length < 6) {
    throw new Error('User password must be at least 6 characters.');
  }

  if (mode === 'server') {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_user',
        adminIdentifier: cleanAdminId,
        adminPassword,
        username: displayUsername,
        email: cleanEmail,
        password
      })
    });
    const data = (await res.json()) as { user?: AuthUser; error?: string };
    if (!res.ok || !data.user) {
      throw new Error(data.error || 'Failed to create staff user.');
    }
    return loginWithCredentials('server', cleanEmail, password, 'staff');
  }

  const users = loadUsersFromKey(LOCAL_USERS_KEY);
  const adminUser = users.find(
    (u) => u.role === 'admin' && (u.email === cleanAdminId || u.username === cleanAdminId)
  );
  if (!adminUser) {
    throw new Error('Admin account not found. Create the Admin account first.');
  }
  const adminHash = await sha256Hex(`${adminUser.salt}:${adminPassword}`);
  if (adminHash !== adminUser.hash) {
    throw new Error('Invalid Admin password.');
  }
  const staffCount = users.filter((u) => u.role === 'staff').length;
  if (staffCount >= MAX_STAFF_USERS) {
    throw new Error(
      `Maximum of ${MAX_STAFF_USERS} separate users under Admin reached. Sign in as Admin to manage users.`
    );
  }
  if (users.some((u) => u.email === cleanEmail || u.username === normUsername)) {
    throw new Error('A user with this Username or Email already exists.');
  }

  const salt = randomHex(16);
  const hash = await sha256Hex(`${salt}:${password}`);
  const created: StoredUserRecord = {
    email: cleanEmail,
    username: normUsername,
    name: displayUsername,
    role: 'staff',
    salt,
    hash,
    createdAt: new Date().toISOString()
  };
  saveUsersToKey(LOCAL_USERS_KEY, [...users, created]);

  const user: AuthUser = {
    email: created.email,
    username: created.username,
    name: created.name,
    role: created.role,
    createdAt: created.createdAt
  };
  await cacheOfflineVerifier(user, password);

  return {
    mode: 'local',
    token: `local-${randomHex(16)}`,
    user
  };
}

export async function listAuthorizedUsers(session: AuthSession): Promise<AuthUser[]> {
  if (session.mode === 'server') {
    const res = await fetch('/api/auth?action=users', {
      headers: { Authorization: `Bearer ${session.token}` }
    });
    const data = (await res.json()) as { users?: AuthUser[]; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load users.');
    }
    return data.users ?? [];
  }

  const users = loadUsersFromKey(LOCAL_USERS_KEY);
  if (users.length === 0) {
    return [session.user];
  }
  return users.map((u) => ({
    email: u.email,
    username: u.username,
    name: u.name,
    role: u.role,
    createdAt: u.createdAt
  }));
}

export async function createStaffUserAsAdmin(
  session: AuthSession,
  username: string,
  email: string,
  password: string
): Promise<AuthUser> {
  const displayUsername = cleanDisplayUsername(username);
  const normUsername = displayUsername.toLowerCase();
  const cleanEmail = email.trim().toLowerCase();

  if (normUsername.length < 2) {
    throw new Error('Please enter a Username (min 2 characters).');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  if (session.mode === 'server') {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`
      },
      body: JSON.stringify({
        action: 'create_user',
        username: displayUsername,
        email: cleanEmail,
        password
      })
    });
    const data = (await res.json()) as { user?: AuthUser; error?: string };
    if (!res.ok || !data.user) {
      throw new Error(data.error || 'Failed to add user.');
    }
    return data.user;
  }

  const users = loadUsersFromKey(LOCAL_USERS_KEY);
  const staffCount = users.filter((u) => u.role === 'staff').length;
  if (staffCount >= MAX_STAFF_USERS) {
    throw new Error(`Maximum of ${MAX_STAFF_USERS} users under Admin reached.`);
  }
  if (users.some((u) => u.email === cleanEmail || u.username === normUsername)) {
    throw new Error('A user with this Username or Email already exists.');
  }

  const salt = randomHex(16);
  const hash = await sha256Hex(`${salt}:${password}`);
  const created: StoredUserRecord = {
    email: cleanEmail,
    username: normUsername,
    name: displayUsername,
    role: 'staff',
    salt,
    hash,
    createdAt: new Date().toISOString()
  };
  saveUsersToKey(LOCAL_USERS_KEY, [...users, created]);
  return {
    email: created.email,
    username: created.username,
    name: created.name,
    role: created.role,
    createdAt: created.createdAt
  };
}

export async function removeAuthorizedUser(session: AuthSession, email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (session.mode === 'server') {
    const res = await fetch(`/api/auth?email=${encodeURIComponent(cleanEmail)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.token}` }
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to remove user.');
    }
    return;
  }

  if (cleanEmail === session.user.email) {
    throw new Error('You cannot remove your own active admin account.');
  }
  const users = loadUsersFromKey(LOCAL_USERS_KEY).filter((u) => u.email !== cleanEmail);
  saveUsersToKey(LOCAL_USERS_KEY, users);
}
