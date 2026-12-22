import mongoose, { Schema, type Model } from 'mongoose';

export type SubscriptionStatus = 'active' | 'pending' | 'expired' | 'inactive';

export interface IProvider {
  code: string;
  name: string;
  email: string;
  servicesOffered: string[];
  monthlyQuota: number;
  usedQuota: number;
  currentPeriod: string;
  isActive: boolean;
  subscriptionStatus: SubscriptionStatus;
  quotaResetAt: Date;
  lastLeadAssignedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ProviderSchema = new Schema<IProvider>(
  {
    code: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    servicesOffered: { type: [String], required: true, default: [], index: true },
    monthlyQuota: { type: Number, required: true, default: 10, min: 0 },
    usedQuota: { type: Number, required: true, default: 0, min: 0 },
    currentPeriod: { type: String, required: true },
    isActive: { type: Boolean, required: true, default: true, index: true },
    subscriptionStatus: {
      type: String,
      enum: ['active', 'pending', 'expired', 'inactive'],
      required: true,
      default: 'active',
    },
    quotaResetAt: { type: Date, required: true, default: () => new Date() },
    lastLeadAssignedAt: { type: Date, default: null },
  },
  {
    collection: 'providers',
    timestamps: true,
  }
);

export const Provider: Model<IProvider> =
  mongoose.models.Provider || mongoose.model<IProvider>('Provider', ProviderSchema);
