"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupWebSocketServer = setupWebSocketServer;
const ws_1 = require("ws");
const jwt_1 = require("../utils/jwt");
const Rider_1 = __importDefault(require("../models/Rider"));
const OrderTracking_1 = __importDefault(require("../models/OrderTracking"));
const OrderTracking_2 = require("../models/OrderTracking");
const http2_1 = __importDefault(require("http2"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
// 存储客户端连接的映射
// key: uuid, value: WebSocket连接集合
const locationSubscribers = new Map();
// 存储认证后的WebSocket连接及其对应的骑手ID
// key: WebSocket连接, value: 骑手ID
const authenticatedConnections = new Map();
// 存储未认证的WebSocket连接
const unauthenticatedConnections = new Set();
// 存储需要定时推送位置更新的订单UUID集合
const scheduledLocationUpdates = new Set();
// 存储订单聊天参与者
// key: orderId, value: WebSocket连接集合
const orderChatParticipants = new Map();
// API密钥（从环境变量获取）
const API_KEY = process.env.API_KEY;
function setupWebSocketServer(server) {
    const wss = new ws_1.WebSocketServer({ server });
    // 启动定时位置推送任务
    setInterval(async () => {
        for (const uuid of scheduledLocationUpdates) {
            try {
                // 通过数据库查询获取订单关联的骑手ID
                const order = await OrderTracking_1.default.findOne({ uuid: uuid });
                if (order && order.riderId) {
                    // 从数据库获取骑手位置
                    const rider = await Rider_1.default.findOne({ riderId: order.riderId });
                    if (rider && rider.currentLocation) {
                        const [longitude, latitude] = rider.currentLocation.coordinates;
                        broadcastLocationUpdate(uuid, latitude, longitude);
                    }
                }
            }
            catch (error) {
                console.error(`定时推送订单 ${uuid} 的位置信息时出错:`, error);
            }
        }
    }, 5000); // 每5秒推送一次位置更新
    wss.on('connection', (ws, request) => {
        console.log('新的WebSocket连接');
        // 将新连接添加到未认证连接集合中
        unauthenticatedConnections.add(ws);
        // 处理连接错误
        ws.on('error', (error) => {
            console.error('WebSocket错误:', error);
        });
        // 处理消息
        ws.on('message', async (data) => {
            try {
                const message = JSON.parse(data.toString());
                console.log(message);
                switch (message.type) {
                    case 'auth':
                        handleAuth(ws, message);
                        break;
                    case 'subscribe':
                        handleSubscribe(ws, message);
                        break;
                    case 'unsubscribe':
                        handleUnsubscribe(ws, message);
                        break;
                    case 'riderLocationUpdate':
                        handleRiderLocationUpdate(message);
                        break;
                    case 'chatMessage':
                        await handleChatMessage(ws, message);
                        break;
                    case 'fetchChatHistory':
                        await handleFetchChatHistory(ws, message);
                        break;
                    default:
                        ws.send(JSON.stringify({
                            type: 'error',
                            message: '未知的消息类型'
                        }));
                }
            }
            catch (error) {
                console.error('处理WebSocket消息错误:', error);
                ws.send(JSON.stringify({
                    type: 'error',
                    message: '消息格式错误'
                }));
            }
        });
        // 处理连接关闭
        ws.on('close', () => {
            handleDisconnect(ws);
        });
    });
    // 处理认证消息
    function handleAuth(ws, message) {
        // 检查API密钥认证
        if (message.apiKey) {
            if (message.apiKey === API_KEY) {
                // 对于API密钥认证，我们不需要关联特定骑手ID
                authenticatedConnections.set(ws, 'api_client');
                unauthenticatedConnections.delete(ws);
                ws.send(JSON.stringify({
                    type: 'authSuccess',
                    message: 'API密钥认证成功'
                }));
                return;
            }
            else {
                ws.send(JSON.stringify({
                    type: 'authError',
                    message: '无效的API密钥'
                }));
                return;
            }
        }
        // 保留JWT认证以向后兼容
        if (message.token) {
            const decoded = (0, jwt_1.verifyToken)(message.token);
            if (!decoded) {
                ws.send(JSON.stringify({
                    type: 'authError',
                    message: '无效的token'
                }));
                return;
            }
            // 记录认证后的连接
            // 可以是骑手ID或者通用客户端
            const clientId = decoded.riderId || 'external_client';
            authenticatedConnections.set(ws, clientId);
            unauthenticatedConnections.delete(ws);
            // 输出JWT payload信息供调试使用
            console.log('JWT Payload:', decoded);
            ws.send(JSON.stringify({
                type: 'authSuccess',
                message: 'JWT认证成功',
                payload: {
                    username: decoded.username,
                    iat: decoded.iat,
                    exp: decoded.exp
                }
            }));
            return;
        }
        // 如果既没有API密钥也没有JWT token
        ws.send(JSON.stringify({
            type: 'authError',
            message: '缺少认证信息'
        }));
    }
    // 处理订阅消息
    function handleSubscribe(ws, message) {
        // 检查连接是否有效（已认证或未认证连接都可以）
        if (!authenticatedConnections.has(ws) && !unauthenticatedConnections.has(ws)) {
            ws.send(JSON.stringify({
                type: 'error',
                message: '连接无效'
            }));
            return;
        }
        const { uuid } = message;
        // 初始化订阅列表
        if (!locationSubscribers.has(uuid)) {
            locationSubscribers.set(uuid, new Set());
        }
        // 添加订阅者
        locationSubscribers.get(uuid).add(ws);
        // 将订单添加到定时推送列表中
        scheduledLocationUpdates.add(uuid);
        console.log(`客户端订阅了订单 ${uuid} 的位置更新`);
        // 发送确认消息
        ws.send(JSON.stringify({
            type: 'subscribed',
            uuid
        }));
    }
    // 处理取消订阅消息
    function handleUnsubscribe(ws, message) {
        // 检查连接是否有效（已认证或未认证连接都可以）
        if (!authenticatedConnections.has(ws) && !unauthenticatedConnections.has(ws)) {
            ws.send(JSON.stringify({
                type: 'error',
                message: '连接无效'
            }));
            return;
        }
        const { uuid } = message;
        if (locationSubscribers.has(uuid)) {
            const subscribers = locationSubscribers.get(uuid);
            subscribers.delete(ws);
            // 如果没有订阅者了，清理映射
            if (subscribers.size === 0) {
                locationSubscribers.delete(uuid);
                // 如果没有订阅者了，从定时推送列表中移除
                scheduledLocationUpdates.delete(uuid);
            }
        }
        console.log(`客户端取消订阅了订单 ${uuid} 的位置更新`);
        // 发送确认消息
        ws.send(JSON.stringify({
            type: 'unsubscribed',
            uuid
        }));
    }
    // 处理骑手位置更新消息
    async function handleRiderLocationUpdate(message) {
        const { riderId, latitude, longitude } = message;
        console.log(riderId, latitude, longitude);
        try {
            // 更新骑手位置到数据库
            await Rider_1.default.updateOne({ riderId }, {
                $set: {
                    currentLocation: {
                        type: 'Point',
                        coordinates: [longitude, latitude]
                    },
                    locationUpdatedAt: new Date()
                }
            });
        }
        catch (error) {
            console.error('更新骑手位置时出错:', error);
        }
    }
    // 处理聊天消息
    async function handleChatMessage(ws, message) {
        // 检查连接是否已认证
        if (!authenticatedConnections.has(ws) && !unauthenticatedConnections.has(ws)) {
            ws.send(JSON.stringify({
                type: 'error',
                message: '连接无效'
            }));
            return;
        }
        const { orderId, message: chatText } = message;
        // 验证消息内容
        if (!orderId || !chatText || chatText.trim().length === 0) {
            ws.send(JSON.stringify({
                type: 'error',
                message: '消息内容不能为空'
            }));
            return;
        }
        // 确定发送者类型
        const clientId = authenticatedConnections.get(ws);
        const senderType = clientId && clientId !== 'api_client' && clientId !== 'external_client'
            ? 'rider'
            : 'customer';
        try {
            // 保存消息到数据库
            const chatMessage = new OrderTracking_2.ChatMessage({
                orderId: orderId,
                sender: senderType,
                message: chatText,
                timestamp: new Date(message.timestamp)
            });
            await chatMessage.save();
            // 初始化聊天参与者列表
            if (!orderChatParticipants.has(orderId)) {
                orderChatParticipants.set(orderId, new Set());
            }
            // 添加发送者到聊天参与者列表
            orderChatParticipants.get(orderId).add(ws);
            // 创建完整的聊天消息
            const fullChatMessage = {
                type: 'chatMessage',
                orderId: orderId,
                message: chatText,
                timestamp: message.timestamp
            };
            // 广播消息给所有该订单的聊天参与者
            const participants = orderChatParticipants.get(orderId);
            participants.forEach((participant) => {
                // 不要发送给消息发送者自己
                if (participant !== ws && participant.readyState === ws_1.WebSocket.OPEN) {
                    participant.send(JSON.stringify(fullChatMessage));
                }
            });
            // 回复发送者发送成功
            ws.send(JSON.stringify({
                type: 'messageSent',
                orderId: orderId,
                message: '消息发送成功'
            }));
        }
        catch (error) {
            console.error('处理聊天消息时出错:', error);
            ws.send(JSON.stringify({
                type: 'error',
                message: '发送消息失败'
            }));
        }
    }
    // 处理获取聊天历史消息
    async function handleFetchChatHistory(ws, message) {
        // 检查连接是否已认证
        if (!authenticatedConnections.has(ws) && !unauthenticatedConnections.has(ws)) {
            ws.send(JSON.stringify({
                type: 'error',
                message: '连接无效'
            }));
            return;
        }
        const { orderId } = message;
        if (!orderId) {
            ws.send(JSON.stringify({
                type: 'error',
                message: '订单ID不能为空'
            }));
            return;
        }
        try {
            // 从数据库获取聊天历史消息（最近20条）
            const chatHistory = await OrderTracking_2.ChatMessage.find({ orderId })
                .sort({ timestamp: -1 })
                .limit(20)
                .lean();
            // 初始化聊天参与者列表
            if (!orderChatParticipants.has(orderId)) {
                orderChatParticipants.set(orderId, new Set());
            }
            // 添加请求者到聊天参与者列表
            orderChatParticipants.get(orderId).add(ws);
            // 发送聊天历史消息
            ws.send(JSON.stringify({
                type: 'chatHistory',
                orderId: orderId,
                messages: chatHistory.reverse() // 按时间顺序排列
            }));
        }
        catch (error) {
            console.error('获取聊天历史时出错:', error);
            ws.send(JSON.stringify({
                type: 'error',
                message: '获取聊天历史失败'
            }));
        }
    }
    // 处理连接断开
    function handleDisconnect(ws) {
        console.log('WebSocket连接断开');
        // 清理认证信息
        authenticatedConnections.delete(ws);
        unauthenticatedConnections.delete(ws);
        // 从所有订阅列表中移除该连接
        locationSubscribers.forEach((subscribers, uuid) => {
            subscribers.delete(ws);
            // 如果没有订阅者了，清理映射
            if (subscribers.size === 0) {
                locationSubscribers.delete(uuid);
                // 如果没有订阅者了，从定时推送列表中移除
                scheduledLocationUpdates.delete(uuid);
            }
        });
        // 从所有聊天参与者列表中移除该连接
        orderChatParticipants.forEach((participants, orderId) => {
            participants.delete(ws);
            // 如果没有参与者了，清理映射
            if (participants.size === 0) {
                orderChatParticipants.delete(orderId);
            }
        });
    }
    // 广播位置更新
    function broadcastLocationUpdate(uuid, latitude, longitude) {
        if (!locationSubscribers.has(uuid)) {
            return;
        }
        const message = {
            type: 'locationUpdate',
            uuid,
            latitude,
            longitude,
            timestamp: Date.now()
        };
        const subscribers = locationSubscribers.get(uuid);
        subscribers.forEach((ws) => {
            if (ws.readyState === ws_1.WebSocket.OPEN) {
                ws.send(JSON.stringify(message));
            }
        });
    }
    // 更新骑手订单映射
    async function updateRiderOrders(riderId, uuid) {
        try {
            // 更新订单记录中的骑手ID
            await OrderTracking_1.default.updateOne({ uuid: uuid }, { $set: { riderId: riderId } });
            console.log(`订单 ${uuid} 已关联到骑手 ${riderId}`);
        }
        catch (error) {
            console.error(`更新订单 ${uuid} 的骑手ID时出错:`, error);
        }
    }
    // 当骑手位置更新时触发推送（已弃用，但保留以保持接口兼容性）
    // function onRiderLocationUpdate(riderId: string, latitude: number, longitude: number) {
    //   // 查找该骑手负责的所有订单
    //   if (!riderOrders.has(riderId)) {
    //     return;
    //   }
    //   const orderUuids = riderOrders.get(riderId)!;
    //   console.log(orderUuids)
    //   orderUuids.forEach((uuid) => {
    //     // 广播位置更新到所有订阅者
    //     broadcastLocationUpdate(uuid, latitude, longitude);
    //   });
    // }
    return {
        broadcastLocationUpdate,
        updateRiderOrders,
        notifyKitchenComplete: (order) => {
            const payload = {
                type: 'orderAvailable',
                order: {
                    uuid: order.uuid,
                    orderId: order.orderId,
                    recipientAddress: order.recipientAddress,
                    itemsSummary: order.itemsSummary,
                    orderTotal: order.orderTotal,
                    status: order.status,
                    isKitchenCompleted: order.isKitchenCompleted
                }
            };
            authenticatedConnections.forEach((clientId, ws) => {
                if (ws.readyState === ws_1.WebSocket.OPEN && clientId !== 'api_client' && clientId !== 'external_client') {
                    ws.send(JSON.stringify(payload));
                }
            });
            Rider_1.default.find({ status: 'available', deviceTokens: { $exists: true, $ne: [] } }).select('deviceTokens riderId').then(async (rows) => {
                const tokens = rows.flatMap((r) => r.deviceTokens || []);
                if (tokens.length > 0) {
                    await sendApns(tokens, '新订单可接', `订单 ${order.orderId}`, { type: 'orderAvailable', orderId: order.orderId, uuid: order.uuid });
                }
            });
        },
        notifyOrderStatus: (order) => {
            const payload = {
                type: 'orderStatusUpdate',
                order: {
                    uuid: order.uuid,
                    orderId: order.orderId,
                    status: order.status,
                    riderId: order.riderId
                }
            };
            authenticatedConnections.forEach((clientId, ws) => {
                if (ws.readyState === ws_1.WebSocket.OPEN && clientId !== 'api_client' && clientId !== 'external_client') {
                    ws.send(JSON.stringify(payload));
                }
            });
            if (order.riderId) {
                Rider_1.default.findOne({ riderId: order.riderId }).select('deviceTokens').then(async (r) => {
                    const tokens = r?.deviceTokens || [];
                    if (tokens.length > 0) {
                        await sendApns(tokens, '订单状态更新', `${order.status}`, { type: 'orderStatusUpdate', orderId: order.orderId, uuid: order.uuid });
                    }
                });
            }
        }
        // onRiderLocationUpdate
    };
}
async function sendApns(tokens, title, body, data) {
    const keyId = process.env.APNS_KEY_ID || '';
    const teamId = process.env.APNS_TEAM_ID || '';
    const bundleId = process.env.APNS_BUNDLE_ID || '';
    const privateKey = process.env.APNS_PRIVATE_KEY || '';
    const env = (process.env.APNS_ENV || 'sandbox').toLowerCase();
    if (!keyId || !teamId || !bundleId || !privateKey)
        return;
    const token = jsonwebtoken_1.default.sign({ iss: teamId, iat: Math.floor(Date.now() / 1000) }, privateKey, { algorithm: 'ES256', header: { alg: 'ES256', kid: keyId } });
    const host = env === 'production' ? 'api.push.apple.com' : 'api.sandbox.push.apple.com';
    const client = http2_1.default.connect(`https://${host}`);
    const payload = JSON.stringify({ aps: { alert: { title, body }, sound: 'default' }, data });
    await Promise.all(tokens.map(async (t) => {
        return new Promise((resolve) => {
            const req = client.request({ ':method': 'POST', ':path': `/3/device/${t}`, 'authorization': `bearer ${token}`, 'apns-topic': bundleId, 'apns-push-type': 'alert', 'content-type': 'application/json' });
            req.setEncoding('utf8');
            req.write(payload);
            req.end();
            req.on('response', () => resolve());
            req.on('error', () => resolve());
        });
    }));
    client.close();
}
