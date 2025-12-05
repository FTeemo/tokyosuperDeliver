import React, { useState, useEffect, useRef } from 'react';
import { Geolocation } from '@capacitor/geolocation';
import { Button, Toast, List, Input, DotLoading } from 'antd-mobile';
import { LocationOutline } from 'antd-mobile-icons';
import { useTranslation } from 'react-i18next';

const RiderLocation = ({ order, riderId }) => {
  const { t } = useTranslation();
  const [latitude, setLatitude] = useState(35.6895);
  const [longitude, setLongitude] = useState(139.6917);
  const [ws, setWs] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [locationUpdates, setLocationUpdates] = useState([]);
  const [sending, setSending] = useState(false);
  const wsRef = useRef(null);

  useEffect(() => {
    // 连接到WebSocket服务器
    const websocket = new WebSocket('ws://localhost:3000');
    wsRef.current = websocket;

    websocket.onopen = () => {
      console.log('WebSocket连接已建立');
      setIsConnected(true);
      Toast.show({ content: t('app.locationService.connected'), position: 'top' });
      
      // 发送认证消息
      const token = localStorage.getItem('token');
      if (token) {
        websocket.send(JSON.stringify({ type: 'auth', token }));
      }
    };

    websocket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      console.log('收到WebSocket消息:', message);
      
      switch (message.type) {
        case 'authSuccess':
          // 认证成功后订阅订单位置更新
          websocket.send(JSON.stringify({ 
            type: 'subscribe', 
            uuid: order.uuid 
          }));
          Toast.show({ content: t('app.login.success'), position: 'top' });
          break;
          
        case 'subscribed':
          console.log(`已订阅订单 ${message.uuid} 的位置更新`);
          // Toast.show({ content: '已订阅位置更新', position: 'top' });
          break;
          
        case 'locationUpdate':
          // 收到位置更新
          setLocationUpdates(prev => [...prev, {
            id: Date.now(),
            ...message
          }]);
          break;
          
        case 'error':
          Toast.show({ content: `${t('app.locationService.error')}: ${message.message}`, position: 'top' });
          break;
          
        default:
          console.log('未知消息类型:', message);
      }
    };

    websocket.onerror = (error) => {
      console.error('WebSocket错误:', error);
      setIsConnected(false);
      Toast.show({ content: t('app.locationService.error'), position: 'top' });
    };

    websocket.onclose = () => {
      console.log('WebSocket连接已关闭');
      setIsConnected(false);
      Toast.show({ content: t('app.locationService.disconnected'), position: 'top' });
    };

    setWs(websocket);

    // 清理函数
    return () => {
      if (websocket) {
        websocket.close();
      }
    };
  }, [order.uuid, t]);

  const sendLocationUpdate = async () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setSending(true);
      let lat = parseFloat(latitude);
      let lng = parseFloat(longitude);
      try {
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
        setLatitude(lat);
        setLongitude(lng);
      } catch {}
      const message = { type: 'riderLocationUpdate', riderId: riderId, latitude: lat, longitude: lng };
      wsRef.current.send(JSON.stringify(message));
      
      // 添加到本地更新列表
      setLocationUpdates(prev => [...prev, {
        id: Date.now(),
        type: 'sent',
        uuid: order.uuid,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        timestamp: Date.now()
      }]);
      
      Toast.show({ content: t('orders.manualLocationUpdate'), position: 'top' });
      setSending(false);
    } else {
      Toast.show({ content: t('app.locationService.disconnected'), position: 'top' });
    }
  };

  return (
    <div className="location-container">
      <List header={t('app.title.orders')} style={{ marginBottom: '16px' }}>
        <List.Item extra={order.orderId}>
          {t('orders.orderId')}
        </List.Item>
        <List.Item extra={order.recipientAddress} wrap>
          {t('orders.recipientAddress')}
        </List.Item>
      </List>
      
      <List header={t('app.title.location')}>
        <List.Item
          description={
            isConnected ? 
            <span style={{ color: '#2db7f5' }}>{t('app.locationService.connected')}</span> : 
            <span style={{ color: '#ff6b6b' }}>{t('app.locationService.disconnected')}</span>
          }
        >
          {t('location.status')}
        </List.Item>
        
        <List.Item>
          <div style={{ display: 'flex', gap: '12px', flexDirection: 'column' }}>
            <Input
              placeholder={t('location.latitude')}
              value={latitude}
              onChange={setLatitude}
              type="number"
              step="0.0001"
            />
            <Input
              placeholder={t('location.longitude')}
              value={longitude}
              onChange={setLongitude}
              type="number"
              step="0.0001"
            />
          </div>
        </List.Item>
        
        <List.Item>
          <Button 
            block 
            color="primary" 
            loading={sending}
            onClick={sendLocationUpdate}
            disabled={!isConnected}
            size="large"
          >
            {sending ? <DotLoading color="white" /> : t('location.sendUpdate')}
          </Button>
        </List.Item>
      </List>
      
      <List header={`${t('location.history')} (${locationUpdates.length})`} mode="card" style={{ marginTop: '16px' }}>
        {locationUpdates.length === 0 ? (
          <List.Item>{t('location.noHistory')}</List.Item>
        ) : (
          locationUpdates.slice().reverse().map((update) => (
            <List.Item
              key={update.id}
              description={new Date(update.timestamp).toLocaleTimeString()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{t('location.latitude')}: {update.latitude}</span>
                <span>{t('location.longitude')}: {update.longitude}</span>
              </div>
              {update.type === 'sent' && (
                <div style={{ color: '#1677ff', marginTop: '4px' }}>{t('location.sent')}</div>
              )}
            </List.Item>
          ))
        )}
      </List>
    </div>
  );
};

export default RiderLocation;