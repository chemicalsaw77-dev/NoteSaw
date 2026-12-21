import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { randomToken, timingSafeEqual } from './crypto';
import type { AppEnv, SessionRow } from '../types';

const ANON_CSRF_COOKIE = 'notesaw_csrf';

export function isSecureRequest(c: Context<AppEnv>): boolean {
  const url = new URL(c.req.url);
  return url.protocol === 'https:' || c.req.header('X-Forwarded-Proto') === 'https';
}

export function getOrCreateAnonCsrfToken(c: Context<AppEnv>): string {
  const existing = getCookie(c, ANON_CSRF_COOKIE);
  if (existing && existing.length >= 32) {
    return existing;
  }
  const token = randomToken(24);
  setCookie(c, ANON_CSRF_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
    maxAge: 60 * 60 * 2,
  });
  return token;
}

export function verifyAnonCsrfToken(c: Context<AppEnv>, submittedToken: string | null | undefined): boolean {
  const cookieToken = getCookie(c, ANON_CSRF_COOKIE);
  if (!cookieToken || !submittedToken) {
    return false;
  }
  return timingSafeEqual(cookieToken, submittedToken);
}

export function verifySessionCsrfToken(
  session: SessionRow | null,
  submittedToken: string | null | undefined
): boolean {
  if (!session || !submittedToken) {
    return false;
  }
  return timingSafeEqual(session.csrf_token, submittedToken);
}
