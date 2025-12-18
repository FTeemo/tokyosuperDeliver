import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import Rider, { IRider } from '../models/Rider';
import OrderTracking, { IOrderTracking } from '../models/OrderTracking';
import { v4 as uuidv4 } from 'uuid';
import { generateToken, verifyToken } from '../utils/jwt';
import { websocketService } from '../index';

// 骑手登录请求接口
interface RiderLoginRequest {
  Body: {
    riderId: string;
    password: string;
  };
}

// 骑手注册请求接口
interface RiderRegisterRequest {
  Body: {
    riderId: string;
    name: string;
    password: string;
  };
}

// 骑手接单请求接口
interface RiderPickupRequest {
  Body: {
    uuid: string;
    riderId: string;
  };
  Headers: {
    authorization: string;
  };
}

// 验证token中间件
const verifyTokenMiddleware = async (request: FastifyRequest, reply: FastifyReply) => {
  const authHeader = request.headers.authorization;
  if (!authHeader) {
    return reply.status(401).send({ error: '缺少认证信息' });
  }

  const token = authHeader.replace('Bearer ', '');
  const decoded = verifyToken(token);
  if (!decoded) {
    return reply.status(401).send({ error: '无效的token' });
  }

  // 将riderId添加到请求对象中
  (request as any).riderId = decoded.riderId;
};

