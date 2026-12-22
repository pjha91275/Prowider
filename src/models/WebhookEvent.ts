import mongoose, { Schema, type Model } from 'mongoose';

/**
 * Idempotency ledger: stores ONLY accepted unique webhook eventIds.
 * The unique index on eventId atomically guarantees a payment event
 * can never be processed twice even under concurrent webhook delivery.
 */
export interface IWebhookEvent {
  eventId: string;
  paymentId: string;
  providerCode: string;
  eventType: 'payment.succeeded' | 'payment.failed';
  processedAt: Date;
}

const WebhookEventSchema = new Schema<IWebhookEvent>(
  {
    eventId: { type: String, required: true, unique: true, trim: true },
    paymentId: { type: String, required: true, trim: true, index: true },
    providerCode: { type: String, required: true, trim: true, lowercase: true },
    eventType: {
      type: String,
      enum: ['payment.succeeded', 'payment.failed'],
      required: true,
    },
    processedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'webhook_events',
    timestamps: false,
  }
);

export const WebhookEvent: Model<IWebhookEvent> =
  mongoose.models.WebhookEvent ||
  mongoose.model<IWebhookEvent>('WebhookEvent', WebhookEventSchema);

/**
 * Complete audit trail of every incoming webhook attempt, including
 * duplicate event replays, invalid signatures, and failed payments.
 */
export type WebhookAuditStatus =
  | 'processed'
  | 'failed_payment'
  | 'duplicate'
  | 'rejected_signature'
  | 'error';

export interface IWebhookAuditLog {
  eventId: string | null;
  paymentId: string | null;
  providerCode: string | null;
  eventType: string;
  signatureValid: boolean;
  processingStatus: WebhookAuditStatus;
  httpStatus: number;
  message: string;
  payloadSummary: Record<string, unknown>;
  receivedAt: Date;
}

const WebhookAuditLogSchema = new Schema<IWebhookAuditLog>(
  {
    eventId: { type: String, default: null, index: true },
    paymentId: { type: String, default: null, index: true },
    providerCode: { type: String, default: null },
    eventType: { type: String, required: true, default: 'unknown' },
    signatureValid: { type: Boolean, required: true },
    processingStatus: {
      type: String,
      enum: ['processed', 'failed_payment', 'duplicate', 'rejected_signature', 'error'],
      required: true,
      index: true,
    },
    httpStatus: { type: Number, required: true },
    message: { type: String, required: true },
    payloadSummary: { type: Schema.Types.Mixed, default: {} },
    receivedAt: { type: Date, required: true, default: () => new Date(), index: true },
  },
  {
    collection: 'webhook_audit_logs',
    timestamps: false,
  }
);

export const WebhookAuditLog: Model<IWebhookAuditLog> =
  mongoose.models.WebhookAuditLog ||
  mongoose.model<IWebhookAuditLog>('WebhookAuditLog', WebhookAuditLogSchema);
