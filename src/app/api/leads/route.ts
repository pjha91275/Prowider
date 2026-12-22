import { NextRequest, NextResponse } from 'next/server';
import { Lead } from '@/models';
import { submitAndDistributeLead } from '@/lib/distribution';
import { ensureSeeded } from '@/lib/seed-data';
import { createLeadSchema } from '@/lib/validation';
import { isTestAdminAuthorized } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await ensureSeeded();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const serviceCode = searchParams.get('service');
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 50)));

    const filter: Record<string, unknown> = {};
    if (status === 'allocated' || status === 'pending_allocation') {
      filter.status = status;
    }
    if (serviceCode && ['service-1', 'service-2', 'service-3'].includes(serviceCode)) {
      filter.serviceCode = serviceCode;
    }

    const leads = await Lead.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    return NextResponse.json({
      ok: true,
      count: leads.length,
      leads: leads.map((l) => ({
        id: String(l._id),
        customerName: l.customerName,
        mobile: l.mobile,
        city: l.city,
        serviceCode: l.serviceCode,
        serviceName: l.serviceName,
        description: l.description,
        status: l.status,
        pendingReason: l.pendingReason,
        assignedProviderCodes: l.assignedProviderCodes,
        allocationAttempts: l.allocationAttempts,
        createdAt: l.createdAt,
        allocatedAt: l.allocatedAt,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to fetch leads' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
      { status: 400 }
    );
  }

  const parsed = createLeadSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return NextResponse.json(
      {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Please check the form fields.',
        errors: fieldErrors,
      },
      { status: 400 }
    );
  }

  // Only allow simulateNotificationFailure flag from authenticated test admins
  const simulateFailure =
    parsed.data.simulateNotificationFailure && isTestAdminAuthorized(req);

  const result = await submitAndDistributeLead({
    ...parsed.data,
    simulateNotificationFailure: simulateFailure,
  });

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
