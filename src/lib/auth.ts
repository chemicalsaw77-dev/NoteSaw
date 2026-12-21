import type { Context, Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { hashPassword, randomToken, sha256Hex } from './crypto';
import { isSecureRequest } from './csrf';
import { nowIso } from './dates';
import type { AppEnv, Env, FlashMessage, MfaChallengeRow, SessionRow, UserRow } from '../types';

export const USER_SESSION_COOKIE = 'notesaw_session';
export const ADMIN_SESSION_COOKIE = 'notesaw_admin_session';
export const USER_MFA_COOKIE = 'notesaw_mfa';
export const ADMIN_MFA_COOKIE = 'notesaw_admin_mfa';
const FLASH_COOKIE = 'notesaw_flash';

const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7; // 7 days
const ADMIN_SESSION_DURATION_SECONDS = 60 * 60 * 12; // 12 hours
const MFA_CHALLENGE_DURATION_SECONDS = 60 * 5; // 5 minutes
export const MAX_MFA_ATTEMPTS = 5;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export function setFlash(c: Context<AppEnv>, type: FlashMessage['type'], message: string): void {
  const bytes = new TextEncoder().encode(JSON.stringify({ type, message }));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const payload = btoa(binary);
  setCookie(c, FLASH_COOKIE, payload, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
    maxAge: 60,
  });
}

export function consumeFlash(c: Context<AppEnv>): FlashMessage | null {
  const raw = getCookie(c, FLASH_COOKIE);
  if (!raw) return null;
  deleteCookie(c, FLASH_COOKIE, { path: '/' });
  try {
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as FlashMessage;
    if (parsed && parsed.message && parsed.type) {
      return parsed;
    }
  } catch {
    // ignore malformed cookie
  }
  return null;
}

