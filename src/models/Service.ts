import mongoose, { Schema, type Model } from 'mongoose';

export interface IService {
  code: string;
  name: string;
  description: string;
  requiredProviders: number;
  mandatoryProviderCodes: string[];
  poolProviderCodes: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceSchema = new Schema<IService>(
  {
    code: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    requiredProviders: { type: Number, required: true, default: 3, min: 1 },
    mandatoryProviderCodes: { type: [String], required: true, default: [] },
    poolProviderCodes: { type: [String], required: true, default: [] },
    isActive: { type: Boolean, required: true, default: true },
  },
  {
    collection: 'services',
    timestamps: true,
  }
);

export const Service: Model<IService> =
  mongoose.models.Service || mongoose.model<IService>('Service', ServiceSchema);
