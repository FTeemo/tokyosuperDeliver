import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcrypt';

// 骑手位置接口
export interface ILocation {
  type: 'Point';
  coordinates: [number, number]; // [longitude, latitude]
}

// 骑手接口
export interface IRider extends Document {
  riderId: string;
  name: string;
  password: string;
  status: string;
  currentLocation: ILocation;
  locationUpdatedAt?: Date;
  deviceToken?: string;
  deviceTokens?: string[];
  pushEnv?: 'development' | 'production';
  quickMessages?: string[];
  createdAt: Date;
  updatedAt: Date;
  comparePassword: (password: string) => Promise<boolean>;
}

// 骑手Schema
const RiderSchema: Schema = new Schema({
  riderId: { 
    type: String, 
    required: true, 
    unique: true 
  },
  name: { 
    type: String, 
    required: true 
  },
  password: {
    type: String,
    required: true
  },
  status: { 
    type: String, 
    required: true,
    default: 'available'
  },
  currentLocation: {
    type: {
      type: String,
      enum: ['Point'],
      required: true
    },
    coordinates: {
      type: [Number],
      index: '2dsphere',
      required: true
    }
  },
  locationUpdatedAt: {
    type: Date
  },
  deviceTokens: {
    type: [String],
    default: []
  },
  deviceToken: {
    type: String,
    default: null
  },
  pushEnv: {
    type: String,
    enum: ['development', 'production'],
    default: 'development'
  },
  quickMessages: {
    type: [String],
    default: []
  }
}, {
  timestamps: true
});

// 密码加密中间件
RiderSchema.pre<IRider>('save', async function(next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// 密码比较方法
RiderSchema.methods.comparePassword = function(password: string): Promise<boolean> {
  return bcrypt.compare(password, this.password);
};

export default mongoose.model<IRider>('Rider', RiderSchema);
