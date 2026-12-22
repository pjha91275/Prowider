import mongoose from 'mongoose';
import {
  AllocationState,
  Lead,
  LeadAssignment,
  NotificationLog,
  Provider,
  Service,
  type IProvider,
} from '@/models';
import { shouldUseTransactions } from './config';
import { isDuplicateKeyError, withMongoTransaction } from './db';
import { dispatchNotifications, type NotificationDispatchSummary } from './notifications';
import { ensureSeeded } from './seed-data';
import { bumpSystemVersion } from './system-state';
import { rotatePoolFromCursor, type CreateLeadInput } from './validation';

class QuotaRaceError extends Error {
  errorLabels = ['TransientTransactionError'];
  constructor(message: string) {
    super(message);
    this.name = 'QuotaRaceError';
  }
}

export interface AllocationAttemptOutcome {
  status: 'allocated' | 'pending_allocation';
  leadId: string;
  serviceCode: string;
  serviceName: string;
  assignedProviders: Array<{
    code: string;
    name: string;
    assignmentType: 'mandatory' | 'rotating';
  }>;
  pendingReason: string | null;
  notificationSummary?: NotificationDispatchSummary;
}

export interface SubmitLeadResult {
  ok: boolean;
  httpStatus: number;
  code:
    | 'ALLOCATED'
    | 'PENDING_ALLOCATION'
    | 'DUPLICATE_LEAD'
    | 'SERVICE_NOT_FOUND'
    | 'ERROR';
  message: string;
  data?: AllocationAttemptOutcome;
}

/**
 * Pure selection plan helper used inside the allocation transaction.
 * Computes exact mandatory + round-robin rotating providers without violating rules.
 */
function buildAllocationPlan(params: {
  service: {
    code: string;
    name: string;
    requiredProviders: number;
    mandatoryProviderCodes: string[];
    poolProviderCodes: string[];
  };
  providersByCode: Map<string, IProvider>;
  cursor: number;
}):
  | {
      canAllocate: true;
      selected: Array<{ provider: IProvider; assignmentType: 'mandatory' | 'rotating' }>;
      nextCursor: number;
      assignedPoolCodes: string[];
    }
  | {
      canAllocate: false;
      reason: string;
    } {
  const { service, providersByCode, cursor } = params;
  const mandatoryIssues: string[] = [];
  const selected: Array<{ provider: IProvider; assignmentType: 'mandatory' | 'rotating' }> = [];
  const selectedSet = new Set<string>();

  // 1. Validate every mandatory provider first — NEVER silently skip one!
  for (const code of service.mandatoryProviderCodes) {
    const prov = providersByCode.get(code);
    if (!prov) {
      mandatoryIssues.push(`Mandatory provider ${code} not found`);
      continue;
    }
    if (!prov.isActive) {
      mandatoryIssues.push(`Mandatory provider ${prov.name} is inactive`);
      continue;
    }
    if (prov.usedQuota >= prov.monthlyQuota) {
      mandatoryIssues.push(
        `Mandatory provider ${prov.name} has exhausted monthly quota (${prov.usedQuota}/${prov.monthlyQuota})`
      );
      continue;
    }
    if (!selectedSet.has(prov.code)) {
      selected.push({ provider: prov, assignmentType: 'mandatory' });
      selectedSet.add(prov.code);
    }
  }

  if (mandatoryIssues.length > 0) {
    return { canAllocate: false, reason: mandatoryIssues.join('; ') };
  }

  // 2. Select remaining providers via persistent round-robin rotation.
  const neededFromPool = service.requiredProviders - selected.length;
  const pool = service.poolProviderCodes;
  const orderedPool = rotatePoolFromCursor(pool, cursor);
  const assignedPoolCodes: string[] = [];
  let lastPickedPoolIndex = -1;

  for (const code of orderedPool) {
    if (assignedPoolCodes.length >= neededFromPool) break;
    if (selectedSet.has(code)) continue;
    const prov = providersByCode.get(code);
    if (!prov || !prov.isActive || prov.usedQuota >= prov.monthlyQuota) {
      continue;
    }
    selected.push({ provider: prov, assignmentType: 'rotating' });
    selectedSet.add(prov.code);
    assignedPoolCodes.push(prov.code);
    lastPickedPoolIndex = pool.indexOf(code);
  }

  if (selected.length < service.requiredProviders) {
    const remainingNeeded = service.requiredProviders - selected.length;
    return {
      canAllocate: false,
      reason: `Insufficient eligible rotating providers for ${service.name} (need ${neededFromPool}, found ${assignedPoolCodes.length}, short by ${remainingNeeded}). Inactive or exhausted providers were skipped.`,
    };
  }

  const nextCursor =
    pool.length > 0 && lastPickedPoolIndex >= 0
      ? (lastPickedPoolIndex + 1) % pool.length
      : cursor;

  return {
    canAllocate: true,
    selected,
    nextCursor,
    assignedPoolCodes,
  };
}

