import mongoose, { Schema, type Model } from 'mongoose';

export interface ISystemState {
  key: string;
  version: number;
  lastEventType: string;
  lastEventAt: Date;
}

const SystemStateSchema = new Schema<ISystemState>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    version: { type: Number, required: true, default: 1 },
    lastEventType: { type: String, required: true, default: 'init' },
    lastEventAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'system_states',
    timestamps: false,
  }
);

export const SystemState: Model<ISystemState> =
  mongoose.models.SystemState ||
  mongoose.model<ISystemState>('SystemState', SystemStateSchema);
