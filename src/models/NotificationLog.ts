import mongoose, { Schema, type Model, type Types } from 'mongoose';

export type NotificationStatus = 'pending' | 'sent' | 'failed';

export interface INotificationLog {
  leadId: Types.ObjectId;
  assignmentId: Types.ObjectId;
  providerCode: string;
  providerName: string;
  channel: 'email';
  recipient: string;
  subject: string;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: Date | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationLogSchema = new Schema<INotificationLog>(
  {
    leadId: { type: Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'LeadAssignment', required: true },
    providerCode: { type: String, required: true, trim: true, lowercase: true, index: true },
    providerName: { type: String, required: true, trim: true },
    channel: { type: String, enum: ['email'], required: true, default: 'email' },
    recipient: { type: String, required: true, trim: true, lowercase: true },
    subject: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'sent', 'failed'],
      required: true,
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    lastError: { type: String, default: null },
    lastAttemptAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
  },
  {
    collection: 'notification_logs',
    timestamps: true,
  }
);

// Guarantees retrying notifications never creates duplicate logs per assignment.
NotificationLogSchema.index(
  { assignmentId: 1, channel: 1 },
  { unique: true, name: 'uniq_assignment_channel' }
);
NotificationLogSchema.index({ status: 1, updatedAt: -1 }, { name: 'idx_notif_status_updated' });

export const NotificationLog: Model<INotificationLog> =
  mongoose.models.NotificationLog ||
  mongoose.model<INotificationLog>('NotificationLog', NotificationLogSchema);
