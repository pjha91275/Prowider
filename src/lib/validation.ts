import { z } from 'zod';

/**
 * Normalizes mobile numbers so formatting differences (+91, spaces, hyphens)
 * cannot bypass the duplicate (mobile, serviceCode) constraint.
 */
export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export const createLeadSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, 'Customer name must be at least 2 characters.')
    .max(100, 'Customer name must be under 100 characters.'),
  mobile: z
    .string()
    .trim()
    .transform((val) => normalizeMobile(val))
    .refine(
      (val) => /^[0-9]{10,15}$/.test(val),
      'Please enter a valid 10-digit mobile number.'
    ),
  city: z
    .string()
    .trim()
    .min(2, 'City must be at least 2 characters.')
    .max(80, 'City must be under 80 characters.'),
  serviceCode: z.enum(['service-1', 'service-2', 'service-3'], {
    errorMap: () => ({ message: 'Please select a valid service (Service 1, 2, or 3).' }),
  }),
  description: z
    .string()
    .trim()
    .min(5, 'Please describe your requirement (at least 5 characters).')
    .max(1000, 'Description must be under 1000 characters.'),
  simulateNotificationFailure: z.boolean().optional(),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const subscribeSchema = z.object({
  providerCode: z.enum([
    'provider-1',
    'provider-2',
    'provider-3',
    'provider-4',
    'provider-5',
    'provider-6',
    'provider-7',
    'provider-8',
  ]),
});

export const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(3, 'eventId is required').max(120),
  eventType: z.enum(['payment.succeeded', 'payment.failed']),
  paymentId: z.string().trim().min(3, 'paymentId is required').max(120),
  providerCode: z.string().trim().min(3).max(40).optional(),
  failureReason: z.string().trim().max(300).optional(),
  timestamp: z.string().optional(),
});

export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

/**
 * Pure helper computing candidate rotation order starting from cursor.
 * Exported for deterministic unit testing of round-robin fairness.
 */
export function rotatePoolFromCursor(poolCodes: string[], cursor: number): string[] {
  const n = poolCodes.length;
  if (n === 0) return [];
  const start = ((cursor % n) + n) % n;
  const ordered: string[] = [];
  for (let i = 0; i < n; i++) {
    ordered.push(poolCodes[(start + i) % n]);
  }
  return ordered;
}
