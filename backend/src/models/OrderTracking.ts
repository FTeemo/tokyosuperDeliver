import mongoose, { Document, Schema } from 'mongoose';

// 订单跟踪接口
export interface IOrderTracking extends Document {
  uuid: string;
  orderId: string;
  riderId?: string;
  status: 'AwaitingPickup' | 'Delivering' | 'Delivered';
  isKitchenCompleted: boolean;
  recipientAddress: string;
  itemsSummary: string;
  orderTotal: number;
  createdAt: Date;
  updatedAt: Date;
}

// 订单跟踪Schema
const OrderTrackingSchema: Schema = new Schema({
  uuid: { 
    type: String, 
    required: true, 
    unique: true, 
    index: true 
  },
  orderId: { 
    type: String, 
    required: true, 
    index: true 
  },
  riderId: { 
    type: String, 
    ref: 'Rider' 
  },
  status: { 
    type: String, 
    required: true, 
    enum: ['AwaitingPickup', 'Delivering', 'Delivered'],
    default: 'AwaitingPickup'
  },
  isKitchenCompleted: { 
    type: Boolean, 
    required: true 
  },
  recipientAddress: { 
    type: String, 
    required: true 
  },
  itemsSummary: { 
    type: String, 
    required: true 
  },
  orderTotal: { 
    type: Number, 
    required: true 
  }
}, {
  timestamps: true
});

// 索引优化
OrderTrackingSchema.index({ uuid: 1 });
OrderTrackingSchema.index({ orderId: 1 });
OrderTrackingSchema.index({ riderId: 1 });
OrderTrackingSchema.index({ status: 1 });

export default mongoose.model<IOrderTracking>('OrderTracking', OrderTrackingSchema);