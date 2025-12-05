import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import OrderTracking from '../models/OrderTracking';
import Rider from '../models/Rider';
import { websocketService } from '../index';

const JWT_SECRET = process.env.JWT_SECRET || 'driver_location_secret_key';

type AdminLoginBody = { username: string; password: string };

const verifyAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
  const authHeader = request.headers.authorization;
  if (!authHeader) {
    return reply.status(401).send({ error: '缺少认证信息' });
  }
  const token = authHeader.replace('Bearer ', '');
  try {
    const decoded: any = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.admin) {
      return reply.status(401).send({ error: '无效的管理员token' });
    }
    (request as any).adminUser = decoded.username;
  } catch {
    return reply.status(401).send({ error: '无效的管理员token' });
  }
};

async function adminRoutes(fastify: FastifyInstance) {
  // 管理员登录
  fastify.post<{ Body: AdminLoginBody }>('/api/v1/admin/login', async (request, reply) => {
    const { username, password } = request.body;
    const envUser = process.env.ADMIN_USER;
    const envPass = process.env.ADMIN_PASS;
    if (!envUser || !envPass) {
      return reply.status(500).send({ error: '管理员账户未配置' });
    }
    if (username !== envUser || password !== envPass) {
      return reply.status(401).send({ error: '账号或密码错误' });
    }
    const token = jwt.sign({ admin: true, username }, JWT_SECRET, { expiresIn: '24h' });
    return { username, token };
  });

  // 获取统计数据
  fastify.get('/api/v1/admin/stats', { onRequest: verifyAdmin }, async (request, reply) => {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // 1. 骑手最近7天订单统计
    const riderStats = await OrderTracking.aggregate([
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
                { $and: [ { $eq: ['$status', 'Delivered'] }, { $ifNull: ['$deliveredAt', false] } ] },
                { $subtract: ['$deliveredAt', '$createdAt'] },
                0
              ]
            }
          },
          deliveredCount: {
            $sum: {
              $cond: [
                { $and: [ { $eq: ['$status', 'Delivered'] }, { $ifNull: ['$deliveredAt', false] } ] },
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
    // 区分 wx- 和 web-
    const mallStats = await OrderTracking.aggregate([
      {
        $match: {
          createdAt: { $gte: sevenDaysAgo }
        }
      },
      {
        $project: {
          source: {
            $cond: {
              if: { $regexMatch: { input: '$orderId', regex: /^wx-/ } },
              then: 'WeChat',
              else: {
                $cond: {
                  if: { $regexMatch: { input: '$orderId', regex: /^web-/ } },
                  then: 'Web',
                  else: 'Other'
                }
              }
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

  // 创建订单
  fastify.post<{ Body: { orderId: string; recipientAddress: string; itemsSummary: string; orderTotal: number; isKitchenCompleted: boolean; customerName?: string } }>(
    '/api/v1/admin/order/create',
    { onRequest: verifyAdmin },
    async (request, reply) => {
      const { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted, customerName } = request.body;
      let order = await OrderTracking.findOne({ orderId });
      if (order) {
        if (isKitchenCompleted && !order.isKitchenCompleted) {
          order.isKitchenCompleted = true;
          if (customerName) order.customerName = customerName;
          await order.save();
          try { websocketService.notifyKitchenComplete(order); } catch {}
        }
      } else {
        const uuid = uuidv4();
        order = new OrderTracking({ 
          uuid, 
          orderId, 
          recipientAddress, 
          itemsSummary, 
          orderTotal, 
          isKitchenCompleted,
          customerName 
        });
        await order.save();
        if (isKitchenCompleted) { try { websocketService.notifyKitchenComplete(order); } catch {} }
      }
      return { ok: true, uuid: order.uuid, orderId: order.orderId, isKitchenCompleted: order.isKitchenCompleted };
    }
  );

  // 获取订单列表
  fastify.get(
    '/api/v1/admin/orders',
    { onRequest: verifyAdmin },
    async (request, reply) => {
      const { status, limit } = (request.query as any) || {};
      const q: any = {};
      if (status && status !== 'all') q.status = status;
      const lim = Math.max(1, Math.min(parseInt(limit || '20', 10), 200));
      const rows = await OrderTracking.find(q).sort({ createdAt: -1 }).limit(lim);
      return rows.map((o) => ({ 
        uuid: o.uuid, 
        orderId: o.orderId, 
        status: o.status, 
        isKitchenCompleted: o.isKitchenCompleted, 
        recipientAddress: o.recipientAddress, 
        customerName: o.customerName, 
        orderTotal: o.orderTotal, 
        riderId: o.riderId, 
        createdAt: o.createdAt,
        deliveredAt: o.deliveredAt
      }));
    }
  );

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
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">状态</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">厨房 / 骑手</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">金额</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">时间</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">耗时</th>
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

  <script>
    let adminToken = localStorage.getItem('adminToken') || '';
    let chartInstance = null;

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
          <div class="flex justify-between items-center text-sm">
            <span class="font-medium text-gray-600">\${m.source === 'WeChat' ? '微信小程序' : m.source === 'Web' ? 'Web商城' : '其他'}</span>
            <span class="text-gray-800 font-bold">\${m.count} 单 (\${m.percentage}%)</span>
          </div>
        \`).join('');

      } catch (e) {
        console.error(e);
      }
    }

    function renderChart(mallData) {
      const ctx = document.getElementById('mallChart').getContext('2d');
      if (chartInstance) chartInstance.destroy();
      
      const labels = mallData.map(d => d.source === 'WeChat' ? '微信' : d.source === 'Web' ? 'Web' : '其他');
      const data = mallData.map(d => d.count);
      const colors = ['#10B981', '#3B82F6', '#9CA3AF']; // Green for WeChat, Blue for Web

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

    // 加载订单
    async function loadOrders() {
      const status = document.getElementById('statusFilter').value;
      const limit = document.getElementById('limitFilter').value;
      const q = new URLSearchParams();
      if (status && status !== 'all') q.append('status', status);
      q.append('limit', limit);

      try {
        const orders = await request('/api/v1/admin/orders?' + q.toString());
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
              \${statusMap[o.status] || o.status}
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
              <div>\${o.isKitchenCompleted ? '<span class="text-green-600">✔ 已出餐</span>' : '<span class="text-red-500">⏳ 制作中</span>'}</div>
              <div class="mt-1">\${o.riderId ? '🚴 ' + o.riderId : '<span class="text-gray-400">未接单</span>'}</div>
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
              ¥\${o.orderTotal}
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
              \${new Date(o.createdAt).toLocaleString()}
            </td>
            <td class="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
              \${o.status === 'Delivered' && o.deliveredAt ? formatDuration(new Date(o.deliveredAt) - new Date(o.createdAt)) : '-'}
            </td>
          </tr>
        \`).join('');
      } catch (e) { console.error(e); }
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
        recipientAddress: document.getElementById('newRecipientAddress').value,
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
}

export default adminRoutes;