/**
 * Atomically reserves quotas, creates LeadAssignment + NotificationLog rows,
 * updates AllocationState cursor, and marks Lead allocated (or pending_allocation).
 */
async function executeAllocationForLead(params: {
  session: mongoose.ClientSession | null;
  existingLeadId?: mongoose.Types.ObjectId;
  leadInput?: CreateLeadInput;
  serviceCode: string;
}): Promise<{
  outcome: AllocationAttemptOutcome;
  notificationIds: mongoose.Types.ObjectId[];
}> {
  const { session, existingLeadId, leadInput, serviceCode } = params;
  const opts = session ? { session } : {};

  // Read allocation rules from MongoDB (survives server restarts)
  const service = await Service.findOne({ code: serviceCode, isActive: true }, null, opts).lean();
  if (!service) {
    throw new Error(`SERVICE_NOT_FOUND:${serviceCode}`);
  }

  // Acquire an atomic write marker on AllocationState inside the transaction so
  // concurrent allocations for the same service serialize cleanly with fair rotation.
  const allocState = await AllocationState.findOneAndUpdate(
    { serviceCode: service.code },
    {
      $setOnInsert: {
        serviceCode: service.code,
        poolProviderCodes: service.poolProviderCodes,
        cursor: 0,
        totalAllocations: 0,
        lastAssignedPoolCodes: [],
      },
      $set: { updatedAt: new Date() },
    },
    { upsert: true, new: true, session: session ?? undefined }
  );

  // Load all candidate providers referenced by this service
  const candidateCodes = Array.from(
    new Set([...service.mandatoryProviderCodes, ...service.poolProviderCodes])
  );
  const providers = await Provider.find({ code: { $in: candidateCodes } }, null, opts).lean();
  const providersByCode = new Map<string, IProvider>();
  for (const p of providers) {
    providersByCode.set(p.code, p);
  }

  const plan = buildAllocationPlan({
    service,
    providersByCode,
    cursor: allocState.cursor,
  });

  const now = new Date();

  // Handle pending allocation (mandatory provider inactive/exhausted or pool insufficient)
  if (!plan.canAllocate) {
    let leadId: mongoose.Types.ObjectId;
    if (existingLeadId) {
      await Lead.updateOne(
        { _id: existingLeadId },
        {
          $set: {
            status: 'pending_allocation',
            pendingReason: plan.reason,
            lastAllocationAttemptAt: now,
          },
          $inc: { allocationAttempts: 1 },
        },
        opts
      );
      leadId = existingLeadId;
    } else if (leadInput) {
      const [createdLead] = await Lead.create(
        [
          {
            customerName: leadInput.customerName,
            mobile: leadInput.mobile,
            city: leadInput.city,
            serviceCode: service.code,
            serviceName: service.name,
            description: leadInput.description,
            status: 'pending_allocation',
            pendingReason: plan.reason,
            assignedProviderCodes: [],
            allocationAttempts: 1,
            lastAllocationAttemptAt: now,
            allocatedAt: null,
          },
        ],
        opts
      );
      leadId = createdLead._id as mongoose.Types.ObjectId;
    } else {
      throw new Error('Either existingLeadId or leadInput must be provided.');
    }

    await bumpSystemVersion('lead_pending', session);

    return {
      outcome: {
        status: 'pending_allocation',
        leadId: String(leadId),
        serviceCode: service.code,
        serviceName: service.name,
        assignedProviders: [],
        pendingReason: plan.reason,
      },
      notificationIds: [],
    };
  }

  // Create or load lead first so unique (mobile, serviceCode) index rejects duplicates
  // BEFORE mutating any provider quotas!
  let leadDoc: {
    _id: mongoose.Types.ObjectId;
    customerName: string;
    mobile: string;
    city: string;
    description: string;
    status: string;
  };

  if (existingLeadId) {
    const found = await Lead.findOne(
      { _id: existingLeadId, status: 'pending_allocation' },
      null,
      opts
    ).lean();
    if (!found) {
      throw new Error('LEAD_ALREADY_ALLOCATED');
    }
    leadDoc = {
      _id: found._id as mongoose.Types.ObjectId,
      customerName: found.customerName,
      mobile: found.mobile,
      city: found.city,
      description: found.description,
      status: found.status,
    };
  } else if (leadInput) {
    const [createdLead] = await Lead.create(
      [
        {
          customerName: leadInput.customerName,
          mobile: leadInput.mobile,
          city: leadInput.city,
          serviceCode: service.code,
          serviceName: service.name,
          description: leadInput.description,
          status: 'allocated',
          pendingReason: null,
          assignedProviderCodes: plan.selected.map((s) => s.provider.code),
          allocationAttempts: 1,
          lastAllocationAttemptAt: now,
          allocatedAt: now,
        },
      ],
      opts
    );
    leadDoc = {
      _id: createdLead._id as mongoose.Types.ObjectId,
      customerName: createdLead.customerName,
      mobile: createdLead.mobile,
      city: createdLead.city,
      description: createdLead.description,
      status: createdLead.status,
    };
  } else {
    throw new Error('Either existingLeadId or leadInput must be provided.');
  }

  // Atomically reserve quota on all 3 selected providers.
  // The $expr guard guarantees usedQuota NEVER exceeds monthlyQuota even under races.
  const reservedCodes: string[] = [];
  for (const item of plan.selected) {
    const updatedProvider = await Provider.findOneAndUpdate(
      {
        code: item.provider.code,
        isActive: true,
        $expr: { $lt: ['$usedQuota', '$monthlyQuota'] },
      },
      {
        $inc: { usedQuota: 1 },
        $set: { lastLeadAssignedAt: now },
      },
      { new: true, session: session ?? undefined }
    );

    if (!updatedProvider) {
      // If running without transactions, roll back any previously reserved quotas before retrying
      if (!session && reservedCodes.length > 0) {
        await Provider.updateMany(
          { code: { $in: reservedCodes } },
          { $inc: { usedQuota: -1 } }
        );
        if (!existingLeadId) {
          await Lead.deleteOne({ _id: leadDoc._id });
        }
      }
      throw new QuotaRaceError(
        `Concurrent quota exhaustion or deactivation on ${item.provider.name}; retrying allocation.`
      );
    }
    reservedCodes.push(item.provider.code);
  }

  if (existingLeadId) {
    await Lead.updateOne(
      { _id: existingLeadId },
      {
        $set: {
          status: 'allocated',
          pendingReason: null,
          assignedProviderCodes: plan.selected.map((s) => s.provider.code),
          lastAllocationAttemptAt: now,
          allocatedAt: now,
        },
        $inc: { allocationAttempts: 1 },
      },
      opts
    );
  }

  // Insert exactly 3 LeadAssignment documents (enforced unique per lead+provider)
  const assignmentDocs = await LeadAssignment.insertMany(
    plan.selected.map((item) => ({
      leadId: leadDoc._id,
      providerCode: item.provider.code,
      providerName: item.provider.name,
      serviceCode: service.code,
      serviceName: service.name,
      assignmentType: item.assignmentType,
      customerName: leadDoc.customerName,
      mobile: leadDoc.mobile,
      city: leadDoc.city,
      description: leadDoc.description,
      assignedAt: now,
      notificationStatus: 'pending' as const,
    })),
    opts
  );

  // Create NotificationLog entries inside the same transaction so delivery failure
  // can never lose a lead or require re-creating assignments.
  const notificationDocs = await NotificationLog.insertMany(
    assignmentDocs.map((assignment, idx) => {
      const target = plan.selected[idx].provider;
      return {
        leadId: leadDoc._id,
        assignmentId: assignment._id,
        providerCode: target.code,
        providerName: target.name,
        channel: 'email' as const,
        recipient: target.email,
        subject: `New ${service.name} Lead from ${leadDoc.customerName} (${leadDoc.city})`,
        status: 'pending' as const,
        attempts: 0,
        lastError: null,
        lastAttemptAt: null,
        sentAt: null,
      };
    }),
    opts
  );

  // Persist round-robin cursor atomically in MongoDB
  await AllocationState.updateOne(
    { serviceCode: service.code },
    {
      $set: {
        cursor: plan.nextCursor,
        lastAssignedPoolCodes: plan.assignedPoolCodes,
      },
      $inc: { totalAllocations: 1 },
    },
    opts
  );

  await bumpSystemVersion('lead_allocated', session);

  return {
    outcome: {
      status: 'allocated',
      leadId: String(leadDoc._id),
      serviceCode: service.code,
      serviceName: service.name,
      assignedProviders: plan.selected.map((item) => ({
        code: item.provider.code,
        name: item.provider.name,
        assignmentType: item.assignmentType,
      })),
      pendingReason: null,
    },
    notificationIds: notificationDocs.map((n) => n._id as mongoose.Types.ObjectId),
  };
}

