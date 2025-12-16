"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatMessage = void 0;
const mongoose_1 = __importStar(require("mongoose"));
// 订单跟踪Schema
const OrderTrackingSchema = new mongoose_1.Schema({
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
const ChatMessageSchema = new mongoose_1.Schema({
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
exports.default = mongoose_1.default.model('OrderTracking', OrderTrackingSchema);
exports.ChatMessage = mongoose_1.default.model('ChatMessage', ChatMessageSchema);
