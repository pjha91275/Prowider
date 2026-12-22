import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Payment, Provider } from '@/models';
import { isTestAdminAuthorized } from '@/lib/auth';
import {
  SUBSCRIPTION_AMOUNT,
  SUBSCRIPTION_CURRENCY,
  SUBSCRIPTION_PLAN_NAME,
} from '@/lib/config';
import { ensureSeeded } from '@/lib/seed-data';
import { bumpSystemVersion } from '@/lib/system-state';
import { subscribeSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/subscribe
 * Creates a PENDING payment record only.
 * NEVER activates the subscription or resets quota from this endpoint.
 * Activation happens exclusively inside POST /api/webhook/payment-success
 * after HMAC signature verification.
 */
export async function POST(req: NextRequest) {
  if (!isTestAdminAuthorized(req)) {
    return NextResponse.json(
      {
        ok: false,
        message:
          'Unauthorized. Subscription checkout simulation is protected; unlock /test-tools or supply x-test-secret header.',
      },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: 'Request body must be valid JSON.' },
      { status: 400 }
    );
  }

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: 'Please select a valid provider (provider-1 through provider-8).' },
      { status: 400 }
    );
  }

  try {
    await ensureSeeded();
    const provider = await Provider.findOne({ code: parsed.data.providerCode }).lean();
    if (!provider) {
      return NextResponse.json({ ok: false, message: 'Provider not found.' }, { status: 404 });
    }

    const rand = crypto.randomBytes(6).toString('hex');
    const paymentId = `pay_${Date.now()}_${rand}`;
    const orderId = `ord_${Date.now()}_${rand}`;

    const payment = await Payment.create({
      paymentId,
      orderId,
      providerCode: provider.code,
      providerName: provider.name,
      planName: SUBSCRIPTION_PLAN_NAME,
      amount: SUBSCRIPTION_AMOUNT,
      currency: SUBSCRIPTION_CURRENCY,
      status: 'pending',
      webhookEventId: null,
      failureReason: null,
      paidAt: null,
    });

    await bumpSystemVersion('subscription_pending');

    return NextResponse.json(
      {
        ok: true,
        message: `Pending payment created for ${provider.name}. Subscription will remain unchanged until a signed payment webhook confirms success.`,
        payment: {
          paymentId: payment.paymentId,
          orderId: payment.orderId,
          providerCode: payment.providerCode,
          providerName: payment.providerName,
          planName: payment.planName,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          createdAt: payment.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Failed to create subscription' },
      { status: 500 }
    );
  }
}
