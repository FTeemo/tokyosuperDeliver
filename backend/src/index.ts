import fastify from 'fastify';
import fastifyCors from '@fastify/cors';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import path from 'path';
import { Server } from 'http';
import mongoose from 'mongoose';
import riderRoutes from './routes/riderRoutes';
import trackingRoutes from './routes/trackingRoutes';
import testRoutes from './testRoutes';
import adminRoutes from './admin/adminRoutes';
import { setupWebSocketServer } from './websocket/websocketServer';
import dotenv from 'dotenv';

// 加载环境变量
dotenv.config();

const app = fastify({ logger: { level: 'warn' }, disableRequestLogging: true });

// 注册CORS插件
app.register(fastifyCors, {
  origin: true,
  methods: ['GET', 'PUT', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
});

// 注册Multipart插件
app.register(fastifyMultipart, {
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB
    }
});

// 注册静态文件服务，用于 PaddleOCR
app.register(fastifyStatic, {
  root: path.join(__dirname, '../node_modules'),
  prefix: '/node_modules/',
  decorateReply: false
});

// Web 前端静态资源（用于 CDN 基座）
const webStaticDirRaw = process.env.WEB_STATIC_DIR || path.join(__dirname, '../../frontend-ios/dist');
const webStaticDir = path.isAbsolute(webStaticDirRaw) ? webStaticDirRaw : path.resolve(process.cwd(), webStaticDirRaw);
const webCdnPrefix = process.env.WEB_CDN_PREFIX || '/app/';
app.register(fastifyStatic, {
  root: webStaticDir,
  prefix: webCdnPrefix,
  decorateReply: true,
  setHeaders: (res, filePath) => {
    try {
      if (String(filePath).endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    } catch {}
  }
});

// 入口页快捷路由：/app 或 /app/
app.get(webCdnPrefix.replace(/\/$/, ''), async (request, reply) => {
  return reply.sendFile('index.html');
});
app.get(webCdnPrefix, async (request, reply) => {
  return reply.sendFile('index.html');
});

const server: Server = app.server;

// 设置WebSocket服务器
const websocketService = setupWebSocketServer(server);

// MongoDB连接
const mongoUri = process.env.MONGODB_URI!;
mongoose.set('strictQuery', false); // 可选，避免警告

// 启动函数
const start = async () => {
  const port = parseInt(process.env.PORT || '3000');

  try {
    // 连接MongoDB
    await mongoose.connect(mongoUri);
    console.log('MongoDB连接成功');

    const apnsMissing = ['APNS_KEY_ID','APNS_TEAM_ID','APNS_BUNDLE_ID','APNS_PRIVATE_KEY'].filter((k) => !process.env[k]);
    const apnsEnv = 'sandbox';
    if (apnsMissing.length > 0) {
      app.log.warn({ apnsMissing }, 'APNs未启用');
    } else {
      app.log.info({ apnsEnv }, 'APNs已启用');
    }

    // 注册路由
    app.register(riderRoutes);
    app.register(trackingRoutes);
    app.register(testRoutes);
    app.register(adminRoutes);

    // 基础路由
    app.get('/', async (request, reply) => {
      return { message: 'Driver Location Backend Service' };
    });

    // 启动Fastify服务
    await app.listen({ port, host: '0.0.0.0' });
    console.log(`服务已启动，端口: ${port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

// 导出WebSocket服务，供其他模块使用
export { websocketService };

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
