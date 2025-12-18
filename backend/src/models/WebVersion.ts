import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IWebVersion extends Document {
  _id: string;
  version: string;
  cdnBase?: string;
  zipUrl?: string;
  updatedAt: Date;
  updatedBy?: string;
}

const WebVersionSchema = new Schema<IWebVersion>({
  _id: { type: String, default: 'webVersion' },
  version: { type: String, required: true },
  cdnBase: { type: String, default: '' },
  zipUrl: { type: String, default: '' },
  updatedAt: { type: Date, default: () => new Date() },
  updatedBy: { type: String, default: '' }
});

const WebVersion: Model<IWebVersion> = mongoose.models.WebVersion || mongoose.model<IWebVersion>('WebVersion', WebVersionSchema);

export default WebVersion;
