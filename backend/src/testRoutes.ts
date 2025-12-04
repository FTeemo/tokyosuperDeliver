import { FastifyInstance } from 'fastify';

interface TestOrder {
  orderId: string;
  recipientAddress: string;
  itemsSummary: string;
  orderTotal: number;
}

async function testRoutes(fastify: FastifyInstance) {
  // 测试数据
  const testOrders: TestOrder[] = [
    {
      orderId: 'ORDER_001',
      recipientAddress: '东京都渋谷区神宮前6-27-15 ミルano 603',
      itemsSummary: '2 份拉面, 1 份煎饺',
      orderTotal: 1800
    },
    {
      orderId: 'ORDER_002',
      recipientAddress: '东京都新宿区西新宿1-6-1 新宿三井大厦',
      itemsSummary: '1 份寿司拼盘, 1 份味增汤',
      orderTotal: 2200
    },
    {
      orderId: 'ORDER_003',
      recipientAddress: '东京都港区六本木6-10-1 六本木新城森大厦',
      itemsSummary: '1 份牛丼, 1 杯可乐',
      orderTotal: 950
    }
  ];

  // 测试页面路由
  fastify.get('/test', async (request, reply) => {
    const html = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>后端功能测试页面</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 20px; }
        .container { max-width: 800px; margin: 0 auto; }
        h1 { color: #333; }
        .test-section { margin: 20px 0; padding: 15px; border: 1px solid #ddd; border-radius: 5px; }
        button { padding: 8px 15px; margin: 5px; background-color: #007bff; color: white; border: none; border-radius: 3px; cursor: pointer; }
        button:hover { background-color: #0056b3; }
        input { padding: 5px; margin: 5px; width: 200px; }
        textarea { width: 100%; height: 100px; margin: 5px 0; }
        .response { background-color: #f8f9fa; padding: 10px; margin: 10px 0; border-radius: 3px; }
        .note { font-size: 0.9em; color: #666; }
        #map { height: 300px; background-color: #eee; margin: 10px 0; display: flex; align-items: center; justify-content: center; }
    </style>
</head>
<body>
    <div class="container">
        <h1>后端功能测试页面</h1>
        <p class="note">注意：骑手操作需要先登录获取token，然后在后续请求中携带Authorization头</p>
        
        <div class="test-section">
            <h2>1. 骑手注册</h2>
            <label>骑手ID: <input type="text" id="registerRiderId" value="RIDER_001"></label>
            <label>骑手姓名: <input type="text" id="registerName" value="田中太郎"></label>
            <label>密码: <input type="password" id="registerPassword" value="password123"></label>
            <button onclick="riderRegister()">骑手注册</button>
            <div id="registerResponse" class="response"></div>
        </div>
        
        <div class="test-section">
            <h2>2. 骑手登录</h2>
            <label>骑手ID: <input type="text" id="loginRiderId" value="RIDER_001"></label>
            <label>密码: <input type="password" id="loginPassword" value="password123"></label>
            <button onclick="riderLogin()">骑手登录</button>
            <div id="loginResponse" class="response"></div>
        </div>
        
        <div class="test-section">
            <h2>3. 启动订单追踪</h2>
            <button onclick="startTracking()">启动测试订单追踪</button>
            <div id="trackingResponse" class="response"></div>
        </div>
        
        <div class="test-section">
            <h2>4. 更新厨房完成状态</h2>
            <label>订单UUID: <input type="text" id="kitchenCompleteUuid" placeholder="输入订单UUID"></label>
            <button onclick="kitchenComplete()">标记厨房完成</button>
            <div id="kitchenResponse" class="response"></div>
        </div>
        
        <div class="test-section">
            <h2>5. 获取可接订单</h2>
            <button onclick="getAvailableOrders()">获取可接订单</button>
            <div id="ordersResponse" class="response"></div>
        </div>
        
        <div class="test-section">
            <h2>6. 骑手接单</h2>
            <label>订单UUID: <input type="text" id="pickupUuid" placeholder="输入订单UUID"></label>
            <button onclick="riderPickup()">骑手接单</button>
            <div id="pickupResponse" class="response"></div>
        </div>
        
        <div class="test-section">
            <h2>7. WebSocket实时位置跟踪</h2>
            <label>订单UUID: <input type="text" id="websocketUuid" placeholder="输入订单UUID"></label>
            <button onclick="connectWebSocket()">连接WebSocket</button>
            <button onclick="disconnectWebSocket()">断开WebSocket</button>
            <button onclick="authenticateWebSocket()">认证WebSocket</button>
            <button onclick="subscribeLocation()">订阅位置更新</button>
            <button onclick="unsubscribeLocation()">取消订阅</button>
            <div id="websocketStatus">未连接</div>
            <div>
                <label>纬度: <input type="text" id="latitude" value="35.6895"></label>
                <label>经度: <input type="text" id="longitude" value="139.6917"></label>
                <button onclick="sendLocationUpdate()">发送位置更新</button>
            </div>
            <div id="map">地图显示区域</div>
            <div id="locationUpdates" style="max-height: 200px; overflow-y: auto;"></div>
        </div>
        
        <div class="test-section">
            <h2>8. 获取订单位置</h2>
            <label>订单UUID: <input type="text" id="getLocationUuid" placeholder="输入订单UUID"></label>
            <button onclick="getOrderLocation()">获取订单位置</button>
            <div id="orderLocationResponse" class="response"></div>
        </div>

        <script>
            // 全局变量存储token和WebSocket连接
            let authToken = '';
            let ws = null;
            let locationUpdateCount = 0;
            
            // 工具函数：显示响应
            function displayResponse(elementId, data) {
                document.getElementById(elementId).innerHTML = '<pre>' + JSON.stringify(data, null, 2) + '</pre>';
            }

            // 工具函数：发送POST请求
            async function postRequest(url, data, includeAuth = false) {
                const headers: any = {
                    'Content-Type': 'application/json'
                };
                
                if (includeAuth && authToken) {
                    headers['Authorization'] = 'Bearer ' + authToken;
                }
                
                const response = await fetch(url, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(data)
                });
                return response.json();
            }

            // 工具函数：发送GET请求
            async function getRequest(url, includeAuth = false) {
                const headers: any = {};
                
                if (includeAuth && authToken) {
                    headers['Authorization'] = 'Bearer ' + authToken;
                }
                
                const response = await fetch(url, {
                    headers
                });
                return response.json();
            }

            // 1. 骑手注册
            async function riderRegister() {
                try {
                    const data = {
                        riderId: document.getElementById('registerRiderId').value,
                        name: document.getElementById('registerName').value,
                        password: document.getElementById('registerPassword').value
                    };
                    
                    const result = await postRequest('/api/v1/rider/register', data);
                    displayResponse('registerResponse', result);
                } catch (error) {
                    displayResponse('registerResponse', { error: error.message });
                }
            }

            // 2. 骑手登录
            async function riderLogin() {
                try {
                    const data = {
                        riderId: document.getElementById('loginRiderId').value,
                        password: document.getElementById('loginPassword').value
                    };
                    
                    const result = await postRequest('/api/v1/rider/login', data);
                    displayResponse('loginResponse', result);
                    
                    // 保存token
                    if (result.token) {
                        authToken = result.token;
                    }
                } catch (error) {
                    displayResponse('loginResponse', { error: error.message });
                }
            }

            // 3. 启动订单追踪
            async function startTracking() {
                try {
                    // 随机选择一个测试订单
                    const randomOrder = ${JSON.stringify(testOrders)}[Math.floor(Math.random() * 3)];
                    const data = {
                        orderId: randomOrder.orderId,
                        recipientAddress: randomOrder.recipientAddress,
                        itemsSummary: randomOrder.itemsSummary,
                        orderTotal: randomOrder.orderTotal,
                        isKitchenCompleted: false
                    };
                    
                    const result = await postRequest('/api/v1/tracking/start', data);
                    displayResponse('trackingResponse', result);
                    
                    // 自动填充UUID到其他输入框
                    if (result.uuid) {
                        document.getElementById('kitchenCompleteUuid').value = result.uuid;
                        document.getElementById('pickupUuid').value = result.uuid;
                        document.getElementById('getLocationUuid').value = result.uuid;
                        document.getElementById('websocketUuid').value = result.uuid;
                    }
                } catch (error) {
                    displayResponse('trackingResponse', { error: error.message });
                }
            }

            // 4. 厨房完成：直接创建已出餐订单
            async function kitchenComplete() {
                try {
                    const randomOrder = ${JSON.stringify(testOrders)}[Math.floor(Math.random() * 3)];
                    const data = {
                        orderId: randomOrder.orderId,
                        recipientAddress: randomOrder.recipientAddress,
                        itemsSummary: randomOrder.itemsSummary,
                        orderTotal: randomOrder.orderTotal
                    };
                    const result = await postRequest('/api/v1/status/kitchen-complete', data);
                    displayResponse('kitchenResponse', result);
                    if (result.uuid) {
                        document.getElementById('kitchenCompleteUuid').value = result.uuid;
                        document.getElementById('pickupUuid').value = result.uuid;
                        document.getElementById('getLocationUuid').value = result.uuid;
                        document.getElementById('websocketUuid').value = result.uuid;
                    }
                } catch (error) {
                    displayResponse('kitchenResponse', { error: error.message });
                }
            }

            // 5. 获取可接订单
            async function getAvailableOrders() {
                try {
                    const result = await getRequest('/api/v1/rider/orders/available', true);
                    displayResponse('ordersResponse', result);
                } catch (error) {
                    displayResponse('ordersResponse', { error: error.message });
                }
            }

            // 6. 骑手接单
            async function riderPickup() {
                try {
                    const data = {
                        uuid: document.getElementById('pickupUuid').value,
                        riderId: document.getElementById('loginRiderId').value
                    };
                    
                    const result = await postRequest('/api/v1/rider/order/pickup', data, true);
                    displayResponse('pickupResponse', result);
                } catch (error) {
                    displayResponse('pickupResponse', { error: error.message });
                }
            }

            // 7. WebSocket功能
            function connectWebSocket() {
                if (ws) {
                    document.getElementById('websocketStatus').textContent = '已经连接';
                    return;
                }
                
                ws = new WebSocket('ws://localhost:3000');
                
                ws.onopen = function(event) {
                    document.getElementById('websocketStatus').textContent = '已连接';
                    console.log('WebSocket连接已建立');
                };
                
                ws.onmessage = function(event) {
                    const message = JSON.parse(event.data);
                    handleWebSocketMessage(message);
                };
                
                ws.onclose = function(event) {
                    document.getElementById('websocketStatus').textContent = '连接已断开';
                    ws = null;
                    console.log('WebSocket连接已断开');
                };
                
                ws.onerror = function(error) {
                    document.getElementById('websocketStatus').textContent = '连接错误';
                    console.error('WebSocket错误:', error);
                };
            }
            
            function disconnectWebSocket() {
                if (ws) {
                    ws.close();
                    ws = null;
                    document.getElementById('websocketStatus').textContent = '已断开';
                }
            }
            
            function authenticateWebSocket() {
                if (!ws) {
                    alert('请先连接WebSocket');
                    return;
                }
                
                if (!authToken) {
                    alert('请先登录获取token');
                    return;
                }
                
                const message = {
                    type: 'auth',
                    token: authToken
                };
                
                ws.send(JSON.stringify(message));
            }
            
            function subscribeLocation() {
                if (!ws) {
                    alert('请先连接WebSocket');
                    return;
                }
                
                const uuid = document.getElementById('websocketUuid').value;
                if (!uuid) {
                    alert('请输入订单UUID');
                    return;
                }
                
                const message = {
                    type: 'subscribe',
                    uuid: uuid
                };
                
                ws.send(JSON.stringify(message));
            }
            
            function unsubscribeLocation() {
                if (!ws) {
                    alert('请先连接WebSocket');
                    return;
                }
                
                const uuid = document.getElementById('websocketUuid').value;
                if (!uuid) {
                    alert('请输入订单UUID');
                    return;
                }
                
                const message = {
                    type: 'unsubscribe',
                    uuid: uuid
                };
                
                ws.send(JSON.stringify(message));
            }
            
            function sendLocationUpdate() {
                if (!ws) {
                    alert('请先连接WebSocket');
                    return;
                }
                
                const latitude = parseFloat(document.getElementById('latitude').value);
                const longitude = parseFloat(document.getElementById('longitude').value);
                
                const message = {
                    type: 'riderLocationUpdate',
                    riderId: document.getElementById('loginRiderId').value,
                    latitude: latitude,
                    longitude: longitude
                };
                
                ws.send(JSON.stringify(message));
            }
            
            function handleWebSocketMessage(message) {
                switch (message.type) {
                    case 'authSuccess':
                        document.getElementById('websocketStatus').textContent = '认证成功';
                        break;
                        
                    case 'authError':
                        document.getElementById('websocketStatus').textContent = '认证错误: ' + message.message;
                        break;
                        
                    case 'subscribed':
                        document.getElementById('websocketStatus').textContent = '已订阅订单 ' + message.uuid;
                        break;
                        
                    case 'unsubscribed':
                        document.getElementById('websocketStatus').textContent = '已取消订阅订单 ' + message.uuid;
                        break;
                        
                    case 'locationUpdate':
                        locationUpdateCount++;
                        const updateElement = document.createElement('div');
                        updateElement.textContent = \`[\${locationUpdateCount}] 订单 \${message.uuid} 位置更新: 纬度=\${message.latitude}, 经度=\${message.longitude}, 时间=\${new Date(message.timestamp).toLocaleString()}\`;
                        document.getElementById('locationUpdates').appendChild(updateElement);
                        
                        // 滚动到底部
                        const updatesContainer = document.getElementById('locationUpdates');
                        updatesContainer.scrollTop = updatesContainer.scrollHeight;
                        
                        // 更新地图显示
                        document.getElementById('map').innerHTML = \`<div>骑手位置: 纬度=\${message.latitude}, 经度=\${message.longitude}</div>\`;
                        break;
                        
                    case 'error':
                        document.getElementById('websocketStatus').textContent = '错误: ' + message.message;
                        break;
                        
                    default:
                        console.log('未知消息类型:', message);
                }
            }
            
            // 8. 获取订单位置
            async function getOrderLocation() {
                try {
                    const uuid = document.getElementById('getLocationUuid').value;
                    const result = await getRequest('/api/v1/location/' + uuid);
                    displayResponse('orderLocationResponse', result);
                } catch (error) {
                    displayResponse('orderLocationResponse', { error: error.message });
                }
            }
        </script>
    </div>
</body>
</html>
    `;
    
    reply.type('text/html').send(html);
  });
}

export default testRoutes;
