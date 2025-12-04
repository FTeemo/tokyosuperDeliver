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
    <div className="order-detail-container" style={{ 
      display: 'flex', 
      flexDirection: 'column', 
      backgroundColor: '#f5f5f5',
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      overflow: 'hidden',
      overscrollBehaviorY: 'none'
    }}>
      <div style={{ 
        padding: '12px', 
        paddingTop: 'calc(12px + env(safe-area-inset-top))',
        backgroundColor: 'white', 
        zIndex: 100, 
        flexShrink: 0, 
        boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <div onClick={onBack} style={{ fontSize: '16px', color: '#1677ff', display: 'flex', alignItems: 'center' }}>
          <span style={{ marginRight: '4px' }}>&lt;</span> 返回
        </div>
        <div style={{ fontSize: '16px', fontWeight: 'bold' }}>订单详情</div>
        <div style={{ width: '60px', textAlign: 'right' }}>
          <Button size='mini' color='danger' onClick={() => {
             localStorage.removeItem('rider');
             localStorage.removeItem('token');
             window.location.reload();
          }}>登出</Button>
        </div>
      </div>

      <div className="no-scrollbar" style={{ 
        flex: 1, 
        overflowY: 'auto', 
        WebkitOverflowScrolling: 'touch',
        padding: '12px',
        paddingBottom: 'calc(20px + env(safe-area-inset-bottom))',
        overscrollBehaviorY: 'none'
      }}>
        <List style={{ borderRadius: '12px', overflow: 'hidden', marginBottom: '16px' }}>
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
    </div>
  );
};

export default OrderDetail;