export async function ensureInitialAdmin(env: Env): Promise<void> {
  const existing = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users WHERE is_admin = 1').first<{ cnt: number }>();
  if ((existing?.cnt ?? 0) > 0) {
    return;
  }

  const appUrl = (env.APP_URL || '').trim().toLowerCase();
  const isLocalDev =
    !appUrl || appUrl.startsWith('http://localhost') || appUrl.startsWith('http://127.0.0.1');

  if (!env.ADMIN_INIT_PASSWORD && !isLocalDev) {
    console.error(
      '[NoteSaw Security] Refusing to seed default Admin password in production. Please run: npx wrangler secret put ADMIN_INIT_PASSWORD'
    );
    return;
  }

  const accountId = (env.ADMIN_INIT_ACCOUNT_ID || 'admin').trim();
  const password = env.ADMIN_INIT_PASSWORD || 'Admin@ChangeMe123';
  const fullName = (env.ADMIN_INIT_NAME || 'ผู้ดูแลระบบ').trim();
  const email = (env.ADMIN_INIT_EMAIL || '').trim();
  const now = nowIso();
  const passwordHash = await hashPassword(password);

  await env.DB.prepare(
    `INSERT OR IGNORE INTO users
      (id, account_id, account_id_lower, full_name, email, password_hash, is_admin, is_active, must_change_password, timezone, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      accountId,
      accountId.toLowerCase(),
      fullName,
      email,
      passwordHash,
      env.APP_TIMEZONE || 'Asia/Bangkok',
      now,
      now
    )
    .run();
}

export function getClientIp(c: Context<AppEnv>): string {
  return (
    c.req.header('CF-Connecting-IP') ||
    c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local'
  );
}

export async function checkLoginRateLimit(
  env: Env,
  ip: string,
  accountIdLower: string
): Promise<{ allowed: boolean; retryAfterMinutes?: number }> {
  const now = new Date();
  const keys = [`ip:${ip}`, `acct:${accountIdLower}`];

  for (const key of keys) {
    const row = await env.DB.prepare(
      'SELECT attempts, locked_until FROM login_attempts WHERE key = ?'
    )
      .bind(key)
      .first<{ attempts: number; locked_until: string | null }>();

    if (row?.locked_until) {
      const lockedUntil = new Date(row.locked_until);
      if (lockedUntil.getTime() > now.getTime()) {
        const mins = Math.ceil((lockedUntil.getTime() - now.getTime()) / 60000);
        return { allowed: false, retryAfterMinutes: mins };
      }
    }
  }
  return { allowed: true };
}

export async function recordFailedLogin(env: Env, ip: string, accountIdLower: string): Promise<void> {
  const now = new Date();
  const nowStr = now.toISOString();
  const keys = [`ip:${ip}`, `acct:${accountIdLower}`];

  for (const key of keys) {
    const row = await env.DB.prepare(
      'SELECT attempts, locked_until FROM login_attempts WHERE key = ?'
    )
      .bind(key)
      .first<{ attempts: number; locked_until: string | null }>();

    const isExpiredLock = row?.locked_until && new Date(row.locked_until).getTime() <= now.getTime();
    const nextAttempts = isExpiredLock ? 1 : (row?.attempts ?? 0) + 1;
    const lockedUntil =
      nextAttempts >= MAX_LOGIN_ATTEMPTS
        ? new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString()
        : null;

    await env.DB.prepare(
      `INSERT INTO login_attempts (key, attempts, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         attempts = excluded.attempts,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`
    )
      .bind(key, nextAttempts, lockedUntil, nowStr)
      .run();
  }
}

export async function clearFailedLogin(env: Env, ip: string, accountIdLower: string): Promise<void> {
  await env.DB.prepare('DELETE FROM login_attempts WHERE key IN (?, ?)')
    .bind(`ip:${ip}`, `acct:${accountIdLower}`)
    .run();
}

export async function createSession(
  c: Context<AppEnv>,
  userId: string,
  scope: 'user' | 'admin'
): Promise<SessionRow> {
  const rawToken = randomToken(32);
  const hashedId = await sha256Hex(rawToken);
  const csrfToken = randomToken(24);
  const now = new Date();
  const durationSec = scope === 'admin' ? ADMIN_SESSION_DURATION_SECONDS : SESSION_DURATION_SECONDS;
  const expiresAt = new Date(now.getTime() + durationSec * 1000).toISOString();
  const userAgent = (c.req.header('User-Agent') || '').slice(0, 250);
  const ip = getClientIp(c);

  await c.env.DB.prepare(
    `INSERT INTO sessions (id, user_id, csrf_token, scope, expires_at, created_at, user_agent, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(hashedId, userId, csrfToken, scope, expiresAt, now.toISOString(), userAgent, ip)
    .run();

  await c.env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
    .bind(now.toISOString(), now.toISOString(), userId)
    .run();

  const cookieName = scope === 'admin' ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const cookiePath = scope === 'admin' ? '/manage-admin' : '/';

  setCookie(c, cookieName, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: cookiePath,
    maxAge: durationSec,
  });

  return {
    id: hashedId,
    user_id: userId,
    csrf_token: csrfToken,
    scope,
    expires_at: expiresAt,
    created_at: now.toISOString(),
    user_agent: userAgent,
    ip_address: ip,
  };
}

export async function destroySession(c: Context<AppEnv>, scope: 'user' | 'admin'): Promise<void> {
  const cookieName = scope === 'admin' ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const cookiePath = scope === 'admin' ? '/manage-admin' : '/';
  const rawToken = getCookie(c, cookieName);

  if (rawToken) {
    const hashedId = await sha256Hex(rawToken);
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(hashedId).run();
  }
  deleteCookie(c, cookieName, { path: cookiePath });
}

export async function destroyAllUserSessions(env: Env, userId: string): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
}

export async function destroyOtherUserSessions(
  env: Env,
  userId: string,
  keepSessionId: string
): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
    .bind(userId, keepSessionId)
    .run();
}

export async function createMfaChallenge(
  c: Context<AppEnv>,
  userId: string,
  scope: 'user' | 'admin'
): Promise<MfaChallengeRow> {
  const rawToken = randomToken(32);
  const hashedId = await sha256Hex(rawToken);
  const csrfToken = randomToken(24);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + MFA_CHALLENGE_DURATION_SECONDS * 1000).toISOString();

  await c.env.DB.prepare('DELETE FROM mfa_challenges WHERE user_id = ? AND scope = ?')
    .bind(userId, scope)
    .run();

  await c.env.DB.prepare(
    `INSERT INTO mfa_challenges (id, user_id, scope, csrf_token, attempts, expires_at, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`
  )
    .bind(hashedId, userId, scope, csrfToken, expiresAt, now.toISOString())
    .run();

  const cookieName = scope === 'admin' ? ADMIN_MFA_COOKIE : USER_MFA_COOKIE;
  const cookiePath = scope === 'admin' ? '/manage-admin' : '/';

  setCookie(c, cookieName, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: cookiePath,
    maxAge: MFA_CHALLENGE_DURATION_SECONDS,
  });

  return {
    id: hashedId,
    user_id: userId,
    scope,
    csrf_token: csrfToken,
    attempts: 0,
    expires_at: expiresAt,
    created_at: now.toISOString(),
  };
}

