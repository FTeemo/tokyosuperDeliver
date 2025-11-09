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
      const orders = await OrderTracking.find({ 
        isKitchenCompleted: true, 
        riderId: null 
      }).select('uuid orderId recipientAddress itemsSummary orderTotal');
      
      return orders;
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
          status: 'Delivering'
        },
        { new: true }
      );
      
      if (!order) {
        return reply.status(404).send({ error: '订单未找到或已被接单' });
      }
      
      // 更新骑手订单映射（用于WebSocket推送）
      websocketService.updateRiderOrders(riderId, uuid);
      
      return order;
    } catch (error) {
      console.error('骑手接单错误:', error);
      return reply.status(500).send({ error: '接单失败' });
    }
  });
}

export default riderRoutes;