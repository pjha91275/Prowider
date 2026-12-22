import { NextRequest, NextResponse } from 'next/server';
import { AllocationState, Lead, LeadAssignment, NotificationLog, Provider } from '@/models';
import { ensureSeeded } from '@/lib/seed-data';
import { getSystemVersion } from '@/lib/system-state';

export const dynamic = 'force-dynamic';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(req: NextRequest) {
  try {
    await ensureSeeded();
    const { searchParams } = new URL(req.url);
    const knownVersionParam = searchParams.get('version');
    const sysState = await getSystemVersion();

    // Fast-path version check for smart live polling
    if (knownVersionParam !== null) {
      const knownVersion = Number(knownVersionParam);
      if (Number.isFinite(knownVersion) && knownVersion === sysState.version) {
        return NextResponse.json({
          ok: true,
          unchanged: true,
          version: sysState.version,
          lastEventType: sysState.lastEventType,
          lastEventAt: sysState.lastEventAt,
        });
      }
    }

    const search = (searchParams.get('search') ?? '').trim();
    const serviceFilter = (searchParams.get('service') ?? '').trim().toLowerCase();
    const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(searchParams.get('pageSize') || 5) || 5));
    const providerCodeFilter = (searchParams.get('provider') ?? '').trim().toLowerCase();

    const baseLeadFilter: Record<string, unknown> = {};
    if (serviceFilter && ['service-1', 'service-2', 'service-3'].includes(serviceFilter)) {
      baseLeadFilter.serviceCode = serviceFilter;
    }
    if (search.length > 0) {
      const rx = new RegExp(escapeRegex(search), 'i');
      baseLeadFilter.$or = [
        { customerName: rx },
        { mobile: rx },
        { city: rx },
        { description: rx },
        { serviceName: rx },
      ];
    }

    const [providers, states, totalLeads, pendingLeads, failedNotifications] =
      await Promise.all([
        Provider.find().sort({ code: 1 }).lean(),
        AllocationState.find().sort({ serviceCode: 1 }).lean(),
        Lead.countDocuments(),
        Lead.countDocuments({ status: 'pending_allocation' }),
        NotificationLog.countDocuments({ status: 'failed' }),
      ]);

    const providerResults = await Promise.all(
      providers.map(async (prov) => {
        const match: Record<string, unknown> = {
          ...baseLeadFilter,
          providerCode: prov.code,
        };

        const shouldPaginateThisProvider =
          !providerCodeFilter || providerCodeFilter === prov.code;
        const effectivePage = shouldPaginateThisProvider ? page : 1;

        const [totalReceivedAll, matchingCount, assignments] = await Promise.all([
          LeadAssignment.countDocuments({ providerCode: prov.code }),
          LeadAssignment.countDocuments(match),
          LeadAssignment.find(match)
            .sort({ assignedAt: -1 })
            .skip((effectivePage - 1) * pageSize)
            .limit(pageSize)
            .lean(),
        ]);

        const totalPages = Math.max(1, Math.ceil(matchingCount / pageSize));

        return {
          code: prov.code,
          name: prov.name,
          email: prov.email,
          servicesOffered: prov.servicesOffered,
          monthlyQuota: prov.monthlyQuota,
          usedQuota: prov.usedQuota,
          remainingQuota: Math.max(0, prov.monthlyQuota - prov.usedQuota),
          totalLeadsReceived: totalReceivedAll,
          matchingLeadsCount: matchingCount,
          isActive: prov.isActive,
          subscriptionStatus: prov.subscriptionStatus,
          quotaResetAt: prov.quotaResetAt,
          lastLeadAssignedAt: prov.lastLeadAssignedAt,
          pagination: {
            page: Math.min(effectivePage, totalPages),
            pageSize,
            totalItems: matchingCount,
            totalPages,
          },
          leads: assignments.map((a) => ({
            assignmentId: String(a._id),
            leadId: String(a.leadId),
            customerName: a.customerName,
            mobile: a.mobile,
            city: a.city,
            serviceCode: a.serviceCode,
            serviceName: a.serviceName,
            description: a.description,
            assignmentType: a.assignmentType,
            notificationStatus: a.notificationStatus,
            assignedAt: a.assignedAt,
          })),
        };
      })
    );

    return NextResponse.json({
      ok: true,
      unchanged: false,
      version: sysState.version,
      lastEventType: sysState.lastEventType,
      lastEventAt: sysState.lastEventAt,
      summary: {
        totalLeads,
        pendingLeads,
        failedNotifications,
        totalProviders: providers.length,
        activeProviders: providers.filter((p) => p.isActive).length,
      },
      allocationStates: states.map((s) => ({
        serviceCode: s.serviceCode,
        cursor: s.cursor,
        totalAllocations: s.totalAllocations,
        lastAssignedPoolCodes: s.lastAssignedPoolCodes,
        poolProviderCodes: s.poolProviderCodes,
      })),
      providers: providerResults,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to load dashboard' },
      { status: 500 }
    );
  }
}
