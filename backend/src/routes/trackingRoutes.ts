import { FastifyInstance } from 'fastify';
import OrderTracking, { IOrderTracking } from '../models/OrderTracking';
import { websocketService } from '../index';
import Rider, { IRider } from '../models/Rider';
import { v4 as uuidv4 } from 'uuid';

interface StartTrackingRequest {
  Body: {
    orderId: string;
    recipientAddress: string;
    itemsSummary: string;
    orderTotal: number;
    isKitchenCompleted: boolean;
  };
}

interface KitchenCompleteRequest {
  Body: {
    orderId: string;
  };
}

async function trackingRoutes(fastify: FastifyInstance) {
  // B4. 启动订单追踪
  fastify.post<StartTrackingRequest>('/api/v1/tracking/start', async (request, reply) => {
    try {
      const { orderId, recipientAddress, itemsSummary, orderTotal, isKitchenCompleted } = request.body;
      
      // 生成唯一UUID
      const uuid = uuidv4();
      
      // 创建订单追踪记录
      const orderTracking = new OrderTracking({
        uuid,
        orderId,
        recipientAddress,
        itemsSummary,
        orderTotal,
        isKitchenCompleted
      });
      
      await orderTracking.save();
      
      return { uuid };
    } catch (error) {
      console.error('启动订单追踪错误:', error);
      return reply.status(500).send({ error: '启动订单追踪失败' });
    }
  });

  // B9. 更新厨房完成状态
  fastify.post<KitchenCompleteRequest>('/api/v1/status/kitchen-complete', async (request, reply) => {
    try {
      const { orderId } = request.body;
      
      // 更新订单状态
      const order = await OrderTracking.findOneAndUpdate(
        { orderId },
        { isKitchenCompleted: true },
        { new: true }
      );
      
      if (!order) {
        return reply.status(404).send({ error: '订单未找到' });
      }
      
      // 通过WebSocket通知骑手端有新可接订单
      try {
        websocketService.notifyKitchenComplete(order);
      } catch (e) {
        request.log.warn('WebSocket通知失败');
      }
      return { message: '厨房完成状态更新成功' };
    } catch (error) {
      console.error('更新厨房完成状态错误:', error);
      return reply.status(500).send({ error: '更新厨房完成状态失败' });
    }
  });

  // B8. 获取订单和定位接口
  fastify.get('/api/v1/location/:uuid', async (request, reply) => {
    try {
      const { uuid } = request.params as { uuid: string };
      
      // 步骤 1: 用 uuid 查 OrderTracking，获取 riderId 和订单信息
      const orderTracking = await OrderTracking.findOne({ uuid });
      if (!orderTracking) {
        return reply.status(404).send({ error: '订单未找到' });
      }
      
      // 如果订单还没有骑手接单，返回订单信息但不包含位置
      if (!orderTracking.riderId) {
        return {
          uuid: orderTracking.uuid,
          orderId: orderTracking.orderId,
          status: orderTracking.status,
          isKitchenCompleted: orderTracking.isKitchenCompleted,
          recipientAddress: orderTracking.recipientAddress,
          itemsSummary: orderTracking.itemsSummary,
          orderTotal: orderTracking.orderTotal,
          riderId: null,
          currentLocation: null
        };
      }
      
      // 步骤 2: 用 riderId 查 Rider 表，获取 currentLocation
      const rider = await Rider.findOne({ riderId: orderTracking.riderId });
      if (!rider) {
        return reply.status(404).send({ error: '骑手未找到' });
      }
      
      // 步骤 3: 返回 currentLocation 和订单信息
      return {
        uuid: orderTracking.uuid,
        orderId: orderTracking.orderId,
        status: orderTracking.status,
        isKitchenCompleted: orderTracking.isKitchenCompleted,
        recipientAddress: orderTracking.recipientAddress,
        itemsSummary: orderTracking.itemsSummary,
        orderTotal: orderTracking.orderTotal,
        riderId: orderTracking.riderId,
        currentLocation: rider.currentLocation
      };
    } catch (error) {
      console.error('获取订单和定位错误:', error);
      return reply.status(500).send({ error: '获取订单和定位失败' });
    }
  });
}

export default trackingRoutes;