async function riderRoutes(fastify: FastifyInstance) {
  // B3. 骑手注册（新增）
  fastify.post<{ Body: { riderId: string; name: string; password: string } }>('/api/v1/rider/register', async (request, reply) => {
    try {
      const { riderId, name, password } = request.body;
      
      // 检查骑手是否已存在
      const existingRider = await Rider.findOne({ riderId });
      if (existingRider) {
        return reply.status(400).send({ error: '骑手账号已存在' });
      }
      
      // 创建新骑手
      const rider = new Rider({
        riderId,
        name,
        password,
        status: 'available',
        currentLocation: {
          type: 'Point',
          coordinates: [0, 0]
        }
      });
      
      await rider.save();
      
      // 生成token
      const token = generateToken(rider.riderId);
      
      return { 
        riderId: rider.riderId, 
        name: rider.name,
        token
      };
    } catch (error) {
      console.error('骑手注册错误:', error);
      return reply.status(500).send({ error: '注册失败' });
    }
  });

  // B3. 骑手登录（修改）
  fastify.post<{ Body: { riderId: string; password: string } }>('/api/v1/rider/login', async (request, reply) => {
    try {
      const { riderId, password } = request.body;
      
      // 查找骑手
      const rider = await Rider.findOne({ riderId });
      if (!rider) {
        return reply.status(401).send({ error: '账号或密码错误' });
      }
      
      // 验证密码
      const isPasswordValid = await rider.comparePassword(password);
      if (!isPasswordValid) {
        return reply.status(401).send({ error: '账号或密码错误' });
      }
      
      // 生成token
      const token = generateToken(rider.riderId);
      
      return { 
        riderId: rider.riderId, 
        name: rider.name,
        token
      };
    } catch (error) {
      console.error('骑手登录错误:', error);
      return reply.status(500).send({ error: '登录失败' });
    }
  });

  // B5. 获取待取餐订单（添加token验证）
  fastify.get('/api/v1/rider/orders/available', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const tokenRiderId = (request as any).riderId;
      
      // 获取待接单的订单（已出餐但未被接单）
      const pendingOrders = await OrderTracking.find({ 
        isKitchenCompleted: true,
        riderId: null
      }).select('uuid orderId recipientAddress itemsSummary orderTotal status customerName phone');
      
      // 获取该骑手已接单但未完成的订单（配送中）
      const riderOrders = await OrderTracking.find({ 
        riderId: tokenRiderId,
        status: { $in: ['Delivering'] } // 只显示配送中的订单，已完成的不显示
      }).select('uuid orderId recipientAddress itemsSummary orderTotal status customerName phone');
      
      // 合并两种订单
      const allOrders = [...pendingOrders, ...riderOrders];
      
      // Debug log
      console.log('Fetching available orders. Count:', allOrders.length);
      if (allOrders.length > 0) {
        console.log('Sample order customerName:', allOrders[0].customerName);
        console.log('Sample order full:', JSON.stringify(allOrders[0]));
      }

      return allOrders;
    } catch (error) {
      console.error('获取待取餐订单错误:', error);
      return reply.status(500).send({ error: '获取订单失败' });
    }
  });

  // B6. 骑手接单/确认取餐（添加token验证）
  fastify.post<{ Body: { uuid: string; riderId: string } }>('/api/v1/rider/order/pickup', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const { uuid, riderId } = request.body;
      
      // 验证请求中的riderId是否与token中的riderId匹配
      const tokenRiderId = (request as any).riderId;
      if (tokenRiderId !== riderId) {
        return reply.status(403).send({ error: '权限不足' });
      }
      
      // 原子操作更新OrderTracking文档
      const order = await OrderTracking.findOneAndUpdate(
        { uuid, riderId: null },
        { 
          riderId,
          status: 'Delivering',
          pickedUpAt: new Date()
        },
        { new: true }
      );
      
      if (!order) {
        return reply.status(404).send({ error: '订单未找到或已被接单' });
      }
      
      // 更新骑手订单映射并通知状态变化（不影响接单成功返回）
      try {
        websocketService.updateRiderOrders(riderId, uuid);
        websocketService.notifyOrderStatus(order);
      } catch (e) {
        console.log(e);
        request.log?.warn('notify order status failed');
      }
      
      return order;
    } catch (error) {
      console.error('骑手接单错误:', error);
      return reply.status(500).send({ error: '接单失败' });
    }
  });

  // B6-Ext. 按订单号确认取餐（骑手认证）
  fastify.post<{ Body: { orderId: string } }>('/api/v1/rider/order/pickup-by-orderId', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const { orderId } = request.body;
      const tokenRiderId = (request as any).riderId;
      const raw = (orderId || '').trim();
      if (!raw) {
        return reply.status(400).send({ error: '缺少订单号' });
      }
      const candidates: string[] = [raw];
      if (!/-/.test(raw)) {
        const onlyDigits = raw.replace(/[^0-9]/g, '');
        if (onlyDigits.length >= 4) {
          candidates.push(`panda-${onlyDigits}`);
          candidates.push(`wx-${onlyDigits}`);
          candidates.push(`web-${onlyDigits}`);
        }
      }
      const order = await OrderTracking.findOneAndUpdate(
        { orderId: { $in: candidates }, riderId: null, isKitchenCompleted: true },
        { riderId: tokenRiderId, status: 'Delivering', pickedUpAt: new Date() },
        { new: true }
      );
      if (!order) {
        return reply.status(404).send({ error: '未找到可取餐订单' });
      }
      try {
        websocketService.updateRiderOrders(tokenRiderId, order.uuid);
        websocketService.notifyOrderStatus(order);
      } catch {}
      return order;
    } catch (error) {
      console.error('按订单号取餐错误:', error);
      return reply.status(500).send({ error: '操作失败' });
    }
  });
  
  // 新增：标记订单为已送达
  fastify.post<{ Body: { uuid: string; deliveryMethod?: 'FaceToFace' | 'LeftAtPlace' } }>('/api/v1/rider/order/deliver', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const { uuid, deliveryMethod } = request.body;
      const tokenRiderId = (request as any).riderId;
      
      // 更新订单状态为已送达
      const order = await OrderTracking.findOneAndUpdate(
        { uuid, riderId: tokenRiderId },
        { 
          status: 'Delivered',
          ...(deliveryMethod ? { deliveryMethod } : {}),
          deliveredAt: new Date()
        },
        { new: true }
      );
      
      if (!order) {
        return reply.status(404).send({ error: '订单未找到或无权限操作' });
      }
      
      return { message: '订单已标记为送达', order };
    } catch (error) {
      console.error('标记订单送达错误:', error);
      return reply.status(500).send({ error: '操作失败' });
    }
  });

  fastify.post<{ Body: { deviceToken: string; pushEnv?: 'development' | 'production' } }>('/api/v1/rider/push/register', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const { deviceToken, pushEnv } = request.body;
      const tokenRiderId = (request as any).riderId;
      request.log.info({ tokenRiderId, deviceToken, pushEnv }, 'push register start');
      if (!deviceToken || deviceToken.length < 10) {
        request.log.warn('invalid device token');
        return reply.status(400).send({ error: '无效的设备token' });
      }
      const update: any = { $set: { deviceToken } };
      if (pushEnv) { update.$set.pushEnv = pushEnv; }
      const rider = await Rider.findOneAndUpdate(
        { riderId: tokenRiderId },
        update,
        { new: true }
      );
      if (!rider) {
        request.log.warn('rider not found');
        return reply.status(404).send({ error: '骑手未找到' });
      }
      request.log.info({ riderId: rider.riderId, deviceToken: (rider as any).deviceToken, pushEnv: rider.pushEnv }, 'push register ok');
      return { ok: true };
    } catch (error) {
      request.log.error({ err: String(error) }, 'push register error');
      return reply.status(500).send({ error: '注册失败' });
    }
  });

  // 快捷消息：获取
  fastify.get('/api/v1/rider/quick-messages', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const riderId = (request as any).riderId;
      const rider = await Rider.findOne({ riderId }).select('quickMessages').lean();
      return { quickMessages: (rider?.quickMessages || []) };
    } catch (error) {
      console.error('获取快捷消息错误:', error);
      return reply.status(500).send({ error: '获取失败' });
    }
  });

  // 快捷消息：添加
  fastify.post<{ Body: { text: string } }>('/api/v1/rider/quick-messages', { onRequest: verifyTokenMiddleware }, async (request, reply) => {
    try {
      const riderId = (request as any).riderId;
      const { text } = request.body;
      if (!text || !text.trim()) return reply.status(400).send({ error: '消息不能为空' });
      const rider = await Rider.findOne({ riderId });
      if (!rider) return reply.status(404).send({ error: '骑手未找到' });
      const exists = (rider.quickMessages || []).some((m: string) => m === text);
      if (!exists) {
        rider.quickMessages = [...(rider.quickMessages || []), text];
        await rider.save();
      }
      return { ok: true, quickMessages: rider.quickMessages };
    } catch (error) {
      console.error('添加快捷消息错误:', error);
      return reply.status(500).send({ error: '添加失败' });
    }
  });

  fastify.post<{ Body: { latitude: number; longitude: number } }>(
    '/api/v1/rider/location/update',
    { onRequest: verifyTokenMiddleware },
    async (request, reply) => {
      try {
        const { latitude, longitude } = request.body;
        const tokenRiderId = (request as any).riderId;
        if (typeof latitude !== 'number' || typeof longitude !== 'number') {
          return reply.status(400).send({ error: '无效的坐标' });
        }
        await Rider.updateOne(
          { riderId: tokenRiderId },
          {
            $set: {
              currentLocation: { type: 'Point', coordinates: [longitude, latitude] },
              locationUpdatedAt: new Date()
            }
          }
        );
        return { ok: true };
      } catch (error) {
        console.error('更新骑手位置错误:', error);
        return reply.status(500).send({ error: '更新失败' });
      }
    }
  );
}

export default riderRoutes;