/**
 * Public entry point: validates uniqueness at DB level, allocates 3 providers
 * transactionally (or marks pending_allocation without violating rules), and
 * dispatches email notifications afterwards.
 */
export async function submitAndDistributeLead(
  input: CreateLeadInput
): Promise<SubmitLeadResult> {
  await ensureSeeded();
  const useTx = shouldUseTransactions();

  try {
    const { outcome, notificationIds } = await withMongoTransaction(useTx, (session) =>
      executeAllocationForLead({
        session,
        leadInput: input,
        serviceCode: input.serviceCode,
      })
    );

    // Send notifications OUTSIDE the DB transaction so failures never roll back or lose the lead
    let notificationSummary: NotificationDispatchSummary | undefined;
    if (notificationIds.length > 0) {
      notificationSummary = await dispatchNotifications(notificationIds, {
        simulateFailure: input.simulateNotificationFailure,
      });
    }

    const enrichedOutcome: AllocationAttemptOutcome = {
      ...outcome,
      notificationSummary,
    };

    if (outcome.status === 'allocated') {
      const assignedNames = outcome.assignedProviders.map((p) => p.name).join(', ');
      return {
        ok: true,
        httpStatus: 201,
        code: 'ALLOCATED',
        message: `Enquiry submitted and automatically assigned to ${assignedNames}.`,
        data: enrichedOutcome,
      };
    }

    return {
      ok: true,
      httpStatus: 201,
      code: 'PENDING_ALLOCATION',
      message: `Enquiry saved as pending allocation: ${outcome.pendingReason}`,
      data: enrichedOutcome,
    };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'DUPLICATE_LEAD',
        message: `An enquiry for mobile ${input.mobile} and ${input.serviceCode.replace('-', ' ')} already exists. Duplicate submissions for the same service are not allowed.`,
      };
    }
    if (err instanceof Error && err.message.startsWith('SERVICE_NOT_FOUND:')) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'SERVICE_NOT_FOUND',
        message: 'Selected service was not found.',
      };
    }
    console.error('submitAndDistributeLead error:', err);
    return {
      ok: false,
      httpStatus: 500,
      code: 'ERROR',
      message:
        err instanceof Error
          ? err.message
          : 'Unexpected error while submitting and distributing enquiry.',
    };
  }
}

