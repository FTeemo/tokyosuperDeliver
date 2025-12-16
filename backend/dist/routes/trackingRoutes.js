"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const OrderTracking_1 = __importDefault(require("../models/OrderTracking"));
const index_1 = require("../index");
const Rider_1 = __importDefault(require("../models/Rider"));
const uuid_1 = require("uuid");
const jwt_1 = require("../utils/jwt");
const smsService_1 = require("../utils/smsService");
async function trackingRoutes(fastify) {
    const verifyAdminKitchen = async (request, reply) => {
        const authHeader = request.headers.authorization;
        if (!authHeader) {
            return reply.status(401).send({ error: '缺少认证信息' });
        }
        const token = authHeader.replace('Bearer ', '');
        const decoded = (0, jwt_1.verifyToken)(token);
        if (!decoded || !decoded.admin) {
            return reply.status(401).send({ error: '无效的管理员token' });
        }
        request.adminUser = decoded.username;
    };
    // B4. 启动订单追踪
    fastify.post('/api/v1/tracking/start', async (request, reply) => {
        try {
            const { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted, customerName } = request.body;
            // 生成唯一UUID
            const uuid = (0, uuid_1.v4)();
            // 创建订单追踪记录
            const orderTracking = new OrderTracking_1.default({
                uuid,
                orderId,
                recipientAddress,
                itemsSummary,
                orderTotal,
                isKitchenCompleted,
                customerName
            });
            await orderTracking.save();
            return { uuid };
        }
        catch (error) {
            console.error('启动订单追踪错误:', error);
            return reply.status(500).send({ error: '启动订单追踪失败' });
        }
    });
    // B9. 厨房完成：若不存在则创建已出餐订单（需管理员认证）
    fastify.post('/api/v1/status/kitchen-complete', { onRequest: verifyAdminKitchen }, async (request, reply) => {
        try {
            const { orderId, recipientAddress, itemsSummary, orderTotal, customerName, phone } = request.body;
            let order = await OrderTracking_1.default.findOne({ orderId });
            if (order) {
                if (!order.isKitchenCompleted) {
                    order.isKitchenCompleted = true;
                    if (phone)
                        order.phone = phone;
                    await order.save();
                }
            }
            else {
                if (!recipientAddress || !itemsSummary || typeof orderTotal !== 'number') {
                    return reply.status(400).send({ error: '缺少创建订单所需信息' });
                }
                const uuid = (0, uuid_1.v4)();
                order = new OrderTracking_1.default({
                    uuid,
                    orderId,
                    recipientAddress,
                    itemsSummary,
                    orderTotal,
                    isKitchenCompleted: true,
                    customerName,
                    phone
                });
                await order.save();
                try {
                    index_1.websocketService.notifyKitchenComplete(order);
                }
                catch (e) {
                    request.log.warn('WebSocket通知失败');
                }
            }
            if (order.phone) {
                try {
                    const result = await (0, smsService_1.sendMessage)({ phone: order.phone, messagestring: `Here is Tokyosuper, your order is packaged ready. Please wait for delivery. You can track your package at https://backend.nabitgao.com:8035?uuid=${order.uuid}&api_key=${process.env.API_KEY}` });
                    if (!result.success) {
                        request.log.warn('短信通知失败');
                        return { message: '短信通知失败', error: result.data, phone: order.phone, orderId: order.orderId };
                    }
                }
                catch (e) {
                    request.log.warn('短信通知失败');
                    return { message: '短信通知失败', error: e, phone: order.phone, orderId: order.orderId };
                }
            }
            return { message: '厨房完成状态更新成功', uuid: order.uuid, orderId: order.orderId };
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
