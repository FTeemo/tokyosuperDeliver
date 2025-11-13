import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyToken } from '../utils/jwt';
import Rider from '../models/Rider';
import OrderTracking from '../models/OrderTracking';

// 存储客户端连接的映射
// key: uuid, value: WebSocket连接集合
const locationSubscribers = new Map<string, Set<WebSocket>>();

// 存储认证后的WebSocket连接及其对应的骑手ID
// key: WebSocket连接, value: 骑手ID
const authenticatedConnections = new Map<WebSocket, string>();

// 存储未认证的WebSocket连接
const unauthenticatedConnections = new Set<WebSocket>();

// 存储需要定时推送位置更新的订单UUID集合
const scheduledLocationUpdates = new Set<string>();

// API密钥（从环境变量获取）
const API_KEY = process.env.API_KEY;

interface LocationUpdateMessage {
  type: 'locationUpdate';
  uuid: string;
  latitude: number;
  longitude: number;
  timestamp: number;
}

interface SubscriptionMessage {
  type: 'subscribe';
  uuid: string;
}

interface UnsubscribeMessage {
  type: 'unsubscribe';
  uuid: string;
}

interface RiderLocationUpdateMessage {
  type: 'riderLocationUpdate';
  riderId: string;
  latitude: number;
  longitude: number;
}

interface AuthMessage {
  type: 'auth';
  apiKey?: string;  // 新增API密钥字段
  token?: string;   // 保留JWT token字段以向后兼容
}

export function setupWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ server });
  
  // 启动定时位置推送任务
  setInterval(async () => {
    for (const uuid of scheduledLocationUpdates) {
      try {
        // 通过数据库查询获取订单关联的骑手ID
        const order = await OrderTracking.findOne({ uuid: uuid });
        if (order && order.riderId) {
          // 从数据库获取骑手位置
          const rider = await Rider.findOne({ riderId: order.riderId });
          if (rider && rider.currentLocation) {
            const [longitude, latitude] = rider.currentLocation.coordinates;
            broadcastLocationUpdate(uuid, latitude, longitude);
          }
        }
      } catch (error) {
        console.error(`定时推送订单 ${uuid} 的位置信息时出错:`, error);
      }
    }
  }, 5000); // 每5秒推送一次位置更新
  
  wss.on('connection', (ws: WebSocket, request) => {
    console.log('新的WebSocket连接');
    
    // 将新连接添加到未认证连接集合中
    unauthenticatedConnections.add(ws);
    
    // 处理连接错误
    ws.on('error', (error) => {
      console.error('WebSocket错误:', error);
    });
    
    // 处理消息
    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        console.log(message)
        
        switch (message.type) {
          case 'auth':
            handleAuth(ws, message as AuthMessage);
            break;
            
          case 'subscribe':
            handleSubscribe(ws, message as SubscriptionMessage);
            break;
            
          case 'unsubscribe':
            handleUnsubscribe(ws, message as UnsubscribeMessage);
            break;
            
          case 'riderLocationUpdate':
            handleRiderLocationUpdate(message as RiderLocationUpdateMessage);
            break;
            
          default:
            ws.send(JSON.stringify({ 
              type: 'error', 
              message: '未知的消息类型' 
            }));
        }
      } catch (error) {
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
  function handleAuth(ws: WebSocket, message: AuthMessage) {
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
      } else {
        ws.send(JSON.stringify({ 
          type: 'authError', 
          message: '无效的API密钥' 
        }));
        return;
      }
    }
    
    // 保留JWT认证以向后兼容
    if (message.token) {
      const decoded = verifyToken(message.token);
      
      if (!decoded) {
        ws.send(JSON.stringify({ 
          type: 'authError', 
          message: '无效的token' 
        }));
        return;
      }
      
      // 记录认证后的连接
      authenticatedConnections.set(ws, decoded.riderId);
      unauthenticatedConnections.delete(ws);
      
      ws.send(JSON.stringify({ 
        type: 'authSuccess', 
        message: 'JWT认证成功' 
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
  function handleSubscribe(ws: WebSocket, message: SubscriptionMessage) {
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
    locationSubscribers.get(uuid)!.add(ws);
    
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
  function handleUnsubscribe(ws: WebSocket, message: UnsubscribeMessage) {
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
      const subscribers = locationSubscribers.get(uuid)!;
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
  async function handleRiderLocationUpdate(message: RiderLocationUpdateMessage) {
    const { riderId, latitude, longitude } = message;
    console.log(riderId, latitude, longitude);
    
    try {
      // 更新数据库中的骑手位置
      const result = await Rider.updateOne(
        { riderId: riderId },
        { 
          $set: { 
            "currentLocation.coordinates": [longitude, latitude],
            "currentLocation.type": "Point"
          } 
        }
      );
      
      if (result.modifiedCount > 0) {
        console.log(`骑手 ${riderId} 的位置已更新到数据库: [${longitude}, ${latitude}]`);
      } else {
        console.log(`未找到骑手 ${riderId} 或位置未发生变化`);
      }
    } catch (error) {
      console.error(`更新骑手 ${riderId} 位置到数据库时出错:`, error);
    }
    
    // 注意：现在不再直接触发位置更新推送，而是由定时任务处理
  }
  
  // 处理连接断开
  function handleDisconnect(ws: WebSocket) {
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
  }
  
  // 广播位置更新
  function broadcastLocationUpdate(uuid: string, latitude: number, longitude: number) {
    if (!locationSubscribers.has(uuid)) {
      return;
    }
    
    const message: LocationUpdateMessage = {
      type: 'locationUpdate',
      uuid,
      latitude,
      longitude,
      timestamp: Date.now()
    };
    
    const subscribers = locationSubscribers.get(uuid)!;
    subscribers.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
      }
    });
  }
  
  // 更新骑手订单映射
  async function updateRiderOrders(riderId: string, uuid: string) {
    try {
      // 更新订单记录中的骑手ID
      await OrderTracking.updateOne(
        { uuid: uuid },
        { $set: { riderId: riderId } }
      );
      console.log(`订单 ${uuid} 已关联到骑手 ${riderId}`);
    } catch (error) {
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
    // onRiderLocationUpdate
  };
}