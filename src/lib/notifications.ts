import mongoose from 'mongoose';
import { LeadAssignment, NotificationLog, type INotificationLog } from '@/models';
import { bumpSystemVersion } from './system-state';

export interface NotificationDispatchSummary {
  attempted: number;
  sent: number;
  failed: number;
  details: Array<{
    notificationId: string;
    providerCode: string;
    status: 'sent' | 'failed';
    error: string | null;
  }>;
}

/**
 * Simulates delivering an email notification to a provider.
 * Honors SIMULATE_NOTIFICATION_FAILURE=true or explicit per-request override
 * so evaluators can test failure recording & safe retry recovery without losing leads.
 */
async function sendEmailAdapter(params: {
  recipient: string;
  subject: string;
  simulateFailure: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  // Tiny realistic async I/O simulation
  await new Promise((resolve) => setTimeout(resolve, 15));

  if (params.simulateFailure) {
    return {
      ok: false,
      error: `SMTP delivery timeout connecting to mail relay for ${params.recipient} (simulated failure)`,
    };
  }

  return { ok: true };
}

/**
 * Attempts delivery for a set of NotificationLog IDs.
 * IMPORTANT: Lead & LeadAssignment records are already committed in MongoDB
 * before this runs, so any email failure can NEVER lose a lead or duplicate assignments.
 */
export async function dispatchNotifications(
  notificationIds: mongoose.Types.ObjectId[],
  options?: { simulateFailure?: boolean }
): Promise<NotificationDispatchSummary> {
  const globalSimFailure =
    (process.env.SIMULATE_NOTIFICATION_FAILURE ?? '').toLowerCase() === 'true';
  const simulateFailure = Boolean(options?.simulateFailure || globalSimFailure);

  const summary: NotificationDispatchSummary = {
    attempted: 0,
    sent: 0,
    failed: 0,
    details: [],
  };

  if (notificationIds.length === 0) return summary;

  const logs = await NotificationLog.find({ _id: { $in: notificationIds } });
  let anyChanged = false;

  for (const log of logs) {
    if (log.status === 'sent') continue;
    summary.attempted += 1;

    const result = await sendEmailAdapter({
      recipient: log.recipient,
      subject: log.subject,
      simulateFailure,
    });

    const now = new Date();
    if (result.ok) {
      await NotificationLog.updateOne(
        { _id: log._id },
        {
          $set: {
            status: 'sent',
            lastError: null,
            lastAttemptAt: now,
            sentAt: now,
          },
          $inc: { attempts: 1 },
        }
      );
      await LeadAssignment.updateOne(
        { _id: log.assignmentId },
        { $set: { notificationStatus: 'sent' } }
      );
      summary.sent += 1;
      summary.details.push({
        notificationId: String(log._id),
        providerCode: log.providerCode,
        status: 'sent',
        error: null,
      });
    } else {
      await NotificationLog.updateOne(
        { _id: log._id },
        {
          $set: {
            status: 'failed',
            lastError: result.error,
            lastAttemptAt: now,
          },
          $inc: { attempts: 1 },
        }
      );
      await LeadAssignment.updateOne(
        { _id: log.assignmentId },
        { $set: { notificationStatus: 'failed' } }
      );
      summary.failed += 1;
      summary.details.push({
        notificationId: String(log._id),
        providerCode: log.providerCode,
        status: 'failed',
        error: result.error,
      });
    }
    anyChanged = true;
  }

  if (anyChanged) {
    await bumpSystemVersion('notifications_updated');
  }

  return summary;
}

/**
 * Retries failed (or pending) notifications safely without ever creating
 * duplicate LeadAssignment records or touching provider quotas.
 */
export async function retryFailedNotifications(options?: {
  notificationId?: string;
  simulateFailure?: boolean;
}): Promise<NotificationDispatchSummary> {
  const filter: mongoose.FilterQuery<INotificationLog> = {
    status: { $in: ['failed', 'pending'] },
  };
  if (options?.notificationId) {
    if (!mongoose.Types.ObjectId.isValid(options.notificationId)) {
      throw new Error('Invalid notificationId.');
    }
    filter._id = new mongoose.Types.ObjectId(options.notificationId);
  }

  const logs = await NotificationLog.find(filter).select('_id').lean();
  const ids = logs.map((l) => l._id as mongoose.Types.ObjectId);
  return dispatchNotifications(ids, { simulateFailure: options?.simulateFailure });
}
