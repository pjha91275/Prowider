import { NextRequest, NextResponse } from 'next/server';
import { isTestAdminAuthorized } from '@/lib/auth';
import { retryFailedNotifications } from '@/lib/notifications';
import { ensureSeeded } from '@/lib/seed-data';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  let body: { notificationId?: string; simulateFailure?: boolean } = {};
  try {
    const text = await req.text();
    if (text.trim().length > 0) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ ok: false, message: 'Invalid JSON body.' }, { status: 400 });
  }

  try {
    await ensureSeeded();
    const summary = await retryFailedNotifications({
      notificationId: body.notificationId,
      simulateFailure: Boolean(body.simulateFailure),
    });

    return NextResponse.json({
      ok: true,
      message:
        summary.attempted === 0
          ? 'No failed or pending notifications to retry.'
          : `Retried ${summary.attempted} notification(s): ${summary.sent} sent, ${summary.failed} failed. No duplicate assignments were created.`,
      summary,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Retry failed.' },
      { status: 500 }
    );
  }
}
