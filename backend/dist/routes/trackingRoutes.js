"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const OrderTracking_1 = __importDefault(require("../models/OrderTracking"));
const index_1 = require("../index");
const Rider_1 = __importDefault(require("../models/Rider"));
const uuid_1 = require("uuid");
async function trackingRoutes(fastify) {
    // B4. 启动订单追踪
    fastify.post('/api/v1/tracking/start', async (request, reply) => {
        try {
            const { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted } = request.body;
            // 生成唯一UUID
            const uuid = (0, uuid_1.v4)();
            // 创建订单追踪记录
            const orderTracking = new OrderTracking_1.default({
                uuid,
                orderId,
                recipientAddress,
                itemsSummary,
                orderTotal,
                isKitchenCompleted
            });
            await orderTracking.save();
            return { uuid };
        }
        catch (error) {
            console.error('启动订单追踪错误:', error);
            return reply.status(500).send({ error: '启动订单追踪失败' });
        }
    });
    // B9. 更新厨房完成状态
    fastify.post('/api/v1/status/kitchen-complete', async (request, reply) => {
        try {
            const { orderId } = request.body;
            // 更新订单状态
            const order = await OrderTracking_1.default.findOneAndUpdate({ orderId }, { isKitchenCompleted: true }, { new: true });
            if (!order) {
                return reply.status(404).send({ error: '订单未找到' });
            }
            // 通过WebSocket通知骑手端有新可接订单
            try {
                index_1.websocketService.notifyKitchenComplete(order);
            }
            catch (e) {
                request.log.warn('WebSocket通知失败');
            }
            return { message: '厨房完成状态更新成功' };
        }
        catch (error) {
            console.error('更新厨房完成状态错误:', error);
            return reply.status(500).send({ error: '更新厨房完成状态失败' });
        }
    });
    // B8. 获取订单和定位接口
    fastify.get('/api/v1/location/:uuid', async (request, reply) => {
        try {
            const { uuid } = request.params;
            // 步骤 1: 用 uuid 查 OrderTracking，获取 riderId 和订单信息
            const orderTracking = await OrderTracking_1.default.findOne({ uuid });
            if (!orderTracking) {
                return reply.status(404).send({ error: '订单未找到' });
            }
            // 如果订单还没有骑手接单，返回订单信息但不包含位置
            if (!orderTracking.riderId) {
                return {
                    uuid: orderTracking.uuid,
                    orderId: orderTracking.orderId,
                    status: orderTracking.status,
                    isKitchenCompleted: orderTracking.isKitchenCompleted,
                    recipientAddress: orderTracking.recipientAddress,
                    itemsSummary: orderTracking.itemsSummary,
                    orderTotal: orderTracking.orderTotal,
                    riderId: null,
                    currentLocation: null
                };
            }
            // 步骤 2: 用 riderId 查 Rider 表，获取 currentLocation
            const rider = await Rider_1.default.findOne({ riderId: orderTracking.riderId });
            if (!rider) {
                return reply.status(404).send({ error: '骑手未找到' });
            }
            // 步骤 3: 返回 currentLocation 和订单信息
            return {
                uuid: orderTracking.uuid,
                orderId: orderTracking.orderId,
                status: orderTracking.status,
                isKitchenCompleted: orderTracking.isKitchenCompleted,
                recipientAddress: orderTracking.recipientAddress,
                itemsSummary: orderTracking.itemsSummary,
                orderTotal: orderTracking.orderTotal,
                riderId: orderTracking.riderId,
                currentLocation: rider.currentLocation
            };
        }
        catch (error) {
            console.error('获取订单和定位错误:', error);
            return reply.status(500).send({ error: '获取订单和定位失败' });
        }
    });
}
exports.default = trackingRoutes;
