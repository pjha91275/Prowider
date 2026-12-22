import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { getSessionSecret, getTestToolsSecret } from './config';

export const TEST_AUTH_COOKIE = 'prowider_test_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyTestPassphrase(candidate: string): boolean {
  const expected = getTestToolsSecret();
  return safeEqual(candidate.trim(), expected);
}

export function createSessionToken(now = Date.now()): string {
  const secret = getSessionSecret();
  const expiresAt = now + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `${expiresAt}.${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expiresStr, nonce, sig] = parts;
  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || expiresAt < now || !nonce || !sig) {
    return false;
  }
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    return false;
  }
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${expiresStr}.${nonce}`)
    .digest('hex');
  return safeEqual(sig, expectedSig);
}

/**
 * Checks whether the incoming request is authorized to access protected /api/test/*
 * endpoints or testing controls via either:
 *   1. Valid HMAC-signed HttpOnly session cookie (`prowider_test_session`), OR
 *   2. Valid `x-test-secret` header matching TEST_TOOLS_SECRET (for automated scripts/curl).
 */
export function isTestAdminAuthorized(req: NextRequest): boolean {
  try {
    const headerSecret = req.headers.get('x-test-secret');
    if (headerSecret && verifyTestPassphrase(headerSecret)) {
      return true;
    }
    const cookieVal = req.cookies.get(TEST_AUTH_COOKIE)?.value;
    return verifySessionToken(cookieVal);
  } catch {
    return false;
  }
}

export function isSecureRequest(req?: NextRequest): boolean {
  if (!req) {
    return process.env.NODE_ENV === 'production';
  }
  const forwardedProto = req.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return req.nextUrl.protocol === 'https:';
}

export function getSessionCookieOptions(req?: NextRequest) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecureRequest(req),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}
