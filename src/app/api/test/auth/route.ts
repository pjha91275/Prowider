import { NextRequest, NextResponse } from 'next/server';
import {
  TEST_AUTH_COOKIE,
  createSessionToken,
  getSessionCookieOptions,
  isSecureRequest,
  isTestAdminAuthorized,
  verifyTestPassphrase,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const configured = Boolean(
    process.env.TEST_TOOLS_SECRET && process.env.TEST_TOOLS_SECRET.trim().length > 0
  );
  return NextResponse.json({
    ok: true,
    configured,
    authorized: isTestAdminAuthorized(req),
  });
}

export async function POST(req: NextRequest) {
  if (!process.env.TEST_TOOLS_SECRET || process.env.TEST_TOOLS_SECRET.trim().length === 0) {
    return NextResponse.json(
      {
        ok: false,
        message: 'TEST_TOOLS_SECRET environment variable is not configured on the server.',
      },
      { status: 500 }
    );
  }

  let body: { secret?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: 'Invalid JSON body.' }, { status: 400 });
  }

  if (!body.secret || typeof body.secret !== 'string' || !verifyTestPassphrase(body.secret)) {
    return NextResponse.json(
      { ok: false, message: 'Invalid testing passphrase.' },
      { status: 401 }
    );
  }

  const token = createSessionToken();
  const res = NextResponse.json({
    ok: true,
    authorized: true,
    message: 'Testing panel unlocked.',
  });
  res.cookies.set(TEST_AUTH_COOKIE, token, getSessionCookieOptions(req));
  return res;
}

export async function DELETE(req: NextRequest) {
  const res = NextResponse.json({ ok: true, authorized: false, message: 'Locked.' });
  res.cookies.set(TEST_AUTH_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: 0,
  });
  return res;
}
