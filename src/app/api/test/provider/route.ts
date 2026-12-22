import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Provider } from '@/models';
import { isTestAdminAuthorized } from '@/lib/auth';
import { ensureSeeded } from '@/lib/seed-data';
import { bumpSystemVersion } from '@/lib/system-state';

export const dynamic = 'force-dynamic';

const toggleProviderSchema = z.object({
  providerCode: z.string().trim().min(3),
  isActive: z.boolean(),
});

export async function PATCH(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = toggleProviderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: 'Invalid provider update payload.' }, { status: 400 });
  }

  try {
    await ensureSeeded();
    const updated = await Provider.findOneAndUpdate(
      { code: parsed.data.providerCode },
      { $set: { isActive: parsed.data.isActive } },
      { new: true }
    ).lean();

    if (!updated) {
      return NextResponse.json({ ok: false, message: 'Provider not found.' }, { status: 404 });
    }

    await bumpSystemVersion('provider_status_changed');

    return NextResponse.json({
      ok: true,
      message: `${updated.name} is now ${updated.isActive ? 'ACTIVE' : 'INACTIVE'}.`,
      provider: {
        code: updated.code,
        name: updated.name,
        isActive: updated.isActive,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to update provider' },
      { status: 500 }
    );
  }
}
