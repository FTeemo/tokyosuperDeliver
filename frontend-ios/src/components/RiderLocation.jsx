import React, { useState, useEffect, useRef } from 'react';
import { Geolocation } from '@capacitor/geolocation';
import { Button, Toast, List, Input, DotLoading } from 'antd-mobile';
import { LocationOutline } from 'antd-mobile-icons';

const RiderLocation = ({ order, riderId }) => {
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
      Toast.show({ content: '连接已建立', position: 'top' });
      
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
          Toast.show({ content: '认证成功', position: 'top' });
          break;
          
        case 'subscribed':
          console.log(`已订阅订单 ${message.uuid} 的位置更新`);
          Toast.show({ content: '已订阅位置更新', position: 'top' });
          break;
          
        case 'locationUpdate':
          // 收到位置更新
          setLocationUpdates(prev => [...prev, {
            id: Date.now(),
            ...message
          }]);
          break;
          
        case 'error':
          Toast.show({ content: `错误: ${message.message}`, position: 'top' });
          break;
          
        default:
          console.log('未知消息类型:', message);
      }
    };

    websocket.onerror = (error) => {
      console.error('WebSocket错误:', error);
      setIsConnected(false);
      Toast.show({ content: '连接错误', position: 'top' });
    };

    websocket.onclose = () => {
      console.log('WebSocket连接已关闭');
      setIsConnected(false);
      Toast.show({ content: '连接已断开', position: 'top' });
    };

    setWs(websocket);

    // 清理函数
    return () => {
      if (websocket) {
        websocket.close();
      }
    };
  }, [order.uuid]);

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
      
      Toast.show({ content: '位置已发送', position: 'top' });
      setSending(false);
    } else {
      Toast.show({ content: '连接未建立', position: 'top' });
    }
  };

  return (
    <div className="location-container">
      <List header="订单信息" style={{ marginBottom: '16px' }}>
        <List.Item extra={order.orderId}>
          订单号
        </List.Item>
        <List.Item extra={order.recipientAddress} wrap>
          收货地址
        </List.Item>
      </List>
      
      <List header="位置更新">
        <List.Item
          description={
            isConnected ? 
            <span style={{ color: '#2db7f5' }}>已连接</span> : 
            <span style={{ color: '#ff6b6b' }}>未连接</span>
          }
        >
          连接状态
        </List.Item>
        
        <List.Item>
          <div style={{ display: 'flex', gap: '12px', flexDirection: 'column' }}>
            <Input
              placeholder="纬度"
              value={latitude}
              onChange={setLatitude}
              type="number"
              step="0.0001"
            />
            <Input
              placeholder="经度"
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
            {sending ? <DotLoading color="white" /> : '发送位置更新'}
          </Button>
        </List.Item>
      </List>
      
      <List header={`位置更新记录 (${locationUpdates.length})`} mode="card" style={{ marginTop: '16px' }}>
        {locationUpdates.length === 0 ? (
          <List.Item>暂无位置更新记录</List.Item>
        ) : (
          locationUpdates.slice().reverse().map((update) => (
            <List.Item
              key={update.id}
              description={new Date(update.timestamp).toLocaleTimeString()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>纬度: {update.latitude}</span>
                <span>经度: {update.longitude}</span>
              </div>
              {update.type === 'sent' && (
                <div style={{ color: '#1677ff', marginTop: '4px' }}>已发送</div>
              )}
            </List.Item>
          ))
        )}
      </List>
    </div>
  );
};

export default RiderLocation;