export async function loadMfaChallenge(
  c: Context<AppEnv>,
  scope: 'user' | 'admin'
): Promise<{ challenge: MfaChallengeRow; user: UserRow } | null> {
  const cookieName = scope === 'admin' ? ADMIN_MFA_COOKIE : USER_MFA_COOKIE;
  const cookiePath = scope === 'admin' ? '/manage-admin' : '/';
  const rawToken = getCookie(c, cookieName);
  if (!rawToken) return null;

  const hashedId = await sha256Hex(rawToken);
  const now = nowIso();

  const challenge = await c.env.DB.prepare(
    'SELECT * FROM mfa_challenges WHERE id = ? AND scope = ? AND expires_at > ?'
  )
    .bind(hashedId, scope, now)
    .first<MfaChallengeRow>();

  if (!challenge) {
    deleteCookie(c, cookieName, { path: cookiePath });
    return null;
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
    .bind(challenge.user_id)
    .first<UserRow>();

  if (!user || (scope === 'admin' && user.is_admin !== 1)) {
    await c.env.DB.prepare('DELETE FROM mfa_challenges WHERE id = ?').bind(hashedId).run();
    deleteCookie(c, cookieName, { path: cookiePath });
    return null;
  }

  return { challenge, user };
}

export async function clearMfaChallenge(c: Context<AppEnv>, scope: 'user' | 'admin'): Promise<void> {
  const cookieName = scope === 'admin' ? ADMIN_MFA_COOKIE : USER_MFA_COOKIE;
  const cookiePath = scope === 'admin' ? '/manage-admin' : '/';
  const rawToken = getCookie(c, cookieName);
  if (rawToken) {
    const hashedId = await sha256Hex(rawToken);
    await c.env.DB.prepare('DELETE FROM mfa_challenges WHERE id = ?').bind(hashedId).run();
  }
  deleteCookie(c, cookieName, { path: cookiePath });
}

async function loadSession(
  c: Context<AppEnv>,
  scope: 'user' | 'admin'
): Promise<{ user: UserRow; session: SessionRow } | null> {
  const cookieName = scope === 'admin' ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const rawToken = getCookie(c, cookieName);
  if (!rawToken) return null;

  const hashedId = await sha256Hex(rawToken);
  const now = nowIso();

  const session = await c.env.DB.prepare(
    'SELECT * FROM sessions WHERE id = ? AND scope = ? AND expires_at > ?'
  )
    .bind(hashedId, scope, now)
    .first<SessionRow>();

  if (!session) {
    deleteCookie(c, cookieName, { path: scope === 'admin' ? '/manage-admin' : '/' });
    return null;
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
    .bind(session.user_id)
    .first<UserRow>();

  if (!user) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(hashedId).run();
    deleteCookie(c, cookieName, { path: scope === 'admin' ? '/manage-admin' : '/' });
    return null;
  }

  if (scope === 'admin' && user.is_admin !== 1) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(hashedId).run();
    deleteCookie(c, cookieName, { path: '/manage-admin' });
    return null;
  }

  return { user, session };
}

export async function attachContextMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  c.set('user', null);
  c.set('session', null);
  c.set('adminUser', null);
  c.set('adminSession', null);
  c.set('flash', consumeFlash(c));

  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/manage-admin')) {
    const loaded = await loadSession(c, 'admin');
    if (loaded) {
      c.set('adminUser', loaded.user);
      c.set('adminSession', loaded.session);
    }
  } else {
    const loaded = await loadSession(c, 'user');
    if (loaded) {
      c.set('user', loaded.user);
      c.set('session', loaded.session);
    }
  }

  await next();
}

export async function requireUserMiddleware(c: Context<AppEnv>, next: Next): Promise<Response | void> {
  const user = c.get('user');
  if (!user) {
    return c.redirect('/login');
  }

  const path = new URL(c.req.url).pathname;
  if (user.must_change_password === 1 && path !== '/force-change-password' && path !== '/logout') {
    return c.redirect('/force-change-password');
  }

  await next();
}

export async function requireAdminMiddleware(c: Context<AppEnv>, next: Next): Promise<Response | void> {
  const adminUser = c.get('adminUser');
  if (!adminUser || adminUser.is_admin !== 1) {
    return c.redirect('/manage-admin/login');
  }
  await next();
}