/**
 * Retries allocation for a single pending lead.
 * Safe to invoke multiple times; never creates duplicate assignments.
 */
export async function retryPendingLeadAllocation(
  leadId: string,
  options?: { simulateNotificationFailure?: boolean }
): Promise<SubmitLeadResult> {
  await ensureSeeded();
  if (!mongoose.Types.ObjectId.isValid(leadId)) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'ERROR',
      message: 'Invalid lead ID.',
    };
  }

  const existing = await Lead.findById(leadId).lean();
  if (!existing) {
    return {
      ok: false,
      httpStatus: 404,
      code: 'ERROR',
      message: 'Lead not found.',
    };
  }
  if (existing.status === 'allocated') {
    return {
      ok: true,
      httpStatus: 200,
      code: 'ALLOCATED',
      message: 'Lead is already allocated.',
      data: {
        status: 'allocated',
        leadId: String(existing._id),
        serviceCode: existing.serviceCode,
        serviceName: existing.serviceName,
        assignedProviders: existing.assignedProviderCodes.map((code) => ({
          code,
          name: code,
          assignmentType: 'rotating',
        })),
        pendingReason: null,
      },
    };
  }

  const useTx = shouldUseTransactions();
  try {
    const { outcome, notificationIds } = await withMongoTransaction(useTx, (session) =>
      executeAllocationForLead({
        session,
        existingLeadId: existing._id as mongoose.Types.ObjectId,
        serviceCode: existing.serviceCode,
      })
    );

    let notificationSummary: NotificationDispatchSummary | undefined;
    if (notificationIds.length > 0) {
      notificationSummary = await dispatchNotifications(notificationIds, {
        simulateFailure: options?.simulateNotificationFailure,
      });
    }

    return {
      ok: true,
      httpStatus: 200,
      code: outcome.status === 'allocated' ? 'ALLOCATED' : 'PENDING_ALLOCATION',
      message:
        outcome.status === 'allocated'
          ? `Lead allocated to ${outcome.assignedProviders.map((p) => p.name).join(', ')}.`
          : `Lead remains pending: ${outcome.pendingReason}`,
      data: { ...outcome, notificationSummary },
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'LEAD_ALREADY_ALLOCATED') {
      return {
        ok: true,
        httpStatus: 200,
        code: 'ALLOCATED',
        message: 'Lead was already allocated by another request.',
      };
    }
    return {
      ok: false,
      httpStatus: 500,
      code: 'ERROR',
      message: err instanceof Error ? err.message : 'Failed to retry lead allocation.',
    };
  }
}

