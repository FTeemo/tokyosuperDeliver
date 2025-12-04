"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const uuid_1 = require("uuid");
const OrderTracking_1 = __importDefault(require("../models/OrderTracking"));
const index_1 = require("../index");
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
async function adminRoutes(fastify) {
    fastify.post('/api/v1/admin/login', async (request, reply) => {
        const { username, password } = request.body;
        const envUser = process.env.ADMIN_USER;
        const envPass = process.env.ADMIN_PASS;
        if (!envUser || !envPass) {
            return reply.status(500).send({ error: '管理员账户未配置' });
        }
        if (username !== envUser || password !== envPass) {
            return reply.status(401).send({ error: '账号或密码错误' });
        }
        const token = jsonwebtoken_1.default.sign({ admin: true, username }, JWT_SECRET, { expiresIn: '24h' });
        return { username, token };
    });
    fastify.get('/admin', async (request, reply) => {
        const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>后台管理</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; }
    .container { max-width: 1000px; margin: 0 auto; }
    h1 { color: #333; }
    .section { margin: 20px 0; padding: 15px; border: 1px solid #ddd; border-radius: 5px; }
    label { display: inline-block; margin: 6px 10px 6px 0; }
    input, select { padding: 6px; margin: 4px; }
    button { padding: 8px 15px; margin: 6px; background-color: #007bff; color: #fff; border: none; border-radius: 3px; cursor: pointer; }
    button:hover { background-color: #0056b3; }
    .response { background-color: #f8f9fa; padding: 10px; margin-top: 8px; border-radius: 3px; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .block { display: block; }
  </style>
  </head>
  <body>
    <div class="container">
      <h1>后台管理</h1>

      <div class="section">
        <h2>管理员登录</h2>
        <label>用户名 <input id="adminUser" value="admin"></label>
        <label>密码 <input id="adminPass" type="password"></label>
        <button onclick="adminLogin()">登录</button>
        <div id="adminLoginResp" class="response"></div>
      </div>

      <div class="section">
        <h2>注册骑手</h2>
        <div class="two-col">
          <label class="block">骑手ID <input id="riderId" placeholder="RIDER_001"></label>
          <label class="block">姓名 <input id="riderName" placeholder="田中太郎"></label>
          <label class="block">密码 <input id="riderPass" type="password" placeholder="password123"></label>
        </div>
        <button onclick="registerRider()">注册</button>
        <div id="riderRegisterResp" class="response"></div>
      </div>

      <div class="section">
        <h2>创建订单</h2>
        <div class="two-col">
          <label class="block">订单号 <input id="orderId" placeholder="ORDER_001"></label>
          <label class="block">收件地址 <input id="recipientAddress" placeholder="地址"></label>
          <label class="block">菜品摘要 <input id="itemsSummary" placeholder="1 份拉面"></label>
          <label class="block">订单总额 <input id="orderTotal" type="number" placeholder="1800"></label>
          <label class="block">是否已出餐
            <select id="isKitchenCompleted">
              <option value="false">否</option>
              <option value="true">是</option>
            </select>
          </label>
        </div>
        <button onclick="createOrder()">创建</button>
        <div id="orderCreateResp" class="response"></div>
      </div>

      <div class="section">
        <h2>订单历史</h2>
        <label>状态
          <select id="statusFilter">
            <option value="all">全部</option>
            <option value="AwaitingPickup">待取餐</option>
            <option value="Delivering">配送中</option>
            <option value="Delivered">已送达</option>
          </select>
        </label>
        <label>条数 <input id="limitFilter" type="number" value="20"></label>
        <button onclick="loadOrders()">查询</button>
        <div id="ordersResp" class="response"></div>
      </div>

    </div>
    <script>
      let adminToken = '';

      function showJSON(id, data) {
        document.getElementById(id).innerHTML = '<pre>' + JSON.stringify(data, null, 2) + '</pre>';
      }

      async function post(url, data, useAdmin) {
        const headers = { 'Content-Type': 'application/json' };
        if (useAdmin && adminToken) headers['Authorization'] = 'Bearer ' + adminToken;
        const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(data) });
        return res.json();
      }

      async function get(url, useAdmin) {
        const headers = {};
        if (useAdmin && adminToken) headers['Authorization'] = 'Bearer ' + adminToken;
        const res = await fetch(url, { headers });
        return res.json();
      }

      async function adminLogin() {
        const username = document.getElementById('adminUser').value;
        const password = document.getElementById('adminPass').value;
        const r = await post('/api/v1/admin/login', { username, password });
        if (r.token) adminToken = r.token;
        showJSON('adminLoginResp', r);
      }

      async function registerRider() {
        const riderId = document.getElementById('riderId').value;
        const name = document.getElementById('riderName').value;
        const password = document.getElementById('riderPass').value;
        const r = await post('/api/v1/rider/register', { riderId, name, password });
        showJSON('riderRegisterResp', r);
      }

      async function createOrder() {
        const orderId = document.getElementById('orderId').value;
        const recipientAddress = document.getElementById('recipientAddress').value;
        const itemsSummary = document.getElementById('itemsSummary').value;
        const orderTotal = Number(document.getElementById('orderTotal').value);
        const isKitchenCompleted = document.getElementById('isKitchenCompleted').value === 'true';
        const r = await post('/api/v1/admin/order/create', { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted }, true);
        showJSON('orderCreateResp', r);
      }

      async function loadOrders() {
        const status = document.getElementById('statusFilter').value;
        const limit = Number(document.getElementById('limitFilter').value) || 20;
        const q = new URLSearchParams();
        if (status && status !== 'all') q.append('status', status);
        q.append('limit', String(limit));
        const r = await get('/api/v1/admin/orders?' + q.toString(), true);
        showJSON('ordersResp', r);
      }
    </script>
  </body>
</html>
    `;
        reply.type('text/html').send(html);
    });
    fastify.post('/api/v1/admin/order/create', { onRequest: verifyAdmin }, async (request, reply) => {
        const { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted } = request.body;
        let order = await OrderTracking_1.default.findOne({ orderId });
        if (order) {
            if (isKitchenCompleted && !order.isKitchenCompleted) {
                order.isKitchenCompleted = true;
                await order.save();
                try {
                    index_1.websocketService.notifyKitchenComplete(order);
                }
                catch { }
            }
        }
        else {
            const uuid = (0, uuid_1.v4)();
            order = new OrderTracking_1.default({ uuid, orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted });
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
    fastify.get('/api/v1/admin/orders', { onRequest: verifyAdmin }, async (request, reply) => {
        const { status, limit } = request.query || {};
        const q = {};
        if (status && status !== 'all')
            q.status = status;
        const lim = Math.max(1, Math.min(parseInt(limit || '20', 10), 200));
        const rows = await OrderTracking_1.default.find(q).sort({ createdAt: -1 }).limit(lim);
        return rows.map((o) => ({ uuid: o.uuid, orderId: o.orderId, status: o.status, isKitchenCompleted: o.isKitchenCompleted, recipientAddress: o.recipientAddress, itemsSummary: o.itemsSummary, orderTotal: o.orderTotal, riderId: o.riderId, createdAt: o.createdAt }));
    });
}
exports.default = adminRoutes;
