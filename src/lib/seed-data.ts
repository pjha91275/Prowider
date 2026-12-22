import {
  AllocationState,
  Lead,
  LeadAssignment,
  NotificationLog,
  Payment,
  Provider,
  Service,
  SystemState,
  WebhookAuditLog,
  WebhookEvent,
} from '@/models';
import {
  PROVIDER_SEED_DATA,
  SERVICE_SEED_DATA,
  getCurrentPeriod,
} from './config';
import { connectDB } from './db';
import { bumpSystemVersion } from './system-state';

let ensureSeededPromise: Promise<void> | null = null;

/**
 * Ensures all critical MongoDB indexes exist (unique mobile+service,
 * unique lead+provider, unique webhook eventId, unique notification log).
 */
export async function ensureAllIndexes(): Promise<void> {
  await Promise.all([
    Service.syncIndexes(),
    Provider.syncIndexes(),
    Lead.syncIndexes(),
    LeadAssignment.syncIndexes(),
    AllocationState.syncIndexes(),
    NotificationLog.syncIndexes(),
    Payment.syncIndexes(),
    WebhookEvent.syncIndexes(),
    WebhookAuditLog.syncIndexes(),
    SystemState.syncIndexes(),
  ]);
}

/**
 * Idempotently seeds the 3 services, 8 providers, 3 persistent AllocationState
 * cursors, and SystemState counter. Never overwrites existing quotas/cursors.
 */
export async function seedDatabaseIdempotent(): Promise<{
  servicesSeeded: number;
  providersSeeded: number;
  allocationStatesSeeded: number;
}> {
  await connectDB();
  const currentPeriod = getCurrentPeriod();
  let servicesSeeded = 0;
  let providersSeeded = 0;
  let allocationStatesSeeded = 0;

  for (const svc of SERVICE_SEED_DATA) {
    const res = await Service.updateOne(
      { code: svc.code },
      {
        $setOnInsert: {
          code: svc.code,
          name: svc.name,
          description: svc.description,
          requiredProviders: svc.requiredProviders,
          mandatoryProviderCodes: svc.mandatoryProviderCodes,
          poolProviderCodes: svc.poolProviderCodes,
          isActive: true,
        },
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0) servicesSeeded += 1;

    const allocRes = await AllocationState.updateOne(
      { serviceCode: svc.code },
      {
        $setOnInsert: {
          serviceCode: svc.code,
          poolProviderCodes: svc.poolProviderCodes,
          cursor: 0,
          totalAllocations: 0,
          lastAssignedPoolCodes: [],
        },
      },
      { upsert: true }
    );
    if (allocRes.upsertedCount > 0) allocationStatesSeeded += 1;
  }

  for (const prov of PROVIDER_SEED_DATA) {
    const res = await Provider.updateOne(
      { code: prov.code },
      {
        $setOnInsert: {
          code: prov.code,
          name: prov.name,
          email: prov.email,
          servicesOffered: prov.servicesOffered,
          monthlyQuota: prov.monthlyQuota,
          usedQuota: 0,
          currentPeriod,
          isActive: true,
          subscriptionStatus: 'active',
          quotaResetAt: new Date(),
          lastLeadAssignedAt: null,
        },
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0) providersSeeded += 1;
  }

  await SystemState.updateOne(
    { key: 'global' },
    {
      $setOnInsert: {
        key: 'global',
        version: 1,
        lastEventType: 'init',
        lastEventAt: new Date(),
      },
    },
    { upsert: true }
  );

  await ensureAllIndexes();

  return { servicesSeeded, providersSeeded, allocationStatesSeeded };
}

/**
 * Lightweight startup guard called by API routes so even on a brand-new empty
 * MongoDB deployment the 3 services and 8 providers are initialized once.
 */
export async function ensureSeeded(): Promise<void> {
  await connectDB();
  if (!ensureSeededPromise) {
    ensureSeededPromise = (async () => {
      const [serviceCount, providerCount] = await Promise.all([
        Service.countDocuments(),
        Provider.countDocuments(),
      ]);
      if (serviceCount < SERVICE_SEED_DATA.length || providerCount < PROVIDER_SEED_DATA.length) {
        await seedDatabaseIdempotent();
      }
    })().catch((err) => {
      ensureSeededPromise = null;
      throw err;
    });
  }
  await ensureSeededPromise;
}

/**
 * Protected reset utility for /test-tools: clears leads, assignments,
 * notifications, payments, and webhook logs, resets provider quotas to 0/10,
 * sets all providers active, and resets round-robin cursors to 0.
 */
export async function resetTestDatabase(): Promise<void> {
  await connectDB();
  await Promise.all([
    Lead.deleteMany({}),
    LeadAssignment.deleteMany({}),
    NotificationLog.deleteMany({}),
    Payment.deleteMany({}),
    WebhookEvent.deleteMany({}),
    WebhookAuditLog.deleteMany({}),
  ]);

  const currentPeriod = getCurrentPeriod();
  for (const svc of SERVICE_SEED_DATA) {
    await Service.updateOne(
      { code: svc.code },
      {
        $set: {
          name: svc.name,
          description: svc.description,
          requiredProviders: svc.requiredProviders,
          mandatoryProviderCodes: svc.mandatoryProviderCodes,
          poolProviderCodes: svc.poolProviderCodes,
          isActive: true,
        },
      },
      { upsert: true }
    );
    await AllocationState.updateOne(
      { serviceCode: svc.code },
      {
        $set: {
          poolProviderCodes: svc.poolProviderCodes,
          cursor: 0,
          totalAllocations: 0,
          lastAssignedPoolCodes: [],
        },
      },
      { upsert: true }
    );
  }

  for (const prov of PROVIDER_SEED_DATA) {
    await Provider.updateOne(
      { code: prov.code },
      {
        $set: {
          name: prov.name,
          email: prov.email,
          servicesOffered: prov.servicesOffered,
          monthlyQuota: prov.monthlyQuota,
          usedQuota: 0,
          currentPeriod,
          isActive: true,
          subscriptionStatus: 'active',
          quotaResetAt: new Date(),
          lastLeadAssignedAt: null,
        },
      },
      { upsert: true }
    );
  }

  await ensureAllIndexes();
  await bumpSystemVersion('test_reset');
  ensureSeededPromise = Promise.resolve();
}
