import { NextRequest, NextResponse } from 'next/server';
import { isTestAdminAuthorized } from '@/lib/auth';
import { resetTestDatabase } from '@/lib/seed-data';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  try {
    await resetTestDatabase();
    return NextResponse.json({
      ok: true,
      message:
        'Database reset complete. All 3 services, 8 active providers (quota 0/10), and round-robin cursors (0) have been restored.',
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to reset database' },
      { status: 500 }
    );
  }
}