/**
 * Retries all pending leads in FIFO order (oldest first).
 */
export async function retryAllPendingAllocations(): Promise<{
  totalPending: number;
  allocatedNow: number;
  stillPending: number;
  errors: number;
  results: Array<{ leadId: string; status: string; message: string }>;
}> {
  await ensureSeeded();
  const pendingLeads = await Lead.find({ status: 'pending_allocation' })
    .sort({ createdAt: 1 })
    .select('_id')
    .lean();

  let allocatedNow = 0;
  let stillPending = 0;
  let errors = 0;
  const results: Array<{ leadId: string; status: string; message: string }> = [];

  for (const lead of pendingLeads) {
    const res = await retryPendingLeadAllocation(String(lead._id));
    if (!res.ok) {
      errors += 1;
      results.push({ leadId: String(lead._id), status: 'error', message: res.message });
    } else if (res.code === 'ALLOCATED') {
      allocatedNow += 1;
      results.push({ leadId: String(lead._id), status: 'allocated', message: res.message });
    } else {
      stillPending += 1;
      results.push({
        leadId: String(lead._id),
        status: 'pending_allocation',
        message: res.message,
      });
    }
  }

  return {
    totalPending: pendingLeads.length,
    allocatedNow,
    stillPending,
    errors,
    results,
  };
}
