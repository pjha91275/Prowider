import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Payment } from '@/models';
import { isTestAdminAuthorized } from '@/lib/auth';
import { getWebhookSecret } from '@/lib/config';
import { ensureSeeded } from '@/lib/seed-data';
import { processPaymentWebhook, signWebhookPayload } from '@/lib/webhook';

export const dynamic = 'force-dynamic';

const simulateSchema = z.object({
  mode: z.enum(['success', 'fail', 'duplicate', 'invalid_signature']),
  paymentId: z.string().trim().min(3),
  eventId: z.string().trim().min(3).optional(),
});

/**
 * Protected server-side helper for /test-tools so WEBHOOK_SECRET is NEVER
 * exposed to the browser. Signs the payload server-side and routes it through
 * the exact same `processPaymentWebhook` logic used by POST /api/webhook/payment-success.
 */
export async function POST(req: NextRequest) {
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

  const parsed = simulateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: 'Invalid webhook simulation payload.' },
      { status: 400 }
    );
  }

  let secret: string;
  try {
    secret = getWebhookSecret();
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'WEBHOOK_SECRET not configured.' },
      { status: 500 }
    );
  }

  await ensureSeeded();
  const payment = await Payment.findOne({ paymentId: parsed.data.paymentId }).lean();
  if (!payment) {
    return NextResponse.json({ ok: false, message: 'Payment not found.' }, { status: 404 });
  }

  const { mode } = parsed.data;
  const eventId =
    mode === 'duplicate'
      ? parsed.data.eventId || payment.webhookEventId || `evt_dup_${payment.paymentId}`
      : parsed.data.eventId || `evt_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;

  const eventType = mode === 'fail' ? 'payment.failed' : 'payment.succeeded';

  const payloadObj = {
    eventId,
    eventType,
    paymentId: payment.paymentId,
    providerCode: payment.providerCode,
    ...(mode === 'fail' ? { failureReason: 'Simulated card decline from /test-tools.' } : {}),
    timestamp: new Date().toISOString(),
  };
  const rawBody = JSON.stringify(payloadObj);

  const signature =
    mode === 'invalid_signature'
      ? 'invalid_tampered_signature_0000000000000000'
      : signWebhookPayload(rawBody, secret);

  const result = await processPaymentWebhook({ rawBody, signatureHeader: signature });
  return NextResponse.json(
    {
      simulatedMode: mode,
      webhookHttpStatus: result.httpStatus,
      eventId,
      paymentId: payment.paymentId,
      ...result.body,
    },
    { status: 200 }
  );
}
