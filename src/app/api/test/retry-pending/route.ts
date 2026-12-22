import { NextRequest, NextResponse } from 'next/server';
import { isTestAdminAuthorized } from '@/lib/auth';
import { retryAllPendingAllocations } from '@/lib/distribution';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  try {
    const summary = await retryAllPendingAllocations();
    return NextResponse.json({
      ok: true,
      message:
        summary.totalPending === 0
          ? 'No pending leads waiting for allocation.'
          : `Processed ${summary.totalPending} pending lead(s): ${summary.allocatedNow} allocated, ${summary.stillPending} still pending, ${summary.errors} error(s).`,
      summary,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to retry pending leads' },
      { status: 500 }
    );
  }
}
