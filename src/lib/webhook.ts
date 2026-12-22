import crypto from 'crypto';
import { Payment, Provider, WebhookAuditLog, WebhookEvent } from '@/models';
import {
  DEFAULT_MONTHLY_QUOTA,
  getCurrentPeriod,
  getWebhookSecret,
  shouldUseTransactions,
} from './config';
import { isDuplicateKeyError, withMongoTransaction } from './db';
import { ensureSeeded } from './seed-data';
import { bumpSystemVersion } from './system-state';
import { webhookPayloadSchema } from './validation';

export const WEBHOOK_SIGNATURE_HEADER = 'x-webhook-signature';

/**
 * Generates an HMAC-SHA256 hex signature for a raw JSON webhook payload.
 */
export function signWebhookPayload(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/**
 * Verifies an incoming webhook signature using constant-time comparison.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string
): boolean {
  if (!signatureHeader || signatureHeader.trim().length === 0) {
    return false;
  }
  const normalized = signatureHeader.trim().replace(/^sha256=/i, '');
  const expected = signWebhookPayload(rawBody, secret);
  const sigBuf = Buffer.from(normalized, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export interface ProcessWebhookResult {
  httpStatus: number;
  body: {
    ok: boolean;
    status:
      | 'processed'
      | 'failed_payment'
      | 'duplicate'
      | 'rejected_signature'
      | 'error';
    duplicate?: boolean;
    message: string;
    eventId?: string | null;
    paymentId?: string | null;
    providerCode?: string | null;
    quotaResetTo?: number;
  };
}

class DuplicateWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DuplicateWebhookError';
  }
}

class PaymentAlreadySettledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentAlreadySettledError';
  }
}

class PaymentNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentNotFoundError';
  }
}

/**
 * Core processor for POST /api/webhook/payment-success.
 * Enforces:
 *   1. HMAC-SHA256 signature verification (fail-closed 401)
 *   2. Strict schema validation (400)
 *   3. Atomic DB-level duplicate eventId rejection via unique index (409)
 *   4. Payment state transition guard so quota is NEVER reset twice
 *   5. Complete audit logging for every attempt (valid, failed, duplicate, invalid sig)
 */
export async function processPaymentWebhook(params: {
  rawBody: string;
  signatureHeader: string | null;
}): Promise<ProcessWebhookResult> {
  await ensureSeeded();

  let secret: string;
  try {
    secret = getWebhookSecret();
  } catch (err) {
    return {
      httpStatus: 500,
      body: {
        ok: false,
        status: 'error',
        message:
          err instanceof Error ? err.message : 'Webhook secret is not configured on the server.',
      },
    };
  }

  let parsedJson: Record<string, unknown> = {};
  try {
    parsedJson = JSON.parse(params.rawBody) as Record<string, unknown>;
  } catch {
    // Keep empty summary for audit log
  }

  // 1. Validate HMAC-SHA256 signature BEFORE trusting any payload fields
  const signatureValid = verifyWebhookSignature(
    params.rawBody,
    params.signatureHeader,
    secret
  );
  if (!signatureValid) {
    const message =
      'Invalid or missing webhook signature (x-webhook-signature). Request rejected.';
    await WebhookAuditLog.create({
      eventId: typeof parsedJson.eventId === 'string' ? parsedJson.eventId : null,
      paymentId: typeof parsedJson.paymentId === 'string' ? parsedJson.paymentId : null,
      providerCode: typeof parsedJson.providerCode === 'string' ? parsedJson.providerCode : null,
      eventType: typeof parsedJson.eventType === 'string' ? parsedJson.eventType : 'unknown',
      signatureValid: false,
      processingStatus: 'rejected_signature',
      httpStatus: 401,
      message,
      payloadSummary: parsedJson,
      receivedAt: new Date(),
    });
    await bumpSystemVersion('webhook_rejected');
    return {
      httpStatus: 401,
      body: {
        ok: false,
        status: 'rejected_signature',
        message,
        eventId: typeof parsedJson.eventId === 'string' ? parsedJson.eventId : null,
        paymentId: typeof parsedJson.paymentId === 'string' ? parsedJson.paymentId : null,
      },
    };
  }

  // 2. Validate JSON body schema
  const validated = webhookPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    const message = `Invalid webhook payload: ${validated.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ')}`;
    await WebhookAuditLog.create({
      eventId: typeof parsedJson.eventId === 'string' ? parsedJson.eventId : null,
      paymentId: typeof parsedJson.paymentId === 'string' ? parsedJson.paymentId : null,
      providerCode: typeof parsedJson.providerCode === 'string' ? parsedJson.providerCode : null,
      eventType: typeof parsedJson.eventType === 'string' ? parsedJson.eventType : 'unknown',
      signatureValid: true,
      processingStatus: 'error',
      httpStatus: 400,
      message,
      payloadSummary: parsedJson,
      receivedAt: new Date(),
    });
    return {
      httpStatus: 400,
      body: { ok: false, status: 'error', message },
    };
  }

  const payload = validated.data;
  const useTx = shouldUseTransactions();

  try {
    const result = await withMongoTransaction(useTx, async (session) => {
      const opts = session ? { session } : {};

      // Check payment exists first so we don't pollute idempotency ledger with unknown IDs
      const payment = await Payment.findOne({ paymentId: payload.paymentId }, null, opts);
      if (!payment) {
        throw new PaymentNotFoundError(`Payment record '${payload.paymentId}' not found.`);
      }

      // Atomic idempotency check: unique index on eventId rejects replays & concurrent dupes
      try {
        await WebhookEvent.create(
          [
            {
              eventId: payload.eventId,
              paymentId: payment.paymentId,
              providerCode: payment.providerCode,
              eventType: payload.eventType,
              processedAt: new Date(),
            },
          ],
          opts
        );
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          throw new DuplicateWebhookError(
            `Duplicate webhook event '${payload.eventId}' ignored. Provider quota was not modified.`
          );
        }
        throw err;
      }

      const now = new Date();

      if (payload.eventType === 'payment.failed') {
        await Payment.updateOne(
          { paymentId: payment.paymentId, status: 'pending' },
          {
            $set: {
              status: 'failed',
              webhookEventId: payload.eventId,
              failureReason: payload.failureReason || 'Payment declined by gateway.',
            },
          },
          opts
        );
        await bumpSystemVersion('payment_failed', session);
        return {
          status: 'failed_payment' as const,
          providerCode: payment.providerCode,
          message: `Recorded failed payment for ${payment.providerName} (${payment.paymentId}). Subscription was NOT activated and quota was NOT reset.`,
        };
      }

      // payment.succeeded: atomic conditional transition pending -> succeeded
      const updatedPayment = await Payment.findOneAndUpdate(
        { paymentId: payment.paymentId, status: 'pending' },
        {
          $set: {
            status: 'succeeded',
            webhookEventId: payload.eventId,
            failureReason: null,
            paidAt: now,
          },
        },
        { new: true, session: session ?? undefined }
      );

      if (!updatedPayment) {
        throw new PaymentAlreadySettledError(
          `Payment '${payment.paymentId}' is already in status '${payment.status}'. Quota cannot be reset again for this payment.`
        );
      }

      // Activate subscription and reset monthly quota back to 10 (usedQuota = 0)
      const updatedProvider = await Provider.findOneAndUpdate(
        { code: payment.providerCode },
        {
          $set: {
            subscriptionStatus: 'active',
            isActive: true,
            monthlyQuota: DEFAULT_MONTHLY_QUOTA,
            usedQuota: 0,
            currentPeriod: getCurrentPeriod(now),
            quotaResetAt: now,
          },
        },
        { new: true, session: session ?? undefined }
      );

      await bumpSystemVersion('payment_succeeded', session);

      return {
        status: 'processed' as const,
        providerCode: payment.providerCode,
        quotaResetTo: updatedProvider?.monthlyQuota ?? DEFAULT_MONTHLY_QUOTA,
        message: `Payment succeeded for ${payment.providerName}. Subscription activated and monthly quota reset to ${updatedProvider?.monthlyQuota ?? DEFAULT_MONTHLY_QUOTA}.`,
      };
    });

    await WebhookAuditLog.create({
      eventId: payload.eventId,
      paymentId: payload.paymentId,
      providerCode: result.providerCode,
      eventType: payload.eventType,
      signatureValid: true,
      processingStatus: result.status,
      httpStatus: 200,
      message: result.message,
      payloadSummary: payload,
      receivedAt: new Date(),
    });

    return {
      httpStatus: 200,
      body: {
        ok: true,
        status: result.status,
        message: result.message,
        eventId: payload.eventId,
        paymentId: payload.paymentId,
        providerCode: result.providerCode,
        quotaResetTo: result.quotaResetTo,
      },
    };
  } catch (err) {
    if (err instanceof DuplicateWebhookError || err instanceof PaymentAlreadySettledError) {
      await WebhookAuditLog.create({
        eventId: payload.eventId,
        paymentId: payload.paymentId,
        providerCode: payload.providerCode ?? null,
        eventType: payload.eventType,
        signatureValid: true,
        processingStatus: 'duplicate',
        httpStatus: 409,
        message: err.message,
        payloadSummary: payload,
        receivedAt: new Date(),
      });
      await bumpSystemVersion('webhook_duplicate');
      return {
        httpStatus: 409,
        body: {
          ok: false,
          status: 'duplicate',
          duplicate: true,
          message: err.message,
          eventId: payload.eventId,
          paymentId: payload.paymentId,
        },
      };
    }

    if (err instanceof PaymentNotFoundError) {
      await WebhookAuditLog.create({
        eventId: payload.eventId,
        paymentId: payload.paymentId,
        providerCode: payload.providerCode ?? null,
        eventType: payload.eventType,
        signatureValid: true,
        processingStatus: 'error',
        httpStatus: 404,
        message: err.message,
        payloadSummary: payload,
        receivedAt: new Date(),
      });
      return {
        httpStatus: 404,
        body: {
          ok: false,
          status: 'error',
          message: err.message,
          eventId: payload.eventId,
          paymentId: payload.paymentId,
        },
      };
    }

    console.error('processPaymentWebhook error:', err);
    const message =
      err instanceof Error ? err.message : 'Unexpected error while processing webhook.';
    await WebhookAuditLog.create({
      eventId: payload.eventId,
      paymentId: payload.paymentId,
      providerCode: payload.providerCode ?? null,
      eventType: payload.eventType,
      signatureValid: true,
      processingStatus: 'error',
      httpStatus: 500,
      message,
      payloadSummary: payload,
      receivedAt: new Date(),
    });
    return {
      httpStatus: 500,
      body: { ok: false, status: 'error', message },
    };
  }
}
