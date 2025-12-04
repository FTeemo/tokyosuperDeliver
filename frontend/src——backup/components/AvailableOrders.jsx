import React, { useState, useEffect, useRef } from 'react';
import { List, Card, Button, Toast, PullToRefresh, DotLoading } from 'antd-mobile';
import apiService from '../services/api';

const AvailableOrders = ({ riderId, riderName, onOrderSelect, isConnected, sendLocationUpdate, ws }) => {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [locationLoading, setLocationLoading] = useState(false);
  const [error, setError] = useState('');
  const [position, setPosition] = useState(null);
  const [locationError, setLocationError] = useState('');
  const locationIntervalRef = useRef(null);

  // ✅ 获取可接订单
  const fetchAvailableOrders = async () => {
    try {
      setLoading(true);
      setError('');
      const data = await apiService.getAvailableOrders();
      setOrders(data);
    } catch (err) {
      setError(err.message || '获取订单失败');
      Toast.show({ content: err.message || '获取订单失败', position: 'top' });
    } finally {
      setLoading(false);
    }
  };

  // ✅ 错误处理
  const handleLocationError = (error) => {
    switch (error.code) {
      case error.PERMISSION_DENIED:
        setLocationError('用户拒绝了地理定位请求');
        break;
      case error.POSITION_UNAVAILABLE:
        setLocationError('位置信息不可用');
        break;
      case error.TIMEOUT:
        setLocationError('获取位置信息超时');
        break;
      default:
        setLocationError('获取位置时发生未知错误');
        break;
    }
    console.error('地理定位错误:', error);
  };

  // ✅ 启动每秒上报位置
  const startLocationReporting = () => {
    if (locationIntervalRef.current) {
      clearInterval(locationIntervalRef.current);
    }

    if (!navigator.geolocation) {
      setLocationError('您的浏览器不支持地理定位');
      return;
    }

    locationIntervalRef.current = setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          setPosition(pos);
          setLocationError('');

          if (isConnected) {
            sendLocationUpdate(latitude, longitude);
            console.log(`📡 每秒上报位置: ${latitude}, ${longitude}`);
          }
        },
        (error) => {
          handleLocationError(error);
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        }
      );
    }, 5000);
  };

  // ✅ 初始化加载订单
  useEffect(() => {
    fetchAvailableOrders();
  }, []);

  // ✅ 当 isConnected 改变或刷新页面后，自动恢复位置上报
  useEffect(() => {
    startLocationReporting();
    return () => {
      if (locationIntervalRef.current) {
        clearInterval(locationIntervalRef.current);
      }
    };
  }, [isConnected]); // ← 当连接状态变化或刷新时会重新启动

  // ✅ 监听服务端订单通知（厨房完成、状态变更）
  useEffect(() => {
    if (!ws) return;
    const handler = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'orderAvailable' || msg.type === 'orderStatusUpdate') {
          fetchAvailableOrders();
          if (msg.type === 'orderAvailable') {
            Toast.show({ content: `新订单可接：${msg.order.orderId}`, position: 'top' });
          }
        }
      } catch {}
    };
    ws.addEventListener('message', handler);
    return () => ws.removeEventListener('message', handler);
  }, [ws]);

  // ✅ 手动上报按钮
  const handleSendLocation = async () => {
    if (!isConnected) {
      Toast.show({ content: '位置服务未连接', position: 'top' });
      return;
    }

    setLocationLoading(true);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          setPosition(position);
          sendLocationUpdate(latitude, longitude);
          Toast.show({ content: '已手动上报位置', position: 'top' });
        },
        (error) => {
          handleLocationError(error);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    } finally {
      setLocationLoading(false);
    }
  };

  // ✅ 下拉刷新
  const handleRefresh = async () => {
    await fetchAvailableOrders();
  };

  const getStatusText = (status) => {
    switch (status) {
      case 'AwaitingPickup': return '待接单';
      case 'Delivering': return '配送中';
      case 'Delivered': return '已送达';
      default: return status;
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'AwaitingPickup': return '#faad14';
      case 'Delivering': return '#1677ff';
      case 'Delivered': return '#52c41a';
      default: return '#666';
    }
  };

  const pendingOrders = orders.filter(order => order.status === 'AwaitingPickup');
  const deliveringOrders = orders.filter(order => order.status === 'Delivering');

  return (
    <div className="orders-container">
      <div style={{ padding: '12px', backgroundColor: 'white', marginBottom: '12px', borderRadius: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div>
            <div>位置服务: {isConnected ? '已连接' : '未连接'}</div>
            <div style={{ fontSize: '12px', color: '#666' }}>
              配送员: {riderName || riderId}
            </div>
            <div style={{ fontSize: '12px', color: '#666' }}>
              状态: {isConnected ? 
                <span style={{ color: '#2db7f5' }}>持续上报中</span> : 
                <span style={{ color: '#ff6b6b' }}>未连接</span>}
            </div>
            {position && (
              <div style={{ fontSize: '12px', color: '#666' }}>
                当前位置: {position.coords.latitude.toFixed(4)}, {position.coords.longitude.toFixed(4)}
              </div>
            )}
            {locationError && (
              <div style={{ fontSize: '12px', color: '#ff6b6b' }}>
                {locationError}
              </div>
            )}
          </div>
          <Button 
            size="small" 
            color="primary" 
            onClick={handleSendLocation}
            loading={locationLoading}
          >
            {locationLoading ? <DotLoading color="white" /> : '更新位置'}
          </Button>
        </div>
      </div>
      
      <PullToRefresh 
        onRefresh={handleRefresh}
        refreshing={loading}
      >
        {/* 待接单订单 */}
        <List header={`待接单 (${pendingOrders.length})`}>
          {pendingOrders.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#999' }}>
              暂无待接单订单
            </div>
          ) : (
            pendingOrders.map((order) => (
              <Card 
                key={order.uuid} 
                className="order-card"
                onClick={() => onOrderSelect(order)}
              >
                <div className="order-header">
                  <div>
                    <div className="order-id">订单号: {order.orderId}</div>
                    <div className="order-amount">¥{order.orderTotal}</div>
                  </div>
                  <div 
                    style={{ 
                      color: getStatusColor(order.status),
                      fontWeight: 'bold',
                      fontSize: '14px'
                    }}
                  >
                    {getStatusText(order.status)}
                  </div>
                </div>
                
                <div className="order-details">
                  <div className="detail-item">
                    <span className="detail-label">商品:</span>
                    <span className="detail-value">{order.itemsSummary}</span>
                  </div>
                  
                  <div className="detail-item">
                    <span className="detail-label">地址:</span>
                    <span className="detail-value">{order.recipientAddress}</span>
                  </div>
                </div>
                
                <div className="order-actions">
                  <Button 
                    block 
                    color="primary" 
                    size="small"
                  >
                    确认接单
                  </Button>
                </div>
              </Card>
            ))
          )}
        </List>
        
        {/* 配送中订单 */}
        <List header={`配送中 (${deliveringOrders.length})`}>
          {deliveringOrders.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#999' }}>
              暂无配送中订单
            </div>
          ) : (
            deliveringOrders.map((order) => (
              <Card 
                key={order.uuid} 
                className="order-card"
                onClick={() => onOrderSelect(order)}
                clickable
              >
                <div className="order-header">
                  <div>
                    <div className="order-id">订单号: {order.orderId}</div>
                    <div className="order-amount">¥{order.orderTotal}</div>
                  </div>
                  <div 
                    style={{ 
                      color: getStatusColor(order.status),
                      fontWeight: 'bold',
                      fontSize: '14px'
                    }}
                  >
                    {getStatusText(order.status)}
                  </div>
                </div>
                
                <div className="order-details">
                  <div className="detail-item">
                    <span className="detail-label">商品:</span>
                    <span className="detail-value">{order.itemsSummary}</span>
                  </div>
                  
                  <div className="detail-item">
                    <span className="detail-label">地址:</span>
                    <span className="detail-value">{order.recipientAddress}</span>
                  </div>
                </div>
                
                <div className="order-actions">
                  <Button 
                    block 
                    color="primary" 
                    size="small"
                  >
                    点击与客户聊天
                  </Button>
                </div>
              </Card>
            ))
          )}
        </List>
      </PullToRefresh>
    </div>
  );
};

export default AvailableOrders;