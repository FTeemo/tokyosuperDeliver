import mongoose, { Document, Schema } from 'mongoose';

// 订单跟踪接口
export interface IOrderTracking extends Document {
  uuid: string;
  orderId: string;
  riderId?: string;
  status: 'AwaitingPickup' | 'Delivering' | 'Delivered';
  isKitchenCompleted: boolean;
  kitchenCompletedAt?: Date;
  pickedUpAt?: Date;
  customerName?: string;
  phone?: string;
  deliveryMethod?: 'FaceToFace' | 'LeftAtPlace';
  recipientAddress: string;
  itemsSummary: string;
  orderTotal: number;
  createdAt: Date;
  updatedAt: Date;
  deliveredAt?: Date;
}

// 聊天消息接口
export interface IChatMessage extends Document {
  orderId: string;
  sender: 'customer' | 'rider';
  message: string;
  timestamp: Date;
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
  kitchenCompletedAt: {
    type: Date
  },
  pickedUpAt: {
    type: Date
  },
  customerName: {
    type: String
  },
  phone: {
    type: String
  },
  deliveryMethod: {
    type: String,
    enum: ['FaceToFace', 'LeftAtPlace']
  },
  recipientAddress: { 
    type: String, 
    required: true 
  },
  itemsSummary: { 
    type: String, 
  },
  orderTotal: { 
    type: Number, 
    required: true 
  },
  deliveredAt: {
    type: Date
  }
}, {
  timestamps: true
});

// 聊天消息Schema
const ChatMessageSchema: Schema = new Schema({
  orderId: { 
    type: String, 
    required: true, 
    index: true 
  },
  sender: { 
    type: String, 
    required: true, 
    enum: ['customer', 'rider'] 
  },
  message: { 
    type: String, 
    required: true 
  },
  timestamp: { 
    type: Date, 
    default: Date.now 
  }
}, {
  timestamps: true
});

// 索引优化
OrderTrackingSchema.index({ uuid: 1 });
OrderTrackingSchema.index({ orderId: 1 });
OrderTrackingSchema.index({ riderId: 1 });
OrderTrackingSchema.index({ status: 1 });

// 聊天消息索引
ChatMessageSchema.index({ orderId: 1, timestamp: -1 });

export default mongoose.model<IOrderTracking>('OrderTracking', OrderTrackingSchema);
export const ChatMessage = mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema);
