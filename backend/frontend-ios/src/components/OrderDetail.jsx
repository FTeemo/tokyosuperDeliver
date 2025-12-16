import React, { useState } from 'react';
import { Button, Toast, Modal, List } from 'antd-mobile';
import { useTranslation } from 'react-i18next';
import apiService from '../services/api';

const OrderDetail = ({ order, riderId, onOrderPicked, onBack }) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);

  const handlePickup = async () => {
    Modal.confirm({
      title: t('orders.pickupConfirmTitle'),
      content: t('orders.pickupConfirmContent'),
      onConfirm: async () => {
        setLoading(true);
        
        try {
          const updatedOrder = await apiService.pickupOrder(order.uuid, riderId);
          if (!updatedOrder || updatedOrder.error || updatedOrder.status !== 'Delivering' || updatedOrder.uuid !== order.uuid) {
            Toast.show({ content: (updatedOrder && updatedOrder.error) || t('orders.pickupFailed'), position: 'top' });
            return;
          }
          onOrderPicked(updatedOrder);
        } catch (err) {
          Toast.show({ content: (err && err.message) || t('orders.pickupFailed'), position: 'top' });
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
          <span style={{ marginRight: '4px' }}>&lt;</span> {t('app.back')}
        </div>
        <div style={{ fontSize: '16px', fontWeight: 'bold' }}>{t('app.title.orders')}</div>
        <div style={{ width: '60px', textAlign: 'right' }}>
          <Button size='mini' color='danger' onClick={() => {
             localStorage.removeItem('rider');
             localStorage.removeItem('token');
             window.location.reload();
          }}>{t('app.logout')}</Button>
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
            {t('orders.orderId')}
          </List.Item>
          <List.Item extra={order.customerName}>
            {t('orders.customerName')}
          </List.Item>
          <List.Item extra={`¥${order.orderTotal}`}>
            {t('orders.amount')}
          </List.Item>
          <List.Item extra={order.itemsSummary} wrap>
            {t('orders.items')}
          </List.Item>
          <List.Item extra={order.recipientAddress} wrap>
            {t('orders.recipientAddress')}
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
            {loading ? t('orders.pickingUp') : t('orders.confirmPickup')}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default OrderDetail;
