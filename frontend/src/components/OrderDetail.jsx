import React, { useState } from 'react';
import { Button, Toast, Modal, List } from 'antd-mobile';
import apiService from '../services/api';

const OrderDetail = ({ order, riderId, onOrderPicked, onBack }) => {
  const [loading, setLoading] = useState(false);

  const handlePickup = async () => {
    Modal.confirm({
      title: '确认接单',
      content: '您确认要接取此订单吗？',
      onConfirm: async () => {
        setLoading(true);
        
        try {
          const updatedOrder = await apiService.pickupOrder(order.uuid, riderId);
          if (!updatedOrder || updatedOrder.error || updatedOrder.status !== 'Delivering' || updatedOrder.uuid !== order.uuid) {
            Toast.show({ content: (updatedOrder && updatedOrder.error) || '接单失败', position: 'top' });
            return;
          }
          onOrderPicked(updatedOrder);
        } catch (err) {
          Toast.show({ content: (err && err.message) || '接单失败', position: 'top' });
        } finally {
          setLoading(false);
        }
      }
    });
  };

  return (
    <div className="order-detail-container">
      <List header="订单详情">
        <List.Item extra={order.orderId}>
          订单号
        </List.Item>
        <List.Item extra={order.customerName}>
          客户姓名
        </List.Item>
        <List.Item extra={`¥${order.orderTotal}`}>
          订单总额
        </List.Item>
        <List.Item extra={order.itemsSummary} wrap>
          商品详情
        </List.Item>
        <List.Item extra={order.recipientAddress} wrap>
          收货地址
        </List.Item>
      </List>
      
      <div className="order-actions">
        <Button 
          block 
          color="primary" 
          loading={loading}
          onClick={handlePickup}
          size="large"
        >
          {loading ? '接单中...' : '确认接单'}
        </Button>
      </div>
    </div>
  );
};

export default OrderDetail;
