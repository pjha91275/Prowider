import { NextRequest, NextResponse } from 'next/server';
import { isTestAdminAuthorized } from '@/lib/auth';
import { retryPendingLeadAllocation } from '@/lib/distribution';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const result = await retryPendingLeadAllocation(id);
  return NextResponse.json(
    {
      ok: result.ok,
      code: result.code,
      message: result.message,
      data: result.data,
    },
    { status: result.httpStatus }
  );
}
