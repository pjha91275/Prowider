import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMobile,
  createLeadSchema,
  rotatePoolFromCursor,
} from '../src/lib/validation';
import {
  signWebhookPayload,
  verifyWebhookSignature,
} from '../src/lib/webhook';
import { PROVIDER_SEED_DATA, SERVICE_SEED_DATA } from '../src/lib/config';

describe('Validation & Mobile Normalization', () => {
  it('normalizes formatted Indian mobile numbers consistently', () => {
    assert.equal(normalizeMobile('+91 99999-99999'), '9999999999');
    assert.equal(normalizeMobile('09999999999'), '9999999999');
    assert.equal(normalizeMobile('99999 99999'), '9999999999');
  });

  it('validates a proper lead payload and rejects invalid service or mobile', () => {
    const ok = createLeadSchema.safeParse({
      customerName: 'Rahul Sharma',
      mobile: '+91 98765 43210',
      city: 'Hyderabad',
      serviceCode: 'service-1',
      description: 'Need 2BHK home shifting next weekend.',
    });
    assert.equal(ok.success, true);
    if (ok.success) {
      assert.equal(ok.data.mobile, '9876543210');
    }

    const bad = createLeadSchema.safeParse({
      customerName: 'A',
      mobile: '1234',
      city: 'H',
      serviceCode: 'service-9',
      description: 'hi',
    });
    assert.equal(bad.success, false);
  });
});

describe('Allocation Rules Configuration', () => {
  it('matches the exact mandatory and rotating pool specification', () => {
    assert.equal(SERVICE_SEED_DATA.length, 3);
    assert.equal(PROVIDER_SEED_DATA.length, 8);

    const s1 = SERVICE_SEED_DATA.find((s) => s.code === 'service-1')!;
    assert.deepEqual(s1.mandatoryProviderCodes, ['provider-1']);
    assert.deepEqual(s1.poolProviderCodes, ['provider-2', 'provider-3', 'provider-4']);

    const s2 = SERVICE_SEED_DATA.find((s) => s.code === 'service-2')!;
    assert.deepEqual(s2.mandatoryProviderCodes, ['provider-5']);
    assert.deepEqual(s2.poolProviderCodes, ['provider-6', 'provider-7', 'provider-8']);

    const s3 = SERVICE_SEED_DATA.find((s) => s.code === 'service-3')!;
    assert.deepEqual(s3.mandatoryProviderCodes, ['provider-1', 'provider-4']);
    assert.deepEqual(s3.poolProviderCodes, [
      'provider-2',
      'provider-3',
      'provider-5',
      'provider-6',
      'provider-7',
      'provider-8',
    ]);

    for (const prov of PROVIDER_SEED_DATA) {
      assert.equal(prov.monthlyQuota, 10);
    }
  });

  it('rotates pool providers fairly across consecutive allocations', () => {
    const pool = ['provider-2', 'provider-3', 'provider-4'];
    const counts: Record<string, number> = {
      'provider-2': 0,
      'provider-3': 0,
      'provider-4': 0,
    };

    let cursor = 0;
    for (let i = 0; i < 6; i++) {
      const ordered = rotatePoolFromCursor(pool, cursor);
      const picked = ordered.slice(0, 2);
      assert.equal(new Set(picked).size, 2);
      for (const p of picked) counts[p] += 1;
      cursor = (pool.indexOf(picked[1]) + 1) % pool.length;
    }

    assert.deepEqual(counts, {
      'provider-2': 4,
      'provider-3': 4,
      'provider-4': 4,
    });
  });
});

describe('Webhook HMAC-SHA256 Security', () => {
  it('accepts valid signatures and rejects tampered or missing signatures', () => {
    const secret = 'test-webhook-secret-xyz';
    const rawBody = JSON.stringify({
      eventId: 'evt_123',
      eventType: 'payment.succeeded',
      paymentId: 'pay_456',
    });
    const sig = signWebhookPayload(rawBody, secret);

    assert.equal(verifyWebhookSignature(rawBody, sig, secret), true);
    assert.equal(verifyWebhookSignature(rawBody, `sha256=${sig}`, secret), true);
    assert.equal(verifyWebhookSignature(rawBody, 'tampered_sig', secret), false);
    assert.equal(verifyWebhookSignature(rawBody, null, secret), false);
    assert.equal(verifyWebhookSignature(rawBody + ' ', sig, secret), false);
  });
});
