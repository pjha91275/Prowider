import { NextResponse } from 'next/server';
import { AllocationState, Service } from '@/models';
import { ensureSeeded } from '@/lib/seed-data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureSeeded();
    const [services, states] = await Promise.all([
      Service.find({ isActive: true }).sort({ code: 1 }).lean(),
      AllocationState.find().lean(),
    ]);
    const stateMap = new Map(states.map((s) => [s.serviceCode, s]));

    return NextResponse.json({
      ok: true,
      services: services.map((s) => ({
        code: s.code,
        name: s.name,
        description: s.description,
        requiredProviders: s.requiredProviders,
        mandatoryProviderCodes: s.mandatoryProviderCodes,
        poolProviderCodes: s.poolProviderCodes,
        rotationCursor: stateMap.get(s.code)?.cursor ?? 0,
        totalAllocations: stateMap.get(s.code)?.totalAllocations ?? 0,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to load services' },
      { status: 500 }
    );
  }
}
