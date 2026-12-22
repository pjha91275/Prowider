import mongoose, { Schema, type Model } from 'mongoose';

export type LeadStatus = 'allocated' | 'pending_allocation';

export interface ILead {
  customerName: string;
  mobile: string;
  city: string;
  serviceCode: string;
  serviceName: string;
  description: string;
  status: LeadStatus;
  pendingReason: string | null;
  assignedProviderCodes: string[];
  allocationAttempts: number;
  lastAllocationAttemptAt: Date | null;
  allocatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const LeadSchema = new Schema<ILead>(
  {
    customerName: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    serviceCode: { type: String, required: true, trim: true, lowercase: true, index: true },
    serviceName: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['allocated', 'pending_allocation'],
      required: true,
      default: 'pending_allocation',
      index: true,
    },
    pendingReason: { type: String, default: null },
    assignedProviderCodes: { type: [String], required: true, default: [] },
    allocationAttempts: { type: Number, required: true, default: 0, min: 0 },
    lastAllocationAttemptAt: { type: Date, default: null },
    allocatedAt: { type: Date, default: null },
  },
  {
    collection: 'leads',
    timestamps: true,
  }
);

// Database-level duplicate enquiry prevention:
// Same mobile + same service is strictly forbidden even under concurrent requests.
LeadSchema.index({ mobile: 1, serviceCode: 1 }, { unique: true, name: 'uniq_mobile_service' });
LeadSchema.index({ status: 1, createdAt: -1 }, { name: 'idx_status_created' });

export const Lead: Model<ILead> =
  mongoose.models.Lead || mongoose.model<ILead>('Lead', LeadSchema);
