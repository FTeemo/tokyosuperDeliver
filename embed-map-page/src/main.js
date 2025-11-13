// 导入Leaflet库
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// 修复Leaflet默认图标问题
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// 获取URL参数
function getQueryParam(param) {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get(param);
}

// 验证UUID格式
function isValidUUID(uuid) {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuid && uuidRegex.test(uuid);
}

// 获取订单UUID和API密钥
const uuid = getQueryParam('uuid');
const apiKey = getQueryParam('api_key');

// 如果没有UUID或UUID格式不正确，显示错误信息
if (!uuid || !isValidUUID(uuid)) {
  document.body.innerHTML = `
    <div class="error">
      <h2>参数错误</h2>
      <p>缺少订单跟踪ID (uuid) 或格式不正确</p>
    </div>
  `;
  throw new Error('缺少订单跟踪ID或格式不正确');
}

// 创建地图
const map = L.map('map').setView([35.6895, 139.6917], 13);

// 添加地图瓦片
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

// 创建骑手标记
let riderMarker = null;

// 创建WebSocket连接
let ws = null;

// 连接WebSocket
function connectWebSocket() {
  // 从环境变量或默认值获取WebSocket URL
  const wsUrl = `ws://localhost:3000`;
  
  try {
    ws = new WebSocket(wsUrl);
    
    ws.onopen = function() {
      console.log('WebSocket连接已建立');
      
      // 根据是否提供API密钥决定使用哪种认证方式
      let authMessage;
      if (apiKey) {
        // 使用API密钥认证
        authMessage = {
          type: 'auth',
          apiKey: apiKey
        };
      } else {
        // 使用JWT token认证（向后兼容）
        authMessage = {
          type: 'auth',
          token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyaWRlcklkIjoiS0lUQ0hFTl9SSURFUl8wMDEiLCJpYXQiOjE3NjI2Nzg2OTMsImV4cCI6MTc2Mjc2NTA5M30.wL2P6M3-r5FedETXkSRJJkXWPms7zX0pI7Savjzx7h8"
        };
      }
      
      ws.send(JSON.stringify(authMessage));
    };
    
    ws.onmessage = function(event) {
      const message = JSON.parse(event.data);
      console.log(message);
      
      switch (message.type) {
        case 'authSuccess':
          console.log('认证成功');
          // 认证成功后订阅订单位置更新
          const subscribeMessage = {
            type: 'subscribe',
            uuid: uuid
          };
          ws.send(JSON.stringify(subscribeMessage));
          break;
          
        case 'subscribed':
          console.log(`已订阅订单 ${message.uuid} 的位置更新`);
          break;
          
        case 'locationUpdate':
          updateRiderLocation(message.latitude, message.longitude);
          break;
          
        case 'authError':
          console.error('认证错误:', message.message);
          document.body.innerHTML = `
            <div class="error">
              <h2>认证失败</h2>
              <p>${message.message}</p>
            </div>
          `;
          break;
          
        case 'error':
          console.error('WebSocket错误:', message.message);
          break;
          
        default:
          console.log('未知消息类型:', message);
      }
    };
    
    ws.onerror = function(error) {
      console.error('WebSocket错误:', error);
    };
    
    ws.onclose = function() {
      console.log('WebSocket连接已关闭');
      // 尝试重新连接
      setTimeout(connectWebSocket, 3000);
    };
  } catch (error) {
    console.error('连接WebSocket时出错:', error);
  }
}

// 更新骑手位置
function updateRiderLocation(latitude, longitude) {
  // 验证坐标有效性
  if (isNaN(latitude) || isNaN(longitude) || 
      latitude < -90 || latitude > 90 || 
      longitude < -180 || longitude > 180) {
    console.warn('收到无效的坐标:', latitude, longitude);
    return;
  }
  
  // 如果骑手标记不存在，创建一个
  if (!riderMarker) {
    riderMarker = L.marker([latitude, longitude]).addTo(map);
    
    // 将地图中心移动到骑手位置
    map.setView([latitude, longitude], 15);
  } else {
    // 更新骑手位置
    riderMarker.setLatLng([latitude, longitude]);
  }
}

// 初始化应用
function init() {
  // 连接WebSocket以获取实时位置更新
  connectWebSocket();
}

// 启动应用
init();