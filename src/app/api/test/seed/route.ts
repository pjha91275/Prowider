import { NextRequest, NextResponse } from 'next/server';
import { isTestAdminAuthorized } from '@/lib/auth';
import { seedDatabaseIdempotent } from '@/lib/seed-data';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  try {
    const stats = await seedDatabaseIdempotent();
    return NextResponse.json({
      ok: true,
      message: 'Idempotent seed completed successfully.',
      stats,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Seed failed' },
      { status: 500 }
    );
  }
}
