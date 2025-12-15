"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.websocketService = void 0;
const fastify_1 = __importDefault(require("fastify"));
const cors_1 = __importDefault(require("@fastify/cors"));
const multipart_1 = __importDefault(require("@fastify/multipart"));
const static_1 = __importDefault(require("@fastify/static"));
const path_1 = __importDefault(require("path"));
const mongoose_1 = __importDefault(require("mongoose"));
const riderRoutes_1 = __importDefault(require("./routes/riderRoutes"));
const trackingRoutes_1 = __importDefault(require("./routes/trackingRoutes"));
const testRoutes_1 = __importDefault(require("./testRoutes"));
const adminRoutes_1 = __importDefault(require("./admin/adminRoutes"));
const websocketServer_1 = require("./websocket/websocketServer");
const dotenv_1 = __importDefault(require("dotenv"));
// 加载环境变量
dotenv_1.default.config();
const app = (0, fastify_1.default)({ logger: true });
// 注册CORS插件
app.register(cors_1.default, {
    origin: true,
    methods: ['GET', 'PUT', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
});
// 注册Multipart插件
app.register(multipart_1.default, {
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB
    }
});
// 注册静态文件服务，用于 PaddleOCR
app.register(static_1.default, {
    root: path_1.default.join(__dirname, '../node_modules'),
    prefix: '/node_modules/',
    decorateReply: false
});
const server = app.server;
// 设置WebSocket服务器
const websocketService = (0, websocketServer_1.setupWebSocketServer)(server);
exports.websocketService = websocketService;
// MongoDB连接
const mongoUri = process.env.MONGODB_URI;
mongoose_1.default.set('strictQuery', false); // 可选，避免警告
// 启动函数
const start = async () => {
    const port = parseInt(process.env.PORT || '3000');
    try {
        // 连接MongoDB
        await mongoose_1.default.connect(mongoUri);
        console.log('MongoDB连接成功');
        const apnsMissing = ['APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_BUNDLE_ID', 'APNS_PRIVATE_KEY'].filter((k) => !process.env[k]);
        const apnsEnv = 'sandbox';
        if (apnsMissing.length > 0) {
            app.log.warn({ apnsMissing }, 'APNs未启用');
        }
        else {
            app.log.info({ apnsEnv }, 'APNs已启用');
        }
        // 注册路由
        app.register(riderRoutes_1.default);
        app.register(trackingRoutes_1.default);
        app.register(testRoutes_1.default);
        app.register(adminRoutes_1.default);
        // 基础路由
        app.get('/', async (request, reply) => {
            return { message: 'Driver Location Backend Service' };
        });
        // 启动Fastify服务
        await app.listen({ port, host: '0.0.0.0' });
        console.log(`服务已启动，端口: ${port}`);
    }
    catch (err) {
        app.log.error(err);
        process.exit(1);
    }
};
// 处理未捕获异常
process.on('unhandledRejection', (err) => {
    console.error('Unhandled Rejection:', err);
    process.exit(1);
});
process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
    process.exit(1);
});
start();
