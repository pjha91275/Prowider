import { NextRequest, NextResponse } from 'next/server';
import {
  AllocationState,
  Lead,
  NotificationLog,
  Payment,
  Provider,
  WebhookAuditLog,
} from '@/models';
import { isTestAdminAuthorized } from '@/lib/auth';
import { ensureSeeded } from '@/lib/seed-data';
import { getSystemVersion } from '@/lib/system-state';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      { ok: false, message: 'Unauthorized. Unlock /test-tools first.' },
      { status: 401 }
    );
  }

  try {
    await ensureSeeded();

    const [
      sysState,
      providers,
      allocationStates,
      pendingLeads,
      failedNotifications,
      payments,
      webhookLogs,
      totalLeads,
      allocatedLeads,
      sentNotifications,
    ] = await Promise.all([
      getSystemVersion(),
      Provider.find().sort({ code: 1 }).lean(),
      AllocationState.find().sort({ serviceCode: 1 }).lean(),
      Lead.find({ status: 'pending_allocation' }).sort({ createdAt: -1 }).limit(100).lean(),
      NotificationLog.find({ status: { $in: ['failed', 'pending'] } })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
      Payment.find().sort({ createdAt: -1 }).limit(50).lean(),
      WebhookAuditLog.find().sort({ receivedAt: -1 }).limit(60).lean(),
      Lead.countDocuments(),
      Lead.countDocuments({ status: 'allocated' }),
      NotificationLog.countDocuments({ status: 'sent' }),
    ]);

    return NextResponse.json({
      ok: true,
      systemVersion: sysState.version,
      stats: {
        totalLeads,
        allocatedLeads,
        pendingLeadsCount: pendingLeads.length,
        failedNotificationsCount: failedNotifications.length,
        sentNotifications,
      },
      providers: providers.map((p) => ({
        code: p.code,
        name: p.name,
        email: p.email,
        servicesOffered: p.servicesOffered,
        monthlyQuota: p.monthlyQuota,
        usedQuota: p.usedQuota,
        remainingQuota: Math.max(0, p.monthlyQuota - p.usedQuota),
        isActive: p.isActive,
        subscriptionStatus: p.subscriptionStatus,
        quotaResetAt: p.quotaResetAt,
        lastLeadAssignedAt: p.lastLeadAssignedAt,
      })),
      allocationStates: allocationStates.map((s) => ({
        serviceCode: s.serviceCode,
        cursor: s.cursor,
        totalAllocations: s.totalAllocations,
        poolProviderCodes: s.poolProviderCodes,
        lastAssignedPoolCodes: s.lastAssignedPoolCodes,
      })),
      pendingLeads: pendingLeads.map((l) => ({
        id: String(l._id),
        customerName: l.customerName,
        mobile: l.mobile,
        city: l.city,
        serviceCode: l.serviceCode,
        serviceName: l.serviceName,
        description: l.description,
        pendingReason: l.pendingReason,
        allocationAttempts: l.allocationAttempts,
        createdAt: l.createdAt,
      })),
      failedNotifications: failedNotifications.map((n) => ({
        id: String(n._id),
        leadId: String(n.leadId),
        providerCode: n.providerCode,
        providerName: n.providerName,
        recipient: n.recipient,
        subject: n.subject,
        status: n.status,
        attempts: n.attempts,
        lastError: n.lastError,
        lastAttemptAt: n.lastAttemptAt,
      })),
      payments: payments.map((p) => ({
        paymentId: p.paymentId,
        orderId: p.orderId,
        providerCode: p.providerCode,
        providerName: p.providerName,
        planName: p.planName,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        webhookEventId: p.webhookEventId,
        failureReason: p.failureReason,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      })),
      webhookLogs: webhookLogs.map((w) => ({
        id: String(w._id),
        eventId: w.eventId,
        paymentId: w.paymentId,
        providerCode: w.providerCode,
        eventType: w.eventType,
        signatureValid: w.signatureValid,
        processingStatus: w.processingStatus,
        httpStatus: w.httpStatus,
        message: w.message,
        receivedAt: w.receivedAt,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to load test overview' },
      { status: 500 }
    );
  }
}
