import { NextRequest, NextResponse } from 'next/server';
import { WEBHOOK_SIGNATURE_HEADER, processPaymentWebhook } from '@/lib/webhook';

export const dynamic = 'force-dynamic';

/**
 * POST /api/webhook/payment-success
 * Payment gateway callback endpoint.
 * Always verifies raw request body HMAC-SHA256 signature against WEBHOOK_SECRET,
 * rejects duplicate eventIds atomically via unique index, and logs every attempt.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signatureHeader = req.headers.get(WEBHOOK_SIGNATURE_HEADER);

  const result = await processPaymentWebhook({ rawBody, signatureHeader });
  return NextResponse.json(result.body, { status: result.httpStatus });
}
