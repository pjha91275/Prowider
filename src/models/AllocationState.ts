import mongoose, { Schema, type Model } from 'mongoose';

export interface IAllocationState {
  serviceCode: string;
  poolProviderCodes: string[];
  cursor: number;
  totalAllocations: number;
  lastAssignedPoolCodes: string[];
  updatedAt: Date;
}

const AllocationStateSchema = new Schema<IAllocationState>(
  {
    serviceCode: { type: String, required: true, unique: true, trim: true, lowercase: true },
    poolProviderCodes: { type: [String], required: true, default: [] },
    cursor: { type: Number, required: true, default: 0, min: 0 },
    totalAllocations: { type: Number, required: true, default: 0, min: 0 },
    lastAssignedPoolCodes: { type: [String], required: true, default: [] },
  },
  {
    collection: 'allocation_states',
    timestamps: { createdAt: false, updatedAt: true },
  }
);

export const AllocationState: Model<IAllocationState> =
  mongoose.models.AllocationState ||
  mongoose.model<IAllocationState>('AllocationState', AllocationStateSchema);
