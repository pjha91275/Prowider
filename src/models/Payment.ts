import mongoose, { Schema, type Model } from 'mongoose';

export type PaymentStatus = 'pending' | 'succeeded' | 'failed';

export interface IPayment {
  paymentId: string;
  orderId: string;
  providerCode: string;
  providerName: string;
  planName: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  webhookEventId: string | null;
  failureReason: string | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    paymentId: { type: String, required: true, unique: true, trim: true },
    orderId: { type: String, required: true, unique: true, trim: true },
    providerCode: { type: String, required: true, trim: true, lowercase: true, index: true },
    providerName: { type: String, required: true, trim: true },
    planName: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: 'INR' },
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'failed'],
      required: true,
      default: 'pending',
      index: true,
    },
    webhookEventId: { type: String, default: null },
    failureReason: { type: String, default: null },
    paidAt: { type: Date, default: null },
  },
  {
    collection: 'payments',
    timestamps: true,
  }
);

PaymentSchema.index({ createdAt: -1 }, { name: 'idx_payment_created' });

export const Payment: Model<IPayment> =
  mongoose.models.Payment || mongoose.model<IPayment>('Payment', PaymentSchema);
