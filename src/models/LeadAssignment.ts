import mongoose, { Schema, type Model, type Types } from 'mongoose';

export type AssignmentType = 'mandatory' | 'rotating';
export type AssignmentNotificationStatus = 'pending' | 'sent' | 'failed';

export interface ILeadAssignment {
  leadId: Types.ObjectId;
  providerCode: string;
  providerName: string;
  serviceCode: string;
  serviceName: string;
  assignmentType: AssignmentType;
  customerName: string;
  mobile: string;
  city: string;
  description: string;
  assignedAt: Date;
  notificationStatus: AssignmentNotificationStatus;
  createdAt: Date;
  updatedAt: Date;
}

const LeadAssignmentSchema = new Schema<ILeadAssignment>(
  {
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    providerCode: { type: String, required: true, trim: true, lowercase: true },
    providerName: { type: String, required: true, trim: true },
    serviceCode: { type: String, required: true, trim: true, lowercase: true },
    serviceName: { type: String, required: true, trim: true },
    assignmentType: {
      type: String,
      enum: ['mandatory', 'rotating'],
      required: true,
    },
    customerName: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    assignedAt: { type: Date, required: true, default: () => new Date() },
    notificationStatus: {
      type: String,
      enum: ['pending', 'sent', 'failed'],
      required: true,
      default: 'pending',
    },
  },
  {
    collection: 'lead_assignments',
    timestamps: true,
  }
);

// Guarantees no provider can ever receive the same lead twice.
LeadAssignmentSchema.index(
  { leadId: 1, providerCode: 1 },
  { unique: true, name: 'uniq_lead_provider' }
);
LeadAssignmentSchema.index(
  { providerCode: 1, serviceCode: 1, assignedAt: -1 },
  { name: 'idx_provider_service_assigned' }
);
LeadAssignmentSchema.index(
  { providerCode: 1, assignedAt: -1 },
  { name: 'idx_provider_assigned' }
);

export const LeadAssignment: Model<ILeadAssignment> =
  mongoose.models.LeadAssignment ||
  mongoose.model<ILeadAssignment>('LeadAssignment', LeadAssignmentSchema);
