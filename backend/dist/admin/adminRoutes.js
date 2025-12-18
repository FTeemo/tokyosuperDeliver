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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const jwt_1 = require("../utils/jwt");
const uuid_1 = require("uuid");
const OrderTracking_1 = __importStar(require("../models/OrderTracking"));
const Rider_1 = __importDefault(require("../models/Rider"));
const index_1 = require("../index");
const path_1 = __importDefault(require("path"));
const WebVersion_1 = __importDefault(require("../models/WebVersion"));
const JWT_SECRET = process.env.JWT_SECRET || 'driver_location_secret_key';
const verifyAdmin = async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
        return reply.status(401).send({ error: '缺少认证信息' });
    }
    const token = authHeader.replace('Bearer ', '');
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        if (!decoded || !decoded.admin) {
            return reply.status(401).send({ error: '无效的管理员token' });
        }
        request.adminUser = decoded.username;
    }
    catch {
        return reply.status(401).send({ error: '无效的管理员token' });
    }
};
// 骑手认证：使用通用JWT校验，要求存在 riderId
const verifyRider = async (request, reply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
        return reply.status(401).send({ error: '缺少认证信息' });
    }
    const token = authHeader.replace('Bearer ', '');
    const decoded = (0, jwt_1.verifyToken)(token);
    if (!decoded || !decoded.riderId) {
        return reply.status(401).send({ error: '无效的骑手token' });
    }
    request.riderId = decoded.riderId;
};
async function adminRoutes(fastify) {
    const cleanStr = (s) => (typeof s === 'string' ? s.trim().replace(/^`+|`+$/g, '') : '');
    fastify.get('/api/v1/app/web-version', async (request, reply) => {
        try {
            const doc = await WebVersion_1.default.findById('webVersion');
            if (doc) {
                return { version: cleanStr(doc.version), cdnBase: cleanStr(doc.cdnBase || ''), zip: cleanStr(doc.zipUrl || '') };
            }
        }
        catch (e) {
            request.log.error(e);
        }
        return { version: cleanStr(process.env.WEB_VERSION || ''), cdnBase: cleanStr(process.env.WEB_CDN_BASE || ''), zip: cleanStr(process.env.WEB_ZIP_URL || '') };
    });
    fastify.post('/api/v1/admin/web-version', { onRequest: verifyAdmin }, async (request, reply) => {
        const raw = request.body || {};
        const version = cleanStr(raw.version);
        const zip = cleanStr(raw.zip || '');
        if (!version || typeof version !== 'string') {
            return reply.status(400).send({ error: '缺少版本号 version' });
        }
        const adminUser = request.adminUser || '';
        const updated = await WebVersion_1.default.findByIdAndUpdate('webVersion', { version, zipUrl: zip || undefined, updatedAt: new Date(), updatedBy: adminUser }, { upsert: true, new: true, setDefaultsOnInsert: true });
        request.log.info({ version: updated.version, zip: updated.zipUrl }, 'Web版本已更新');
        return { ok: true, version: cleanStr(updated.version), zip: cleanStr(updated.zipUrl) };
    });
    fastify.delete('/api/v1/admin/web-version', { onRequest: verifyAdmin }, async (request, reply) => {
        const r = await WebVersion_1.default.deleteOne({ _id: 'webVersion' });
        return { ok: true, deleted: r.deletedCount };
    });
    // 管理员登录
    fastify.post('/api/v1/admin/login', async (request, reply) => {
        const { username, password } = request.body;
        const envUser = process.env.ADMIN_USER;
        const envPass = process.env.ADMIN_PASS;
        const kitchenUser = process.env.KITCHEN_USER;
        const kitchenPass = process.env.KITCHEN_PASS;
        if (!envUser || !envPass) {
            return reply.status(500).send({ error: '管理员账户未配置' });
        }
        let valid = false;
        let role = 'admin';
        if (username === envUser && password === envPass) {
            valid = true;
        }
        else if (kitchenUser && username === kitchenUser && password === kitchenPass) {
            valid = true;
            role = 'kitchen';
        }
        if (!valid) {
            return reply.status(401).send({ error: '账号或密码错误' });
        }
        // 无论是admin还是kitchen，都给予admin权限以便通过verifyAdmin中间件
        // 可以在后续中间件中根据 role 细分权限
        const token = jsonwebtoken_1.default.sign({ admin: true, role, username }, JWT_SECRET, { expiresIn: '24h' });
        return { username, token, role };
    });
    // OCR Route (Server-side) using ppu-paddle-ocr
    // Initialize OCR service immediately (non-lazy)
    const { PaddleOcrService } = await Promise.resolve().then(() => __importStar(require('ppu-paddle-ocr')));
    // Use CPU only to avoid "Failed to load shared library" for CUDA on environments without GPU
    // Using RapidOCR Chinese V4 model from ModelScope and standard keys from PaddleOCR
    // Use local dictionary file to prevent network issues and ensure correct character mapping
    const dictPath = path_1.default.join(__dirname, 'ppocr_keys_v1.txt');
    // Verify dictionary content
    const fs = require('fs');
    try {
        const dictContent = fs.readFileSync(dictPath, 'utf-8');
        const dictLines = dictContent.split('\n');
        // Check specific indices for "0"
        // Note: 0-based index in array = Line Number - 1
        // If "0" is at Line 26, it should be at index 25.
    }
    catch (e) {
        fastify.log.error({ err: e }, 'Error reading dictionary');
    }
    const ocrService = new PaddleOcrService({
        model: {
            recognition: 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/onnx/PP-OCRv4/rec/ch_PP-OCRv4_rec_infer.onnx',
            charactersDictionary: dictPath
        },
        recognition: {
            // Set image height to 32 (standard for mobile models) or 48 (standard for v4 server).
            // If 48 produces garbled text, try 32.
            imageHeight: 32,
            charactersDictionary: [] // Will be populated by loadResource
        },
        session: {
            executionProviders: ['cpu']
        }
    });
    await ocrService.initialize();
    fastify.post('/api/v1/admin/ocr', { onRequest: verifyRider }, async (request, reply) => {
        const data = await request.file();
        if (!data) {
            return reply.status(400).send({ error: 'No image uploaded' });
        }
        const fs = require('fs');
        const path = require('path');
        const util = require('util');
        const pipeline = util.promisify(require('stream').pipeline);
        // Save uploaded file to temp path
        const tempFilePath = path.join(__dirname, `temp_${Date.now()}.jpg`);
        await pipeline(data.file, fs.createWriteStream(tempFilePath));
        try {
            // Read file into buffer
            const imageBuffer = await fs.promises.readFile(tempFilePath);
            // Convert Node Buffer to ArrayBuffer for ppu-paddle-ocr
            const arrayBuffer = imageBuffer.buffer.slice(imageBuffer.byteOffset, imageBuffer.byteOffset + imageBuffer.length);
            // Recognize
            const result = await ocrService.recognize(arrayBuffer);
            // Cleanup temp file
            fs.unlink(tempFilePath, (err) => { if (err)
                request.log.warn({ err }, 'Failed to delete temp file'); });
            return { text: result.text };
        }
        catch (err) {
            // Cleanup on error
            if (fs.existsSync(tempFilePath)) {
                fs.unlink(tempFilePath, () => { });
            }
            request.log.error(err);
            return reply.status(500).send({ error: 'OCR Service Error: ' + (err.message || String(err)) });
        }
    });
    // 获取统计数据
    fastify.get('/api/v1/admin/stats', { onRequest: verifyAdmin }, async (request, reply) => {
        const now = new Date();
        const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        // 1. 骑手最近7天订单统计
        const riderStats = await OrderTracking_1.default.aggregate([
            {
                $match: {
                    createdAt: { $gte: sevenDaysAgo },
                    riderId: { $exists: true, $ne: null }
                }
            },
            {
                $group: {
                    _id: '$riderId',
                    count: { $sum: 1 },
                    totalDuration: {
                        $sum: {
                            $cond: [
                                { $and: [{ $eq: ['$status', 'Delivered'] }, { $ifNull: ['$deliveredAt', false] }] },
                                { $subtract: ['$deliveredAt', '$createdAt'] },
                                0
                            ]
                        }
                    },
                    deliveredCount: {
                        $sum: {
                            $cond: [
                                { $and: [{ $eq: ['$status', 'Delivered'] }, { $ifNull: ['$deliveredAt', false] }] },
                                1,
                                0
                            ]
                        }
                    }
                }
            },
            {
                $project: {
                    count: 1,
                    deliveredCount: 1,
                    avgDuration: {
                        $cond: [
                            { $gt: ['$deliveredCount', 0] },
                            { $divide: ['$totalDuration', '$deliveredCount'] },
                            0
                        ]
                    }
                }
            },
            { $sort: { count: -1 } }
        ]);
        // 2. 商城出货统计 (最近7天)
        // 区分 wx- / web- / panda-
        const mallStats = await OrderTracking_1.default.aggregate([
            {
                $match: {
                    createdAt: { $gte: sevenDaysAgo }
                }
            },
            {
                $project: {
                    source: {
                        $switch: {
                            branches: [
                                { case: { $regexMatch: { input: '$orderId', regex: /^wx-/ } }, then: 'WeChat' },
                                { case: { $regexMatch: { input: '$orderId', regex: /^web-/ } }, then: 'Web' },
                                { case: { $regexMatch: { input: '$orderId', regex: /^panda-/ } }, then: 'Panda' }
                            ],
                            default: 'Other'
                        }
                    }
                }
            },
            {
                $group: {
                    _id: '$source',
                    count: { $sum: 1 }
                }
            }
        ]);
        // 计算总数以计算比例
        const totalOrders = mallStats.reduce((acc, curr) => acc + curr.count, 0);
        const mallData = mallStats.map(s => ({
            source: s._id,
            count: s.count,
            percentage: totalOrders > 0 ? ((s.count / totalOrders) * 100).toFixed(1) : 0
        }));
        return { riderStats, mallData, totalOrders };
    });
    fastify.get('/api/v1/admin/rider-locations', { onRequest: verifyAdmin }, async (request, reply) => {
        const riders = await Rider_1.default.find({})
            .select('riderId name status currentLocation locationUpdatedAt updatedAt')
            .lean();
        const result = (riders || [])
            .filter((r) => {
            const loc = r.currentLocation;
            if (!loc || !Array.isArray(loc.coordinates) || loc.coordinates.length !== 2)
                return false;
            const lon = loc.coordinates[0];
            const lat = loc.coordinates[1];
            if (typeof lon !== 'number' || typeof lat !== 'number')
                return false;
            if (lon === 0 && lat === 0)
                return false;
            return true;
        })
            .map((r) => {
            const loc = r.currentLocation;
            const lon = loc.coordinates[0];
            const lat = loc.coordinates[1];
            const updated = r.locationUpdatedAt || r.updatedAt || null;
            return {
                riderId: r.riderId,
                name: r.name,
                status: r.status,
                longitude: lon,
                latitude: lat,
                locationUpdatedAt: updated
            };
        });
        return { riders: result };
    });
    // 创建订单
    fastify.post('/api/v1/admin/order/create', { onRequest: verifyAdmin }, async (request, reply) => {
        const { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted, customerName } = request.body;
        let order = await OrderTracking_1.default.findOne({ orderId });
        if (order) {
            if (isKitchenCompleted && !order.isKitchenCompleted) {
                order.isKitchenCompleted = true;
                order.kitchenCompletedAt = new Date();
                if (customerName)
                    order.customerName = customerName;
                await order.save();
                try {
                    index_1.websocketService.notifyKitchenComplete(order);
                }
                catch { }
            }
        }
        else {
            const uuid = (0, uuid_1.v4)();
            order = new OrderTracking_1.default({
                uuid,
                orderId,
                recipientAddress,
                itemsSummary,
                orderTotal,
                isKitchenCompleted,
                kitchenCompletedAt: isKitchenCompleted ? new Date() : undefined,
                customerName
            });
            await order.save();
            if (isKitchenCompleted) {
                try {
                    index_1.websocketService.notifyKitchenComplete(order);
                }
                catch { }
            }
        }
        return { ok: true, uuid: order.uuid, orderId: order.orderId, isKitchenCompleted: order.isKitchenCompleted };
    });
    // 获取订单列表
    fastify.get('/api/v1/admin/orders', { onRequest: verifyAdmin }, async (request, reply) => {
        const { status, limit } = request.query || {};
        const q = {};
        if (status && status !== 'all')
            q.status = status;
        const lim = Math.max(1, Math.min(parseInt(limit || '20', 10), 200));
        const rows = await OrderTracking_1.default.aggregate([
            { $match: q },
            { $sort: { createdAt: -1 } },
            { $limit: lim },
            {
                $lookup: {
                    from: 'riders',
                    localField: 'riderId',
                    foreignField: 'riderId',
                    as: 'riderInfo'
                }
            },
            {
                $unwind: {
                    path: '$riderInfo',
                    preserveNullAndEmptyArrays: true
                }
            }
        ]);
        return rows.map((o) => ({
            uuid: o.uuid,
            orderId: o.orderId,
            status: o.status,
            isKitchenCompleted: o.isKitchenCompleted,
            recipientAddress: o.recipientAddress,
            customerName: o.customerName,
            orderTotal: o.orderTotal,
            riderId: o.riderId,
            riderName: o.riderInfo ? o.riderInfo.name : null,
            itemsSummary: o.itemsSummary,
            createdAt: o.createdAt,
            kitchenCompletedAt: o.kitchenCompletedAt,
            pickedUpAt: o.pickedUpAt,
            deliveredAt: o.deliveredAt,
            deliveryMethod: o.deliveryMethod
        }));
    });
    // 获取送达凭证（图片与留言）
    fastify.get('/api/v1/admin/order/:uuid/delivery-proof', { onRequest: verifyAdmin }, async (request, reply) => {
        try {
            const { uuid } = request.params;
            const order = await OrderTracking_1.default.findOne({ uuid });
            if (!order) {
                return reply.status(404).send({ error: '订单未找到' });
            }
            const method = order.deliveryMethod || null;
            let photo = null;
            let messageText = null;
            if (method === 'LeftAtPlace') {
                const keys = [order.orderId, order.uuid].filter(Boolean);
                const msgs = await OrderTracking_1.ChatMessage
                    .find({ orderId: { $in: keys }, sender: 'rider' })
                    .sort({ timestamp: -1 })
                    .limit(100)
                    .lean();
                for (const m of msgs) {
                    const s = String(m.message || '');
                    if (!photo && s.startsWith('data:image/')) {
                        photo = s;
                    }
                    else if (!messageText && !s.startsWith('data:image/')) {
                        messageText = s;
                    }
                    if (photo && messageText)
                        break;
                }
            }
            return { deliveryMethod: method, deliveredAt: order.deliveredAt || null, photo, message: messageText };
        }
        catch (e) {
            request.log.error(e);
            return reply.status(500).send({ error: '获取送达凭证失败' });
        }
    });
    // 获取外部商城订单链接
    fastify.post('/api/v1/admin/external-link', { onRequest: verifyAdmin }, async (request, reply) => {
        const { orderId } = request.body;
        if (!orderId || !orderId.startsWith('wx-')) {
            return reply.status(400).send({ error: '非微信商城订单' });
        }
        const mallUser = process.env.MALL_ADMIN_USER;
        const mallPass = process.env.MALL_ADMIN_PASSWORD;
        if (!mallUser || !mallPass) {
            return reply.status(500).send({ error: '商城管理员账户未配置 (.env)' });
        }
        try {
            // 1. 登录获取 Token
            // 使用 /adminapi/login/account 接口，添加 version: 1.6.6 头
            const loginRes = await fetch('https://tokyosuper.plusoneinfo.com/adminapi/login/account', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'version': '1.6.6'
                },
                body: JSON.stringify({ account: mallUser, password: mallPass, terminal: 1 })
            });
            const loginData = await loginRes.json();
            if (loginData.code !== 1 && loginData.code !== 200 && loginData.status !== 1) {
                console.error('Mall Login Failed:', loginData);
                return reply.status(401).send({ error: '商城登录失败: ' + (loginData.msg || loginData.message) });
            }
            const token = loginData.data?.token;
            if (!token) {
                return reply.status(401).send({ error: '无法获取商城Token' });
            }
            // 2. 调用列表接口查找订单
            const orderSn = orderId.split('wx-')[1];
            const listUrl = `https://tokyosuper.plusoneinfo.com/adminapi/order.order/lists?page_no=1&page_size=10&order_sn=${orderSn}`;
            const listRes = await fetch(listUrl, {
                method: 'GET',
                headers: {
                    'token': token,
                    'version': '1.6.6'
                }
            });
            const listData = await listRes.json();
            if (listData.code !== 1 && listData.code !== 200 && listData.status !== 1) {
                return reply.status(500).send({ error: '查询订单失败: ' + (listData.msg || listData.message) });
            }
            // 查找匹配的订单
            const list = listData.data?.lists || listData.data?.list || [];
            const targetOrder = list.find((o) => o.sn === orderSn);
            if (!targetOrder) {
                return reply.status(404).send({ error: '在商城后台未找到此订单' });
            }
            // 3. 返回跳转链接
            return {
                url: `https://tokyosuper.plusoneinfo.com/admin/order/order_detail?id=${targetOrder.id}`
            };
        }
        catch (error) {
            console.error('External Link Error:', error);
            return reply.status(500).send({ error: '请求商城接口出错: ' + error.message });
        }
    });
    // 现代化后台页面 HTML
    fastify.get('/admin', async (request, reply) => {
        const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TokyoSuper 配送管理后台</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css" rel="stylesheet">
  <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    body { font-family: 'Inter', sans-serif; background-color: #f3f4f6; }
    .sidebar-link { transition: all 0.3s; }
    .sidebar-link:hover, .sidebar-link.active { background-color: #374151; border-left: 4px solid #60A5FA; }
    .card { background: white; border-radius: 0.75rem; box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px 0 rgba(0, 0, 0, 0.06); }
  </style>
</head>
<body class="h-screen flex overflow-hidden">

  <!-- 侧边栏 -->
  <div id="sidebar" class="w-64 bg-gray-900 text-white flex-shrink-0 hidden md:flex flex-col md:static absolute inset-y-0 left-0 z-50 shadow-lg md:shadow-none transition-all">
    <div class="p-6 flex items-center justify-center border-b border-gray-800">
      <i class="fas fa-shipping-fast text-blue-400 text-2xl mr-3"></i>
      <h1 class="text-xl font-bold">TokyoSuper</h1>
    </div>
    <nav class="flex-1 mt-6">
      <a href="#" onclick="switchTab('dashboard')" id="nav-dashboard" class="sidebar-link active flex items-center py-3 px-6 text-gray-300">
        <i class="fas fa-chart-pie w-6"></i> <span class="ml-2">数据概览</span>
      </a>
      <a href="#" onclick="switchTab('orders')" id="nav-orders" class="sidebar-link flex items-center py-3 px-6 text-gray-300">
        <i class="fas fa-list-alt w-6"></i> <span class="ml-2">订单管理</span>
      </a>
      <a href="#" onclick="switchTab('riders')" id="nav-riders" class="sidebar-link flex items-center py-3 px-6 text-gray-300">
        <i class="fas fa-motorcycle w-6"></i> <span class="ml-2">骑手注册</span>
      </a>
      <a href="#" onclick="switchTab('webupdate')" id="nav-webupdate" class="sidebar-link flex items-center py-3 px-6 text-gray-300">
        <i class="fas fa-cloud-upload-alt w-6"></i> <span class="ml-2">骑手app热更新</span>
      </a>
    </nav>
    <div class="p-4 border-t border-gray-800">
      <button onclick="logout()" class="w-full py-2 px-4 bg-red-600 hover:bg-red-700 rounded text-sm transition">退出登录</button>
    </div>
  </div>

  <!-- 主内容区 -->
  <div class="flex-1 flex flex-col overflow-hidden">
    <!-- 顶部导航 (移动端菜单 & 用户信息) -->
    <header class="bg-white shadow-sm z-10 h-16 flex items-center justify-between px-6">
      <div class="md:hidden">
        <button onclick="toggleSidebar()" class="text-gray-500 focus:outline-none">
          <i class="fas fa-bars text-xl"></i>
        </button>
      </div>
      <div class="flex items-center ml-auto">
        <span class="text-gray-600 mr-2 text-sm">管理员</span>
        <div class="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
          <i class="fas fa-user"></i>
        </div>
      </div>
    </header>

    <!-- 登录遮罩 -->
    <div id="loginModal" class="fixed inset-0 bg-gray-900 bg-opacity-90 z-50 flex items-center justify-center" style="display: flex;">
      <div class="bg-white rounded-lg shadow-xl p-8 w-full max-w-md">
        <div class="text-center mb-6">
          <i class="fas fa-lock text-blue-500 text-4xl mb-4"></i>
          <h2 class="text-2xl font-bold text-gray-800">后台登录</h2>
        </div>
        <div class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">用户名</label>
            <input id="adminUser" type="text" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none" value="admin">
          </div>
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">密码</label>
            <input id="adminPass" type="password" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
          </div>
          <button onclick="adminLogin()" class="w-full bg-blue-600 text-white py-2 rounded-lg hover:bg-blue-700 transition font-semibold">登 录</button>
          <p id="loginError" class="text-red-500 text-sm text-center hidden"></p>
        </div>
      </div>
    </div>

    <!-- 内容滚动区 -->
    <main class="flex-1 overflow-x-hidden overflow-y-auto bg-gray-50 p-6" id="mainContent" style="display: none;">
      
      <!-- 1. 数据概览面板 -->
      <div id="view-dashboard" class="view-section">
        <h2 class="text-2xl font-bold text-gray-800 mb-6">数据统计 <span class="text-sm font-normal text-gray-500 ml-2">(最近7天)</span></h2>
        
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <!-- 骑手统计 -->
          <div class="card p-6">
            <h3 class="text-lg font-semibold text-gray-700 mb-4 border-b pb-2">🏆 骑手配送排行榜 (周)</h3>
            <div class="overflow-x-auto">
              <table class="min-w-full">
                <thead>
                  <tr class="text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    <th class="px-4 py-2">排名</th>
                    <th class="px-4 py-2">骑手ID</th>
                    <th class="px-4 py-2 text-right">订单数</th>
                    <th class="px-4 py-2 text-right">平均耗时</th>
                  </tr>
                </thead>
                <tbody id="riderStatsBody" class="divide-y divide-gray-100">
                  <!-- 动态插入 -->
                </tbody>
              </table>
            </div>
          </div>

          <!-- 订单来源统计 -->
          <div class="card p-6 flex flex-col items-center">
            <h3 class="text-lg font-semibold text-gray-700 mb-4 w-full border-b pb-2">📊 订单来源占比 (周)</h3>
            <div class="w-64 h-64">
              <canvas id="mallChart"></canvas>
            </div>
            <div id="mallLegend" class="mt-4 w-full space-y-2">
              <!-- 动态插入文字详情 -->
            </div>
          </div>
        </div>
        <div class="card p-6 mb-8">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-lg font-semibold text-gray-700">🚴‍♂️ 骑手位置</h3>
            <div class="text-xs text-gray-500">最后位置更新时间: <span id="riderMapLastUpdated">-</span></div>
          </div>
          <div id="riderCards" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"></div>
        </div>
      </div>

      <!-- 2. 订单管理面板 -->
      <div id="view-orders" class="view-section hidden">
        <div class="flex justify-between items-center mb-6">
          <h2 class="text-2xl font-bold text-gray-800">订单管理</h2>
          <button onclick="openCreateOrderModal()" class="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-lg shadow flex items-center">
            <i class="fas fa-plus mr-2"></i> 创建新订单
          </button>
        </div>

        <!-- 过滤器 -->
        <div class="card p-4 mb-6 flex flex-wrap gap-4 items-end">
          <div>
            <label class="block text-xs font-medium text-gray-500 mb-1">状态筛选</label>
            <select id="statusFilter" class="px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:border-blue-500">
              <option value="all">全部状态</option>
              <option value="AwaitingPickup">待取餐 (AwaitingPickup)</option>
              <option value="Delivering">配送中 (Delivering)</option>
              <option value="Delivered">已送达 (Delivered)</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-medium text-gray-500 mb-1">显示条数</label>
            <input id="limitFilter" type="number" value="20" class="px-3 py-2 border border-gray-300 rounded-md text-sm w-24 focus:outline-none focus:border-blue-500">
          </div>
          <button onclick="loadOrders()" class="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-md text-sm">查询</button>
        </div>

        <!-- 订单列表 -->
        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-gray-200">
              <thead class="bg-gray-50">
                <tr>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">订单号 / UUID</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">客户 / 地址</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">状态 / 骑手</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">金额</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">出餐时间</th>
                  <th class="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">操作</th>
                </tr>
              </thead>
              <tbody id="ordersTableBody" class="bg-white divide-y divide-gray-200">
                <!-- 动态插入 -->
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 3. 骑手注册面板 -->
      <div id="view-riders" class="view-section hidden">
        <h2 class="text-2xl font-bold text-gray-800 mb-6">注册新骑手</h2>
        <div class="card max-w-lg p-8 mx-auto">
          <div class="space-y-5">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">骑手 ID (登录账号)</label>
              <div class="relative">
                <span class="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-500"><i class="fas fa-id-card"></i></span>
                <input id="riderId" type="text" placeholder="例如: RIDER_001" class="pl-10 w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
              </div>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">骑手姓名</label>
              <div class="relative">
                <span class="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-500"><i class="fas fa-user"></i></span>
                <input id="riderName" type="text" placeholder="真实姓名" class="pl-10 w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
              </div>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">登录密码</label>
              <div class="relative">
                <span class="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-500"><i class="fas fa-key"></i></span>
                <input id="riderPass" type="password" placeholder="设置密码" class="pl-10 w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
              </div>
            </div>
            <button onclick="registerRider()" class="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-lg shadow transition font-semibold">注册骑手</button>
            <div id="riderRegisterResp" class="text-center text-sm mt-2"></div>
          </div>
        </div>
      </div>

      <!-- 4. 前端热更新面板 -->
      <div id="view-webupdate" class="view-section hidden">
        <h2 class="text-2xl font-bold text-gray-800 mb-6">前端热更新配置</h2>
        <div class="card max-w-2xl p-6">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">当前版本 / ZIP</label>
              <div id="currentWebVersion" class="text-sm text-gray-600">版本: -，ZIP: -</div>
            </div>
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">新版本号</label>
              <input id="webVersionInput" type="text" placeholder="例如: 2025.12.16-01" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
            </div>
            
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">ZIP 包地址</label>
              <input id="webZipInput" type="text" placeholder="例如: https://your-backend/app/web-2025.12.17-001.zip" class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none">
              <p class="text-xs text-gray-400 mt-1">用于原生 OTA 更新，需可直接下载。</p>
            </div>
            <div class="flex gap-3">
              <button onclick="loadWebUpdate()" class="bg-gray-200 hover:bg-gray-300 text-gray-800 px-4 py-2 rounded">刷新当前</button>
              <button onclick="updateWebVersion()" class="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded">更新版本</button>
            </div>
            <div id="webUpdateMsg" class="text-sm mt-2"></div>
          </div>
        </div>
      </div>

    </main>
  </div>

  <!-- 创建订单 Modal -->
  <div id="createOrderModal" class="fixed inset-0 bg-black bg-opacity-50 z-40 hidden flex items-center justify-center">
    <div class="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 m-4">
      <div class="flex justify-between items-center mb-4 border-b pb-2">
        <h3 class="text-xl font-bold text-gray-800">创建新订单</h3>
        <button onclick="closeCreateOrderModal()" class="text-gray-500 hover:text-gray-700"><i class="fas fa-times"></i></button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">订单号</label>
          <input id="newOrderId" placeholder="例如: wx-20231001-01" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
          <p class="text-xs text-gray-400 mt-1">前缀 web- 或 wx- 用于区分来源</p>
        </div>
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">客户姓名</label>
          <input id="newCustomerName" placeholder="客户姓名" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
        </div>
      <div class="md:col-span-2">
        <label class="block text-sm font-medium text-gray-700 mb-1">收件地址</label>
        <input id="newRecipientAddress" placeholder="详细地址" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
      </div>
      <div>
        <label class="block text-sm font-medium text-gray-700 mb-1">门牌号</label>
        <input id="newDoorNo" placeholder="例如: 8" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
      </div>
      <div>
        <label class="block text-sm font-medium text-gray-700 mb-1">邮编</label>
        <input id="newPostalCode" placeholder="例如: 2020" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
      </div>
        <div class="md:col-span-2">
          <label class="block text-sm font-medium text-gray-700 mb-1">菜品摘要</label>
          <input id="newItemsSummary" placeholder="例如: 1份寿司拼盘, 2份味增汤" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
        </div>
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">订单总额</label>
          <input id="newOrderTotal" type="number" placeholder="1000" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
        </div>
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">厨房状态</label>
          <select id="newIsKitchenCompleted" class="w-full px-3 py-2 border border-gray-300 rounded focus:outline-none focus:border-blue-500">
            <option value="false">制作中 (False)</option>
            <option value="true">已出餐 (True)</option>
          </select>
        </div>
      </div>
      <div class="mt-6 flex justify-end space-x-3">
        <button onclick="closeCreateOrderModal()" class="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded">取消</button>
        <button onclick="createOrder()" class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 shadow">确认创建</button>
      </div>
    </div>
  </div>

  <!-- 订单详情 Modal -->
  <div id="orderDetailsModal" class="fixed inset-0 bg-black bg-opacity-50 z-50 hidden flex items-center justify-center">
    <div class="bg-white rounded-lg shadow-xl w-full max-w-3xl p-6 m-4 relative max-h-screen overflow-y-auto">
      <button onclick="closeOrderDetailsModal()" class="absolute top-4 right-4 text-gray-500 hover:text-gray-700">
        <i class="fas fa-times text-xl"></i>
      </button>
      
      <div class="mb-6 border-b pb-4">
        <div class="flex items-center gap-3 mb-2">
          <h3 class="text-2xl font-bold text-gray-800" id="detailOrderId"></h3>
          <span id="detailStatusBadge"></span>
        </div>
        <p class="text-sm text-gray-500" id="detailUuid"></p>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <!-- 左侧：基本信息 -->
        <div class="space-y-4">
          <div class="bg-gray-50 p-4 rounded-lg">
            <h4 class="font-semibold text-gray-700 mb-3 border-b pb-2">客户信息</h4>
            <div class="space-y-2 text-sm">
              <div class="flex"><span class="text-gray-500 w-20">姓名:</span> <span class="font-medium" id="detailCustomerName"></span></div>
              <div class="flex"><span class="text-gray-500 w-20">地址:</span> <span class="font-medium break-all" id="detailAddress"></span></div>
            </div>
          </div>

          <div class="bg-gray-50 p-4 rounded-lg">
            <h4 class="font-semibold text-gray-700 mb-3 border-b pb-2">订单内容</h4>
            <div class="space-y-2 text-sm">
              <div class="flex"><span class="text-gray-500 w-20">摘要:</span> <span class="font-medium" id="detailItems"></span></div>
              <div class="flex"><span class="text-gray-500 w-20">总额:</span> <span class="font-bold text-lg text-red-600" id="detailTotal"></span></div>
            </div>
          </div>

          <div class="bg-gray-50 p-4 rounded-lg">
            <h4 class="font-semibold text-gray-700 mb-3 border-b pb-2">送达信息</h4>
            <div class="space-y-2 text-sm">
              <div class="flex"><span class="text-gray-500 w-20">方式:</span> <span class="font-medium" id="detailDeliveryMethod">-</span></div>
              <div id="detailDeliveryPhotoWrap" class="mt-2 hidden">
                <img id="detailDeliveryPhoto" alt="送达照片" class="w-full rounded-lg border border-blue-300" />
              </div>
              <div id="detailDeliveryMessageWrap" class="mt-2 hidden">
                <div id="detailDeliveryMessage" class="text-sm p-2 border border-blue-300 rounded"></div>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧：时间线与骑手 -->
        <div class="space-y-4">
          <div class="bg-gray-50 p-4 rounded-lg">
            <h4 class="font-semibold text-gray-700 mb-3 border-b pb-2">配送时间线</h4>
            <div class="relative pl-4 border-l-2 border-gray-200 space-y-6 my-2">
              <!-- 创建/厨房时间 -->
              <div class="relative">
                <div class="absolute -left-[21px] bg-blue-500 h-3 w-3 rounded-full border-2 border-white"></div>
                <p class="text-xs text-gray-500">出餐时间</p>
                <p class="font-medium text-sm" id="detailTimeCreated"></p>
              </div>
              <!-- 接单时间 -->
              <div class="relative">
                <div class="absolute -left-[21px] bg-yellow-500 h-3 w-3 rounded-full border-2 border-white"></div>
                <p class="text-xs text-gray-500">骑手接单时间</p>
                <p class="font-medium text-sm" id="detailTimePickup"></p>
              </div>
              <!-- 送达时间 -->
              <div class="relative">
                <div class="absolute -left-[21px] bg-green-500 h-3 w-3 rounded-full border-2 border-white"></div>
                <p class="text-xs text-gray-500">送达时间</p>
                <p class="font-medium text-sm" id="detailTimeDelivered"></p>
                <p class="text-xs text-blue-600 mt-1 font-bold" id="detailDuration"></p>
              </div>
            </div>
          </div>

          <div class="bg-gray-50 p-4 rounded-lg">
            <h4 class="font-semibold text-gray-700 mb-3 border-b pb-2">骑手信息</h4>
            <div class="space-y-2 text-sm">
              <div class="flex"><span class="text-gray-500 w-20">骑手ID:</span> <span class="font-medium" id="detailRiderId"></span></div>
              <div class="flex"><span class="text-gray-500 w-20">姓名:</span> <span class="font-medium" id="detailRiderName"></span></div>
            </div>
          </div>
        </div>
      </div>
      
      <div class="flex justify-end gap-3">
        <button id="btnExternalMall" onclick="openExternalMall()" class="bg-indigo-500 hover:bg-indigo-600 text-white px-6 py-2 rounded-lg transition hidden flex items-center">
          <i class="fas fa-external-link-alt mr-2"></i> 商城后台
        </button>
        <button onclick="closeOrderDetailsModal()" class="bg-gray-200 hover:bg-gray-300 text-gray-800 px-6 py-2 rounded-lg transition">关闭</button>
      </div>
    </div>
  </div>

  <script>
    let adminToken = localStorage.getItem('adminToken') || '';
    let chartInstance = null;
    let riderMap = null;
    let riderMapLayer = null;

    // 初始化检查登录
    if (adminToken) {
      document.getElementById('loginModal').style.display = 'none';
      document.getElementById('mainContent').style.display = 'block';
      loadDashboard();
    }

    function formatDuration(ms) {
      if (!ms) return '-';
      const minutes = Math.floor(ms / 60000);
      const seconds = Math.floor((ms % 60000) / 1000);
      return \`\${minutes}分\${seconds}秒\`;
    }

    // ---------------- API 工具函数 ----------------
    async function request(url, method = 'GET', data = null) {
      const headers = { 'Content-Type': 'application/json' };
      if (adminToken) headers['Authorization'] = 'Bearer ' + adminToken;
      
      const config = { method, headers };
      if (data) config.body = JSON.stringify(data);

      const res = await fetch(url, config);
      if (res.status === 401) {
        logout();
        throw new Error('未授权');
      }
      return res.json();
    }

    // ---------------- 业务逻辑 ----------------

    async function adminLogin() {
      const username = document.getElementById('adminUser').value;
      const password = document.getElementById('adminPass').value;
      const errEl = document.getElementById('loginError');
      
      try {
        const res = await fetch('/api/v1/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        
        if (res.ok && data.token) {
          adminToken = data.token;
          localStorage.setItem('adminToken', adminToken);
          document.getElementById('loginModal').style.display = 'none';
          document.getElementById('mainContent').style.display = 'block';
          loadDashboard();
        } else {
          errEl.textContent = data.error || '登录失败';
          errEl.classList.remove('hidden');
        }
      } catch (e) {
        errEl.textContent = '网络错误';
        errEl.classList.remove('hidden');
      }
    }

    function logout() {
      adminToken = '';
      localStorage.removeItem('adminToken');
      location.reload();
    }

    function switchTab(tab) {
      document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
      document.getElementById('view-' + tab).classList.remove('hidden');
      
      document.querySelectorAll('.sidebar-link').forEach(el => el.classList.remove('active'));
      document.getElementById('nav-' + tab).classList.add('active');

      if (tab === 'dashboard') loadDashboard();
      if (tab === 'orders') loadOrders();
      if (tab === 'webupdate') loadWebUpdate();

      if (window.innerWidth < 768) {
        const s = document.getElementById('sidebar');
        if (!s.classList.contains('hidden')) {
          s.classList.add('hidden');
          s.classList.remove('flex');
        }
      }
    }

    // 加载仪表盘数据
    async function loadDashboard() {
      try {
        const data = await request('/api/v1/admin/stats');
        
        // 渲染骑手榜单
        const tbody = document.getElementById('riderStatsBody');
        tbody.innerHTML = data.riderStats.map((r, idx) => \`
          <tr class="hover:bg-gray-50">
            <td class="px-4 py-2 text-gray-500">#\${idx + 1}</td>
            <td class="px-4 py-2 font-medium text-gray-800">\${r._id}</td>
            <td class="px-4 py-2 text-right font-bold text-blue-600">\${r.count}</td>
            <td class="px-4 py-2 text-right text-gray-600">\${formatDuration(r.avgDuration)}</td>
          </tr>
        \`).join('');

        // 渲染图表
        renderChart(data.mallData);
        
        // 渲染图表图例文字
        const legend = document.getElementById('mallLegend');
        legend.innerHTML = data.mallData.map(m => \`
          <div class="flex justify-between items-center text-sm">\n
            <span class="font-medium text-gray-600">\${m.source === 'WeChat' ? '微信小程序' : m.source === 'Web' ? 'Web商城' : m.source === 'Panda' ? '熊猫外卖' : '其他'}<\/span>\n
            <span class="text-gray-800 font-bold">\${m.count} 单 (\${m.percentage}%)<\/span>\n
          <\/div>
        \`).join('');

        loadRiderLocations();

      } catch (e) {
        console.error(e);
      }
    }

    function renderChart(mallData) {
      const ctx = document.getElementById('mallChart').getContext('2d');
      if (chartInstance) chartInstance.destroy();
      
      const labels = mallData.map(d => d.source === 'WeChat' ? '微信' : d.source === 'Web' ? 'Web' : d.source === 'Panda' ? '熊猫外卖' : '其他');
      const data = mallData.map(d => d.count);
      const colorMap = { WeChat: '#10B981', Web: '#3B82F6', Panda: '#EC4899', Other: '#9CA3AF' };
      const colors = mallData.map(d => colorMap[d.source] || '#9CA3AF');

      chartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: labels,
          datasets: [{
            data: data,
            backgroundColor: colors,
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false }
          }
        }
      });
    }

    function initSingleMap(elId, lat, lon, name, riderId, status) {
      const el = document.getElementById(elId);
      if (!el) return;
      const map = L.map(el).setView([lat, lon], 14);
      const tile = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { 
        maxZoom: 19, 
        attribution: '&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors' 
      }).addTo(map);
      const marker = L.marker([lat, lon]).addTo(map);
      marker.bindPopup('<div class="text-sm font-medium">' + (name || riderId) + '</div>' +
        '<div class="text-xs text-gray-500">ID: ' + riderId + '</div>' +
        '<div class="text-xs text-gray-500">状态: ' + (status || '-') + '</div>');
      map.whenReady(() => { map.invalidateSize(); });
      tile.on('load', () => { map.invalidateSize(); });
      requestAnimationFrame(() => map.invalidateSize());
      setTimeout(() => map.invalidateSize(), 100);
    }

    async function loadRiderLocations() {
      try {
        const res = await request('/api/v1/admin/rider-locations');
        const riders = Array.isArray(res.riders) ? res.riders : [];
        const container = document.getElementById('riderCards');
        if (!container) return;
        if (riders.length === 0) {
          container.innerHTML = '<div class="card p-6"><div class="text-sm text-gray-500">暂无位置数据</div></div>';
          return;
        }
        function sid(s) { return String(s || '').replace(/[^a-zA-Z0-9_-]/g, ''); }
        container.innerHTML = riders.map(r => {
          const t = r.locationUpdatedAt ? new Date(r.locationUpdatedAt) : null;
          const mapId = 'rmap_' + sid(r.riderId);
          return '<div class="card p-6">' +
            '<div class="flex items-center justify-between mb-2">' +
            '<div class="font-semibold text-gray-700">' + (r.name || r.riderId) + '</div>' +
            '<div class="text-xs text-gray-500">' + (t ? t.toLocaleString() : '-') + '</div>' +
            '</div>' +
            '<div id="' + mapId + '" class="w-full h-56 rounded-lg border border-gray-200"></div>' +
            '<div class="mt-2 text-xs text-gray-500">ID: ' + r.riderId + '，状态: ' + (r.status || '-') + '</div>' +
          '</div>';
        }).join('');
        requestAnimationFrame(() => {
          riders.forEach(r => {
            if (typeof r.latitude === 'number' && typeof r.longitude === 'number') {
              const mapId = 'rmap_' + sid(r.riderId);
              setTimeout(() => initSingleMap(mapId, r.latitude, r.longitude, r.name, r.riderId, r.status), 0);
            }
          });
        });
      } catch (e) {
        console.error(e);
      }
    }
    // 前端热更新：加载当前版本
    async function loadWebUpdate() {
      try {
        const data = await request('/api/v1/app/web-version','GET');
        const verEl = document.getElementById('currentWebVersion');
        verEl.textContent = '版本: ' + (data.version || '-') + '，ZIP: ' + (data.zip || '-') ;
        document.getElementById('webVersionInput').value = data.version || '';
        const zipInput = document.getElementById('webZipInput');
        if (zipInput) zipInput.value = data.zip || '';
      } catch (e) {
        document.getElementById('currentWebVersion').textContent = '获取失败';
      }
    }

    // 前端热更新：提交更新
    async function updateWebVersion() {
      const version = (document.getElementById('webVersionInput').value || '').trim();
      const zip = (document.getElementById('webZipInput').value || '').trim();
      const msgEl = document.getElementById('webUpdateMsg');
      if (!version) {
        msgEl.innerHTML = '<span class="text-red-600">版本号不能为空</span>';
        return;
      }
      msgEl.innerHTML = '<span class="text-gray-600">提交中...</span>';
      try {
        const res = await request('/api/v1/admin/web-version', 'POST', { version, zip });
        msgEl.innerHTML = '<span class="text-green-600">已更新：版本 ' + (res.version || '-') + '，ZIP ' + (res.zip || '-') + '</span>';
        document.getElementById('currentWebVersion').textContent = '版本: ' + (res.version || '-') + '，ZIP: ' + (res.zip || '-') ;
      } catch (e) {
        msgEl.innerHTML = '<span class="text-red-600">更新失败</span>';
      }
    }

    // 加载订单
    async function loadOrders() {
      const status = document.getElementById('statusFilter').value;
      const limit = document.getElementById('limitFilter').value;
      const q = new URLSearchParams();
      if (status && status !== 'all') q.append('status', status);
      q.append('limit', limit);

      try {
        const orders = await request('/api/v1/admin/orders?' + q.toString());
        window.ordersData = orders; // 保存数据供详情页使用
        const tbody = document.getElementById('ordersTableBody');
        
        const statusMap = {
          'AwaitingPickup': '<span class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-yellow-100 text-yellow-800">待取餐</span>',
          'Delivering': '<span class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800">配送中</span>',
          'Delivered': '<span class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">已送达</span>'
        };

        tbody.innerHTML = orders.map(o => \`
          <tr class="hover:bg-gray-50 transition">
            <td class="px-6 py-4 whitespace-nowrap">
              <div class="text-sm font-medium text-gray-900">\${o.orderId}</div>
              <div class="text-xs text-gray-500">\${o.uuid.substring(0,8)}...</div>
            </td>
            <td class="px-6 py-4">
              <div class="text-sm text-gray-900">\${o.customerName || '-'}</div>
              <div class="text-xs text-gray-500 truncate max-w-xs" title="\${o.recipientAddress}">\${o.recipientAddress}</div>
            </td>
            <td class="px-6 py-4 whitespace-nowrap">
              <div class="flex flex-col space-y-1">
                <div>\${statusMap[o.status] || o.status}</div>
                <div class="text-xs text-gray-500">\${o.riderId ? '<i class=\"fas fa-motorcycle mr-1\"></i>' + o.riderId : '<span class=\"text-gray-400\">未接单</span>'}</div>
                <div class="text-xs \${o.deliveryMethod ? (o.deliveryMethod === 'LeftAtPlace' ? 'text-blue-600' : 'text-green-600') : 'text-gray-400'}">
                  送达方式：\${o.deliveryMethod ? (o.deliveryMethod === 'LeftAtPlace' ? '放置送达' : '当面交付') : '-'}
                </div>
              </div>
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
              ¥\${o.orderTotal}
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
              <div>\${new Date(o.createdAt).toLocaleString()}</div>
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
              <button onclick="openOrderDetails('\${o.uuid}')" class="text-blue-600 hover:text-blue-900 bg-blue-50 px-3 py-1 rounded-md transition">
                详情
              </button>
            </td>
          </tr>
        \`).join('');
      } catch (e) { console.error(e); }
    }

    // 订单详情相关函数
    let currentDetailOrderId = null;

    function openOrderDetails(uuid) {
      const order = window.ordersData.find(o => o.uuid === uuid);
      if (!order) return;
      
      currentDetailOrderId = order.orderId;

      // 显示/隐藏商城跳转按钮
      const btnExternal = document.getElementById('btnExternalMall');
      if (order.orderId && order.orderId.startsWith('wx-')) {
        btnExternal.classList.remove('hidden');
        btnExternal.classList.add('flex');
      } else {
        btnExternal.classList.add('hidden');
        btnExternal.classList.remove('flex');
      }

      document.getElementById('detailOrderId').textContent = order.orderId;
      document.getElementById('detailUuid').textContent = 'UUID: ' + order.uuid;
      
      const statusMap = {
        'AwaitingPickup': ['待取餐', 'bg-yellow-100 text-yellow-800'],
        'Delivering': ['配送中', 'bg-blue-100 text-blue-800'],
        'Delivered': ['已送达', 'bg-green-100 text-green-800']
      };
      const [statusText, statusClass] = statusMap[order.status] || [order.status, 'bg-gray-100 text-gray-800'];
      const badge = document.getElementById('detailStatusBadge');
      badge.className = \`px-3 py-1 rounded-full text-sm font-semibold \${statusClass}\`;
      badge.textContent = statusText;

      document.getElementById('detailCustomerName').textContent = order.customerName || '-';
      document.getElementById('detailAddress').textContent = order.recipientAddress;
      document.getElementById('detailItems').textContent = order.itemsSummary || '-';
      document.getElementById('detailTotal').textContent = '¥' + order.orderTotal;

      // 送达信息
      const dm = order.deliveryMethod ? (order.deliveryMethod === 'LeftAtPlace' ? '放置送达' : '当面交付') : '-';
      document.getElementById('detailDeliveryMethod').textContent = dm;
      document.getElementById('detailDeliveryPhotoWrap').classList.add('hidden');
      document.getElementById('detailDeliveryMessageWrap').classList.add('hidden');
      if (order.deliveryMethod === 'LeftAtPlace') {
        loadDeliveryProof(order.uuid);
      }

      // 时间线
      document.getElementById('detailTimeCreated').textContent = new Date(order.createdAt).toLocaleString();

        
      document.getElementById('detailTimePickup').textContent = order.pickedUpAt ? 
        new Date(order.pickedUpAt).toLocaleString() : '-';
        
      document.getElementById('detailTimeDelivered').textContent = order.deliveredAt ? 
        new Date(order.deliveredAt).toLocaleString() : '-';

      // 耗时计算
      let durationText = '';
      if (order.status === 'Delivered' && order.deliveredAt && order.createdAt) {
        const ms = new Date(order.deliveredAt) - new Date(order.createdAt);
        durationText = '总耗时: ' + formatDuration(ms);
      }
      document.getElementById('detailDuration').textContent = durationText;

      // 骑手
      document.getElementById('detailRiderId').textContent = order.riderId || '未接单';
      document.getElementById('detailRiderName').textContent = order.riderName || '-';

      const modal = document.getElementById('orderDetailsModal');
      modal.classList.remove('hidden');
      modal.classList.add('flex');
    }

    function closeOrderDetailsModal() {
      const modal = document.getElementById('orderDetailsModal');
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }

    async function openExternalMall() {
      if (!currentDetailOrderId) return;
      
      const btn = document.getElementById('btnExternalMall');
      const originalText = btn.innerHTML;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i> 跳转中...';
      btn.disabled = true;

      try {
        const res = await request('/api/v1/admin/external-link', 'POST', { orderId: currentDetailOrderId });
        if (res.url) {
          window.open(res.url, '_blank');
        } else {
          alert('跳转失败: 未返回链接');
        }
      } catch (e) {
        alert('跳转失败: ' + e.message);
      } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
      }
    }

    async function loadDeliveryProof(uuid) {
      try {
        const res = await request('/api/v1/admin/order/' + uuid + '/delivery-proof');
        if (res && res.deliveryMethod === 'LeftAtPlace') {
          if (res.photo) {
            const img = document.getElementById('detailDeliveryPhoto');
            img.src = res.photo;
            document.getElementById('detailDeliveryPhotoWrap').classList.remove('hidden');
          }
          if (res.message) {
            document.getElementById('detailDeliveryMessage').textContent = res.message;
            document.getElementById('detailDeliveryMessageWrap').classList.remove('hidden');
          }
        }
      } catch (e) {
        console.error('加载送达凭证失败', e);
      }
    }

    // 注册骑手
    async function registerRider() {
      const riderId = document.getElementById('riderId').value;
      const name = document.getElementById('riderName').value;
      const password = document.getElementById('riderPass').value;
      const respDiv = document.getElementById('riderRegisterResp');
      
      try {
        const res = await fetch('/api/v1/rider/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ riderId, name, password })
        });
        const data = await res.json();
        if (res.ok) {
          respDiv.innerHTML = '<span class="text-green-600">注册成功！</span>';
          document.getElementById('riderId').value = '';
          document.getElementById('riderName').value = '';
          document.getElementById('riderPass').value = '';
        } else {
          respDiv.innerHTML = '<span class="text-red-600">错误: ' + (data.error || '未知错误') + '</span>';
        }
      } catch (e) {
        respDiv.innerHTML = '<span class="text-red-600">网络请求失败</span>';
      }
    }

    // 模态框控制
    function openCreateOrderModal() {
      document.getElementById('createOrderModal').classList.remove('hidden');
      document.getElementById('createOrderModal').classList.add('flex');
    }
    function closeCreateOrderModal() {
      document.getElementById('createOrderModal').classList.add('hidden');
      document.getElementById('createOrderModal').classList.remove('flex');
    }

    // 侧边栏切换
    function toggleSidebar() {
      const s = document.getElementById('sidebar');
      if (s.classList.contains('hidden')) {
        s.classList.remove('hidden');
        s.classList.add('flex');
      } else {
        s.classList.add('hidden');
        s.classList.remove('flex');
      }
    }

    // 创建订单
    async function createOrder() {
      const data = {
        orderId: document.getElementById('newOrderId').value,
        customerName: document.getElementById('newCustomerName').value,
        recipientAddress: (() => {
          const base = document.getElementById('newRecipientAddress').value;
          const doorNo = (document.getElementById('newDoorNo').value || '').trim();
          const postalCode = (document.getElementById('newPostalCode').value || '').trim();
          let comp = base;
          if (postalCode) comp = comp + ' ' + ('postalCode:' + postalCode);
          if (doorNo) comp = comp + ' ' + ('doorNo.:' + doorNo);
          return comp;
        })(),
        itemsSummary: document.getElementById('newItemsSummary').value,
        orderTotal: Number(document.getElementById('newOrderTotal').value),
        isKitchenCompleted: document.getElementById('newIsKitchenCompleted').value === 'true'
      };

      try {
        const res = await request('/api/v1/admin/order/create', 'POST', data);
        if (res.ok) {
          alert('订单创建成功');
          closeCreateOrderModal();
          loadOrders();
        } else {
          alert('失败');
        }
      } catch (e) { alert('创建失败'); }
    }

  </script>
</body>
</html>
    `;
        reply.type('text/html').send(html);
    });
    // 司机呼叫/出餐页面 (OCR + 订单创建)
    fastify.get('/call-driver', async (request, reply) => {
        const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <title>出餐呼叫 - TokyoSuper</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css" rel="stylesheet">
  <style>
    :root {
      --sat: env(safe-area-inset-top);
      --sab: env(safe-area-inset-bottom);
    }
    body { 
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; 
      background-color: #000; 
      color: white; 
      padding-top: var(--sat);
      padding-bottom: var(--sab);
      height: 100vh;
      display: flex;
      flex-direction: column;
    }
    .camera-container { 
      position: fixed; 
      inset: 0;
      z-index: 50;
      background: #000; 
      display: none; /* 默认隐藏 */
    }
    #video { 
      width: 100%; 
      height: 100%; 
      object-fit: cover; 
    }
    .scan-overlay {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 80%;
      height: 200px; /* 稍微调大一点 */
      border: 2px solid #00ff00;
      box-shadow: 0 0 0 9999px rgba(0,0,0,0.7);
      z-index: 10;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }
    .scan-overlay::after {
      content: '请将文字放入框内';
      position: absolute;
      bottom: -30px;
      color: white;
      font-size: 14px;
      text-shadow: 0 1px 2px black;
      width: 100%;
      text-align: center;
    }
    .form-container { 
      background: #f3f4f6; 
      color: #333; 
      width: 100%;
      height: 100%;
      padding: 20px 20px calc(20px + var(--sab)) 20px; 
      overflow-y: auto; 
      -webkit-overflow-scrolling: touch;
      display: flex;
      flex-direction: column;
    }
    /* Prevent iOS zoom on focus */
    input, select, textarea { font-size: 16px !important; }
    
    .btn-touch {
      min-height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .input-group {
        position: relative;
        display: flex;
        align-items: center;
    }
    .btn-scan {
        position: absolute;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        background: #eff6ff;
        color: #2563eb;
        width: 36px;
        height: 36px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 1px 2px rgba(0,0,0,0.1);
        z-index: 10;
    }
    .btn-scan:active {
        background: #dbeafe;
        transform: translateY(-50%) scale(0.95);
    }
  </style>
</head>
<body class="bg-gray-100">

  <!-- 相机全屏遮罩 -->
  <div id="cameraModal" class="camera-container">
    <video id="video" autoplay playsinline muted></video>
    <div class="scan-overlay">
      <i class="fas fa-crop-alt text-white opacity-50 text-4xl"></i>
    </div>
    
    <!-- 拍照按钮 -->
    <button onclick="captureAndScan()" class="absolute bottom-12 left-1/2 transform -translate-x-1/2 bg-white text-black rounded-full w-20 h-20 flex items-center justify-center shadow-lg z-20 active:scale-95 transition ripple">
      <i class="fas fa-camera text-3xl"></i>
    </button>
    
    <!-- 顶部操作栏 -->
    <div class="absolute top-safe left-4 right-4 z-20 flex justify-between items-start pt-4">
        <button onclick="closeCamera()" class="bg-black bg-opacity-50 text-white px-4 py-2 rounded-full backdrop-blur-sm"><i class="fas fa-times mr-1"></i> 关闭</button>
        <button onclick="switchCamera()" class="bg-black bg-opacity-50 text-white w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-sm"><i class="fas fa-sync-alt"></i></button>
    </div>
    
    <div id="cameraStatus" class="absolute top-20 left-0 right-0 text-center text-white text-shadow font-medium px-4" style="text-shadow: 0 1px 3px rgba(0,0,0,0.8);">
        正在识别...
    </div>
  </div>

  <!-- 登录遮罩 (默认显示) -->
  <div id="loginModal" class="fixed inset-0 bg-gray-900 z-50 flex items-center justify-center px-4" style="display: flex;">
    <div class="bg-white rounded-2xl shadow-2xl p-8 w-full max-w-sm text-gray-800">
      <div class="text-center mb-8">
        <div class="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4 text-3xl">
          <i class="fas fa-user-shield"></i>
        </div>
        <h2 class="text-2xl font-bold">请先登录</h2>
        <p class="text-gray-500 text-sm mt-1">TokyoSuper 出餐系统</p>
      </div>
      <div class="space-y-5">
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">账号</label>
          <input id="loginUser" type="text" autocapitalize="none" class="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-gray-50" placeholder="输入管理员账号">
        </div>
        <div>
          <label class="block text-sm font-medium text-gray-700 mb-1">密码</label>
          <input id="loginPass" type="password" class="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-gray-50" placeholder="输入密码">
        </div>
        <button onclick="doLogin()" id="btnLogin" class="w-full bg-blue-600 hover:bg-blue-700 text-white py-4 rounded-xl font-bold shadow-lg text-lg transition transform active:scale-95 btn-touch">
          登 录
        </button>
        <p id="loginError" class="text-red-500 text-sm text-center hidden mt-2"></p>
      </div>
    </div>
  </div>

  <!-- 表单区域 (主界面) -->
  <div id="mainForm" class="form-container" style="display: none;">
    <div class="flex justify-between items-center mb-6">
        <h2 class="text-2xl font-bold flex items-center text-gray-800">
          <i class="fas fa-clipboard-check text-blue-600 mr-2"></i> 出餐呼叫
        </h2>
        <button onclick="logout()" class="text-gray-400 hover:text-red-500 transition"><i class="fas fa-sign-out-alt text-xl"></i></button>
    </div>
    
    <div id="statusMsg" class="text-sm text-center text-gray-500 mb-3 h-5 font-medium"></div>

    <div class="space-y-6 flex-1">
      <!-- 订单号 (Separate) -->
      <div>
        <label class="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">订单号 (必填)</label>
        <div class="input-group">
           <span class="absolute left-4 text-gray-400"><i class="fas fa-hashtag"></i></span>
           <input id="orderId" type="text" inputmode="text" placeholder="输入订单号" class="pl-10 pr-12 w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 bg-white text-lg font-bold shadow-sm">
           <button class="btn-scan" onclick="openCamera('orderId')"><i class="fas fa-camera"></i></button>
        </div>
      </div>

      <!-- Receipt Details Group -->
      <div class="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 space-y-4 relative overflow-hidden">
        <!-- Group Header & Scan Button -->
        <div class="flex justify-between items-center mb-2">
           <h3 class="text-sm font-bold text-gray-700 flex items-center">
             <i class="fas fa-receipt text-blue-500 mr-2"></i> 客户信息 & 金额
           </h3>
           <button onclick="openCamera('smart')" class="bg-blue-50 text-blue-600 hover:bg-blue-100 px-3 py-1.5 rounded-lg text-sm font-semibold transition flex items-center">
             <i class="fas fa-camera mr-1"></i> 拍小票
           </button>
        </div>

        <!-- 联系人 -->
        <div>
          <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">联系人</label>
          <div class="input-group">
             <span class="absolute left-4 text-gray-400"><i class="fas fa-user"></i></span>
             <input id="contactName" type="text" inputmode="text" placeholder="输入联系人姓名" class="pl-10 w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
          </div>
        </div>

        <!-- 电话 -->
        <div>
          <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">电话</label>
          <div class="input-group">
             <span class="absolute left-4 text-gray-400"><i class="fas fa-phone"></i></span>
             <input id="contactPhone" type="tel" inputmode="tel" placeholder="输入电话号码" class="pl-10 w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
          </div>
        </div>
        
        <!-- 地址 -->
        <div>
          <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">地址</label>
          <div class="input-group">
             <span class="absolute left-4 text-gray-400"><i class="fas fa-map-marker-alt"></i></span>
             <input id="recipientAddress" type="text" inputmode="text" placeholder="输入配送地址" class="pl-10 w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
          </div>
        </div>
        <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">门牌号</label>
              <div class="input-group">
                 <span class="absolute left-4 text-gray-400"><i class="fas fa-home"></i></span>
                 <input id="doorNo" type="text" inputmode="numeric" placeholder="例如: 8" class="pl-10 w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
              </div>
            </div>
            <div>
              <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">邮编</label>
              <div class="input-group">
                 <span class="absolute left-4 text-gray-400"><i class="fas fa-mail-bulk"></i></span>
                 <input id="postalCode" type="text" inputmode="numeric" placeholder="例如: 2020" class="pl-10 w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
              </div>
            </div>
        </div>
        
        <!-- 金额 & 备注 -->
        <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">金额</label>
              <div class="relative">
                  <span class="absolute left-4 top-3.5 text-gray-400 font-bold">$</span>
                  <input id="orderTotal" type="number" inputmode="decimal" value="0" class="pl-8 w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
              </div>
            </div>
            <div>
              <label class="block text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">备注</label>
              <input id="itemsSummary" type="text" placeholder="菜品摘要" class="w-full px-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 bg-gray-50 focus:bg-white transition">
            </div>
        </div>
      </div>

      <button onclick="submitKitchenComplete()" id="btnSubmit" class="w-full bg-green-600 hover:bg-green-700 text-white py-4 rounded-xl shadow-lg text-lg font-bold flex items-center justify-center mt-6 transition active:bg-green-800 btn-touch">
        <i class="fas fa-bell mr-2"></i> 出餐呼叫
      </button>
      
      <div class="h-8"></div> <!-- Spacing for safe area -->
    </div>
    
    <canvas id="canvas" class="hidden"></canvas>
  </div>

  <script>
    let stream = null;
    let facingMode = 'environment';
    let currentTargetField = null;
    
    // DOM Elements (initialized in init)
    let video, canvas, ctx, statusMsg, cameraModal, cameraStatus;

    // Initialize elements and state
    function loadScript(src) {
      return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = reject;
        document.body.appendChild(script);
      });
    }

    function init() {
      try {
        video = document.getElementById('video');
        canvas = document.getElementById('canvas');
        if (canvas) ctx = canvas.getContext('2d');
        statusMsg = document.getElementById('statusMsg');
        cameraModal = document.getElementById('cameraModal');
        cameraStatus = document.getElementById('cameraStatus');
        
        checkLogin();
        
        // Removed auto-loading of OCR to prevent mobile crash
      } catch (e) {
        console.error('Initialization error:', e);
      }
    }

    // 检查登录状态
    function checkLogin() {
      try {
        const token = localStorage.getItem('adminToken');
        const loginModal = document.getElementById('loginModal');
        const mainForm = document.getElementById('mainForm');
        
        if (!loginModal || !mainForm) return;

        if (!token) {
          loginModal.style.display = 'flex';
          mainForm.style.display = 'none';
        } else {
          loginModal.style.display = 'none';
          mainForm.style.display = 'flex';
        }
      } catch (e) {
        console.error('checkLogin error:', e);
      }
    }

    // 登录逻辑
    async function doLogin() {
      const username = document.getElementById('loginUser').value;
      const password = document.getElementById('loginPass').value;
      const btn = document.getElementById('btnLogin');
      const errEl = document.getElementById('loginError');

      if (!username || !password) {
        alert('请输入账号和密码');
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
      errEl.classList.add('hidden');

      try {
        const res = await fetch('/api/v1/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();

        if (res.ok && data.token) {
          localStorage.setItem('adminToken', data.token);
          checkLogin();
        } else {
          const msg = data.error || '登录失败';
          errEl.textContent = msg;
          errEl.classList.remove('hidden');
          alert(msg);
        }
      } catch (e) {
        console.error(e);
        alert('登录发生错误: ' + e.message);
        errEl.textContent = '网络错误: ' + e.message;
        errEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '登 录';
      }
    }

    function logout() {
      if(confirm('确定退出登录吗？')) {
        localStorage.removeItem('adminToken');
        location.reload();
      }
    }

    // 启动相机
    async function initCamera() {
      try {
        if (stream) {
          stream.getTracks().forEach(track => track.stop());
        }
        stream = await navigator.mediaDevices.getUserMedia({ 
          video: { 
            facingMode: facingMode,
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          } 
        });
        if (video) video.srcObject = stream;
        if (cameraStatus) cameraStatus.textContent = "请将内容对准框内，点击拍照";
      } catch (err) {
        console.error('Camera Error:', err);
        alert('无法访问相机，请检查权限');
        closeCamera();
      }
    }

    function switchCamera() {
      facingMode = facingMode === 'user' ? 'environment' : 'user';
      initCamera();
    }

    // 打开相机模态框
    function openCamera(fieldId) {
        currentTargetField = fieldId;
        if (cameraModal) cameraModal.style.display = 'block';
        initCamera();
    }

    // 关闭相机模态框
    function closeCamera() {
        if (cameraModal) cameraModal.style.display = 'none';
        if (stream) {
          stream.getTracks().forEach(track => track.stop());
          stream = null;
        }
        currentTargetField = null;
    }

    // 拍照并识别
    async function captureAndScan() {
      if (!video || !video.srcObject) return;

      // 视觉反馈
      const btn = document.querySelector('#cameraModal button .fa-camera');
      if (btn && btn.parentElement) {
          btn.parentElement.classList.add('scale-90');
          setTimeout(() => btn.parentElement.classList.remove('scale-90'), 100);
      }

      if (cameraStatus) cameraStatus.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 正在上传识别中...';

      // 截图 (Cropping logic)
      if (canvas && ctx && video && video.videoWidth) {
          const overlay = document.querySelector('.scan-overlay');
          const overlayRect = overlay.getBoundingClientRect();
          const videoRect = video.getBoundingClientRect();
          
          const videoWidth = video.videoWidth;
          const videoHeight = video.videoHeight;
          const elementWidth = videoRect.width;
          const elementHeight = videoRect.height;
          
          // Calculate scale and offsets for object-fit: cover
          const scale = Math.max(elementWidth / videoWidth, elementHeight / videoHeight);
          const displayedWidth = videoWidth * scale;
          const displayedHeight = videoHeight * scale;
          
          const offsetX = (displayedWidth - elementWidth) / 2;
          const offsetY = (displayedHeight - elementHeight) / 2;
          
          // Calculate crop coordinates on the source video
          const sx = ((overlayRect.left - videoRect.left) + offsetX) / scale;
          const sy = ((overlayRect.top - videoRect.top) + offsetY) / scale;
          const sWidth = overlayRect.width / scale;
          const sHeight = overlayRect.height / scale;
          
          canvas.width = sWidth;
          canvas.height = sHeight;
          
          ctx.drawImage(video, sx, sy, sWidth, sHeight, 0, 0, sWidth, sHeight);
      }

      // OCR 识别 (Server-side)
      try {
        // Convert canvas to blob
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
        const formData = new FormData();
        formData.append('image', blob, 'capture.jpg');

        const token = localStorage.getItem('adminToken');
        if (!token) {
            alert('请先登录');
            closeCamera();
            return;
        }

        const res = await fetch('/api/v1/admin/ocr', {
            method: 'POST',
            headers: {
                'Authorization': 'Bearer ' + token
            },
            body: formData
        });

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || '识别失败');
        }

        const data = await res.json();
        const text = data.text || '';

        parseAndFill(text);
        
        closeCamera(); 
        if (statusMsg) {
            statusMsg.textContent = '识别成功';
            statusMsg.className = 'text-sm text-center text-green-600 mb-3 h-5 font-bold';
            setTimeout(() => statusMsg.textContent = '', 3000);
        }

      } catch (e) {
        console.error('OCR Error:', e);
        if (cameraStatus) {
            cameraStatus.textContent = '识别失败: ' + (e.message || '请重试');
            setTimeout(() => cameraStatus.textContent = '请将内容对准框内，点击拍照', 2000);
        }
      }
    }

    // 解析文本
    function parseAndFill(text) {
      if (!currentTargetField) return;

      // Smart Scan Logic
      if (currentTargetField === 'smart') {
          // 1. Amount
          const amountMatch = text.match(/(?:合计|Total|Amount|Grand Total|Payable|Net)[\\s:：]*[$￥]?[\\s]*(\\d+(?:\\.\\d{1,2})?)/i);
          if (amountMatch) {
              document.getElementById('orderTotal').value = amountMatch[1];
          }

          // 2. Phone (Enhanced)
          let phone = '';
          const phoneLabelMatch = text.match(/(?:电话|Phone|Tel|Mobile|M)[\\s:：]*([+\\d\\s-]{8,})/i);
          const auMobileMatch = text.match(/(?:\\+61|0)4\\d{2}[\\s-]?\\d{3}[\\s-]?\\d{3}/);
          const auLandlineMatch = text.match(/(?:\\+61|0)[2378][\\s-]?\\d{4}[\\s-]?\\d{4}/);
          
          if (phoneLabelMatch) phone = phoneLabelMatch[1].trim();
          else if (auMobileMatch) phone = auMobileMatch[0].trim();
          else if (auLandlineMatch) phone = auLandlineMatch[0].trim();
          
          if (phone) {
             document.getElementById('contactPhone').value = phone.replace(/[^\\d+]/g, '');
          }

          // 3. Name
          let name = '';
          const nameMatch = text.match(/(?:姓名|Name|Customer|CUST)[\\s:：]*([^\\n\\r\\d]+)/i);
          if (nameMatch) {
              name = nameMatch[1].trim();
              document.getElementById('contactName').value = name;
          }

          // 4. Address (Enhanced)
          let addr = '';
          const addressLabelMatch = text.match(/(?:地址|Address|Add|Deliver to)[\\s:：]*([\\s\\S]+?)(?=\\n\\s*(?:Total|Amount|Phone|Tel|Note|Remark)|$)/i);
          
          const streetTypeRegex = /\\d+\\s+[A-Za-z\\s]+(?:St|Street|Rd|Road|Ave|Avenue|Dr|Drive|Lane|Way|Pl|Place|Cl|Close|Pde|Parade|Cres|Crescent|Hwy|Highway)\\b/i;
          const streetMatch = text.match(streetTypeRegex);

          if (addressLabelMatch) {
              addr = addressLabelMatch[1].trim();
          } else if (streetMatch) {
              const lines = text.split('\\n');
              const addrLine = lines.find(l => streetTypeRegex.test(l));
              if (addrLine) addr = addrLine.trim();
          }

          if (addr) {
              addr = addr.replace(/[\\r\\n]+/g, ' ');
              addr = addr.replace(/[,，]/g, ' ');
              addr = addr.split('新南威尔士州')[0].trim();
              addr = addr.split('New South Wales')[0].trim();
              document.getElementById('recipientAddress').value = addr;
              try {
                let door = '';
                const doorLabel = text.match(/(?:门牌号|Door\s*No\.?|House\s*No\.?|No\.)[\s:：]*([0-9]{1,5})/i);
                if (doorLabel) door = doorLabel[1];
                if (!door) {
                  const m = addr.match(/^\s*(\d{1,5})\b/);
                  if (m) door = m[1];
                }
                if (door) document.getElementById('doorNo').value = door;

                let pcode = '';
                const pLabel = text.match(/(?:邮编|Postal\s*Code|Postcode|ZIP)[\s:：]*([0-9]{4,6})/i);
                if (pLabel) pcode = pLabel[1];
                if (!pcode) {
                  const allCodes = text.match(/\b\d{4,6}\b/g);
                  if (allCodes && allCodes.length > 0) {
                    pcode = allCodes[allCodes.length - 1];
                  }
                }
                if (pcode) document.getElementById('postalCode').value = pcode;
              } catch {}
          }

          return;
      }

      const el = document.getElementById(currentTargetField);
      if (!el) return;

      let val = text.trim();

      if (currentTargetField === 'orderId') {
          // Supports: wx-..., No. ..., Order ..., #..., or pure numbers (4+ digits)
          const match = text.match(/(wx-[\\w-]+)|(No\\.?>?\\s*[\\w-]+)|(Order\\s*[:#]?\\s*[\\w-]+)|(#\\s*\\d+(?:\\s+\\d+)*)|(\\b\\d{4,}\\b)/i);
          if (match) {
             val = match[0].replace(/No\\.?>?\\s*|Order\\s*[:#]?\\s*|#/i, '');
          }
          val = val.replace(/\\s+/g, '');
      } else if (currentTargetField === 'recipientAddress') {
          val = val.replace(/\\n/g, ' ').replace(/\\s+/g, ' ');
      }

      el.value = val;
    }

    // 提交出餐
    async function submitKitchenComplete() {
      const orderId = document.getElementById('orderId').value.trim();
      const contactName = document.getElementById('contactName').value.trim();
      const contactPhone = document.getElementById('contactPhone').value.trim();
      const recipientAddress = document.getElementById('recipientAddress').value.trim();
      const doorNo = (document.getElementById('doorNo') && document.getElementById('doorNo').value || '').trim();
      const postalCode = (document.getElementById('postalCode') && document.getElementById('postalCode').value || '').trim();
      const orderTotal = document.getElementById('orderTotal').value;
      const itemsSummary = document.getElementById('itemsSummary').value;
      
      if (!orderId) {
        alert('请输入订单号');
        return;
      }

      const btn = document.getElementById('btnSubmit');
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i> 提交中...';

      const token = localStorage.getItem('adminToken');
      if (!token) {
        alert('请先登录管理员后台');
        location.href = '/admin'; 
        return;
      }
      
      const customerName = [contactName, contactPhone].filter(Boolean).join(' ');

      try {
        const res = await fetch('/api/v1/status/kitchen-complete', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token
          },
          body: JSON.stringify({
            orderId: 'panda-' + orderId,
            customerName: customerName, 
            phone: contactPhone,
            recipientAddress: (() => {
              let comp = recipientAddress || customerName;
              if (postalCode) comp = comp + ' ' + ('postalCode:' + postalCode);
              if (doorNo) comp = comp + ' ' + ('doorNo.:' + doorNo);
              return comp;
            })(),
            orderTotal: Number(orderTotal),
            itemsSummary: 'items',
            isKitchenCompleted: true 
          })
        });

        const data = await res.json();
        if (res.ok) {
          alert('✅ 出餐成功！订单已创建/更新。');
          document.getElementById('orderId').value = '';
          document.getElementById('contactName').value = '';
          document.getElementById('contactPhone').value = '';
          document.getElementById('recipientAddress').value = '';
          const doorEl = document.getElementById('doorNo'); if (doorEl) doorEl.value = '';
          const pcEl = document.getElementById('postalCode'); if (pcEl) pcEl.value = '';
          document.getElementById('itemsSummary').value = '';
          document.getElementById('orderTotal').value = '0';
          if (statusMsg) statusMsg.textContent = '';
        } else {
          alert('❌ 提交失败: ' + (data.error || '未知错误'));
        }
      } catch (e) {
        alert('网络错误: ' + e.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-bell mr-2"></i> 出餐呼叫';
      }
    }

    // Start
    window.addEventListener('DOMContentLoaded', init);
  </script>
</body>
</html>
    `;
        reply.type('text/html').send(html);
    });
}
exports.default = adminRoutes;
