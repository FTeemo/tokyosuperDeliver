import React, { useState, useEffect, useRef } from 'react';
import { Geolocation } from '@capacitor/geolocation';
import { registerPlugin } from '@capacitor/core';
const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');
import { List, Card, Button, Toast, PullToRefresh, DotLoading, Dialog } from 'antd-mobile';
import apiService from '../services/api';
import { useTranslation } from 'react-i18next';

const AvailableOrders = ({ riderId, riderName, onOrderSelect, isConnected, sendLocationUpdate, ws, onConfirmDeliver }) => {
  const { t } = useTranslation();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [locationLoading, setLocationLoading] = useState(false);
  const [error, setError] = useState('');
  const [position, setPosition] = useState(null);
  const [locationError, setLocationError] = useState('');
  const bgWatchIdRef = useRef(null);
  const locationIntervalRef = useRef(null);
  const fgWatchIdRef = useRef(null);
  const lastPosRef = useRef(null);
  const needOpenSettingsRef = useRef(false);

  // ✅ 获取可接订单
  const fetchAvailableOrders = async () => {
    try {
      setLoading(true);
      setError('');
      const data = await apiService.getAvailableOrders();
      setOrders(data);
      try {
        const map = {};
        for (const o of data) {
          if (o && o.orderId) map[o.orderId] = o.uuid;
        }
        localStorage.setItem('orderIdMap', JSON.stringify(map));
      } catch {}
    } catch (err) {
      setError(err.message || t('orders.fetchFailed'));
      Toast.show({ content: err.message || t('orders.fetchFailed'), position: 'top' });
    } finally {
      setLoading(false);
    }
  };

  // ✅ 错误处理
  const handleLocationError = (error) => {
    switch (error.code) {
      case error.PERMISSION_DENIED:
        setLocationError(t('location.permissionDenied'));
        break;
      case error.POSITION_UNAVAILABLE:
        setLocationError(t('location.unavailable'));
        break;
      case error.TIMEOUT:
        setLocationError(t('location.timeout'));
        break;
      default:
        setLocationError(t('location.unknownError'));
        break;
    }
    console.error('地理定位错误:', error);
  };

  // ✅ 启动后台持续上报位置
  const startBackgroundLocation = async () => {
    if (bgWatchIdRef.current) {
      await BackgroundGeolocation.removeWatcher({ id: bgWatchIdRef.current });
      bgWatchIdRef.current = null;
    }
    bgWatchIdRef.current = await BackgroundGeolocation.addWatcher(
      {
        requestPermissions: true,
        stale: false,
        backgroundTitle: t('location.locating'),
        backgroundMessage: t('location.backgroundMessage')
      },
      async (location, error) => {
        if (error) {
          if (error.code === 'NOT_AUTHORIZED') {
            needOpenSettingsRef.current = true;
            if (!document.hidden) {
              Dialog.show({
                content: t('location.backgroundPermission'),
                actions: [{ key: 'cancel', text: t('location.cancel') }, { key: 'settings', text: t('location.settings') }],
                onAction: (action) => {
                  if (action.key === 'settings') {
                    BackgroundGeolocation.openSettings().then(() => { needOpenSettingsRef.current = false; }).catch(() => {
                      Toast.show({ content: t('location.openSettings'), position: 'top' });
                    });
                  }else if (action.key === 'cancel') {
                    Dialog.hide();
                  }
                }
              });
            }
          }
          return;
        }
        if (!location) return;
        const { latitude, longitude } = location;
        setPosition({ coords: { latitude, longitude } });
        setLocationError('');
        
        // 优化：如果是在前台，则跳过上报（交给前台的高频定时器），避免重复和性能浪费
        // 除非在后台，才由插件负责上报
        if (document.hidden) {
          // 后台：直接使用 REST API 上报，不走 WebSocket
          // 苹果后台对长连接支持不佳，HTTP 请求更可靠
          try { await apiService.updateLocation(latitude, longitude); } catch {}
        }
      }
    );
  };

  const stopBackgroundLocation = async () => {
    if (bgWatchIdRef.current) {
      await BackgroundGeolocation.removeWatcher({ id: bgWatchIdRef.current });
      bgWatchIdRef.current = null;
    }
  };

  // ✅ 前台每3秒通过WS上报
  const startForegroundInterval = () => {
    if (locationIntervalRef.current) {
      clearInterval(locationIntervalRef.current);
    }
    locationIntervalRef.current = setInterval(async () => {
      try {
        const coords = lastPosRef.current;
        if (coords && typeof coords.latitude === 'number' && typeof coords.longitude === 'number') {
          const { latitude, longitude } = coords;
          const ok = sendLocationUpdate(latitude, longitude);
          console.log('前台WS发送', ok, latitude, longitude);
          setLocationError('');
        } else {
          const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 6000 });
          if (pos && pos.coords) {
            lastPosRef.current = pos.coords;
            setPosition(pos);
            setLocationError('');
            const { latitude, longitude } = pos.coords;
            const ok = sendLocationUpdate(latitude, longitude);
            console.log('前台WS发送', ok, latitude, longitude);
          }
        }
      } catch (error) {
        setLocationError(t('location.fetchFailed'));
      }
    }, 3000);
  };

  const stopForegroundInterval = () => {
    if (locationIntervalRef.current) {
      clearInterval(locationIntervalRef.current);
      locationIntervalRef.current = null;
    }
  };

  const startForegroundWatch = async () => {
    if (fgWatchIdRef.current) {
      await Geolocation.clearWatch({ id: fgWatchIdRef.current });
      fgWatchIdRef.current = null;
    }
    try {
      fgWatchIdRef.current = await Geolocation.watchPosition({ enableHighAccuracy: true }, (pos) => {
        if (pos && pos.coords) {
          lastPosRef.current = pos.coords;
          setPosition(pos);
          setLocationError('');
        }
      });
    } catch {}
  };

  const stopForegroundWatch = async () => {
    if (fgWatchIdRef.current) {
      await Geolocation.clearWatch({ id: fgWatchIdRef.current });
      fgWatchIdRef.current = null;
    }
  };

  const sendOnce = async () => {
    try {
      const coords = lastPosRef.current;
      if (coords && typeof coords.latitude === 'number' && typeof coords.longitude === 'number') {
        const ok = sendLocationUpdate(coords.latitude, coords.longitude);
        if (!ok) {
          await apiService.updateLocation(coords.latitude, coords.longitude);
        }
        return;
      }
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 });
      if (pos && pos.coords) {
        lastPosRef.current = pos.coords;
        setPosition(pos);
        setLocationError('');
        const ok = sendLocationUpdate(pos.coords.latitude, pos.coords.longitude);
        if (!ok) {
          await apiService.updateLocation(pos.coords.latitude, pos.coords.longitude);
        }
      }
    } catch {}
  };

  // ✅ 初始化加载订单，并始终保持后台定位开启（保活关键）
  useEffect(() => {
    fetchAvailableOrders();
    startBackgroundLocation(); // 组件加载即启动，永不停止，防止切后台时被系统挂起
    return () => {
      stopBackgroundLocation();
    };
  }, []);

  // ✅ 根据前后台状态切换：只控制前台定时器，不再开关后台定位
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        // 切后台：停止前台定时器和普通定位，后台定位早已在运行中
        stopForegroundInterval();
        stopForegroundWatch();
      } else {
        // 切前台：启动前台定时器和普通定位（用于UI高频刷新）
        startForegroundWatch();
        startForegroundInterval();
        void sendOnce();
        
        // 检查权限提示逻辑
        if (needOpenSettingsRef.current) {
          Dialog.show({
            content: t('location.backgroundPermission'),
            actions: [{ key: 'cancel', text: t('location.cancel') }, { key: 'settings', text: t('location.settings') }],
            onAction: (action) => {
              if (action.key === 'settings') {
                BackgroundGeolocation.openSettings().then(() => { needOpenSettingsRef.current = false; }).catch(() => {
                  Toast.show({ content: t('location.openSettings'), position: 'top' });
                });
              } else if (action.key === 'cancel') {
                Dialog.hide();
              }
            }
          });
        }
      }
    };

    // 初始化执行一次
    handleVisibilityChange();

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopForegroundInterval();
      stopForegroundWatch();
      // 注意：这里不要 stopBackgroundLocation，它只在组件卸载时停止
    };
  }, [isConnected]);

  // ✅ 监听服务端订单通知（厨房完成、状态变更）
  useEffect(() => {
    if (!ws) return;
    const handler = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'orderAvailable' || msg.type === 'orderStatusUpdate') {
          fetchAvailableOrders();
          if (msg.type === 'orderAvailable') {
            Toast.show({ content: `${t('orders.newOrder')}: ${msg.order.orderId}`, position: 'top' });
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
      Toast.show({ content: t('app.locationService.disconnected'), position: 'top' });
      return;
    }

    setLocationLoading(true);
    try {
      const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
      const { latitude, longitude } = position.coords;
      setPosition(position);
      sendLocationUpdate(latitude, longitude);
      Toast.show({ content: t('orders.manualLocationUpdate'), position: 'top' });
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
      case 'AwaitingPickup': return t('orders.status.awaitingPickup');
      case 'Delivering': return t('orders.status.delivering');
      case 'Delivered': return t('orders.status.delivered');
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

  const joinedChatRef = useRef(new Set());

  useEffect(() => {
    if (!ws) return;
    for (const o of deliveringOrders) {
      if (o?.uuid && !joinedChatRef.current.has(o.uuid)) {
        try {
          ws.send(JSON.stringify({ type: 'fetchChatHistory', orderId: o.uuid }));
          joinedChatRef.current.add(o.uuid);
        } catch {}
      }
    }
  }, [ws, deliveringOrders]);

  return (
    <div className="orders-container" style={{ 
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      display: 'flex', 
      flexDirection: 'column',
      backgroundColor: '#f5f5f5',
      overflow: 'hidden',
      overscrollBehaviorY: 'none'
    }}>
      <div style={{ 
        padding: '12px', 
        paddingTop: 'calc(57px + env(safe-area-inset-top))',
        backgroundColor: 'white', 
        zIndex: 100, 
        flexShrink: 0, 
        boxShadow: '0 2px 8px rgba(0,0,0,0.05)' 
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div>{t('app.locationService.connected')}: {isConnected ? t('app.locationService.connected') : t('app.locationService.disconnected')}</div>
            <div style={{ fontSize: '12px', color: '#666' }}>
              {t('orders.rider')}: {riderName || riderId}
            </div>
            <div style={{ fontSize: '12px', color: '#666' }}>
              {t('location.status')}: {isConnected ? 
                <span style={{ color: '#2db7f5' }}>{t('app.locationService.reporting')}</span> : 
                <span style={{ color: '#ff6b6b' }}>{t('app.locationService.disconnected')}</span>}
            </div>
            {position && (
              <div style={{ fontSize: '12px', color: '#666' }}>
                {t('orders.currentLocation')}: {position.coords.latitude.toFixed(4)}, {position.coords.longitude.toFixed(4)}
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
            {locationLoading ? <DotLoading color="white" /> : t('orders.updateLocation')}
          </Button>
        </div>
      </div>
      
      <div className="no-scrollbar" style={{ 
        flex: 1, 
        overflowY: 'auto', 
        WebkitOverflowScrolling: 'touch',
        paddingBottom: 'calc(20px + env(safe-area-inset-bottom))',
        overscrollBehaviorY: 'none'
      }}>
        <PullToRefresh 
          onRefresh={handleRefresh}
          refreshing={loading}
        >
          <div style={{ padding: '12px' }}>
            {/* 待接单订单 */}
            <List style={{ marginBottom: '12px'}}>
            <div style={{ 
              padding: '12px 16px', 
              backgroundColor: '#fffbe6', 
              color: '#faad14', 
              fontWeight: 'bold',
              borderRadius: '8px',
              marginBottom: '8px',
              display: 'flex',
              alignItems: 'center'
            }}>
              <div style={{ width: '4px', height: '16px', backgroundColor: '#faad14', marginRight: '8px', borderRadius: '2px' }}></div>
              {t('orders.status.awaitingPickup')} ({pendingOrders.length})
            </div>
            
          {pendingOrders.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#999' }}>
              {t('orders.emptyPending')}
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
                    <div className="order-id">{t('orders.orderId')}: {order.orderId}</div>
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
                    <span className="detail-label">{t('orders.customer')}:</span>
                    <span className="detail-value">{order.customerName}</span>
                  </div>
                  
                  <div className="detail-item">
                    <span className="detail-label">{t('orders.address')}:</span>
                    <span className="detail-value">{order.recipientAddress}</span>
                  </div>
                </div>
                
                <div className="order-actions">
                  <Button 
                    block 
                    color="primary" 
                    size="small"
                  >
                    {t('orders.confirmPickup')}
                  </Button>
                </div>
              </Card>
            ))
          )}
        </List>
        
        {/* 配送中订单 */}
        <List>
        <div style={{ 
          padding: '12px 16px', 
          backgroundColor: '#e6f7ff', 
          color: '#1677ff', 
          fontWeight: 'bold',
          borderRadius: '8px',
          marginBottom: '8px',
          display: 'flex',
          alignItems: 'center'
        }}>
          <div style={{ width: '4px', height: '16px', backgroundColor: '#1677ff', marginRight: '8px', borderRadius: '2px' }}></div>
          {t('orders.status.delivering')} ({deliveringOrders.length})
        </div>
        
          {deliveringOrders.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#999' }}>
              {t('orders.emptyDelivering')}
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
                    <div className="order-id">{t('orders.orderId')}: {order.orderId}</div>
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
                    <span className="detail-label">{t('orders.customer')}:</span>
                    <span className="detail-value">{order.customerName}</span>
                  </div>
                  
                  <div className="detail-item">
                    <span className="detail-label">{t('orders.address')}:</span>
                    <span className="detail-value">{order.recipientAddress}</span>
                  </div>
                </div>
                
                <div className="order-actions" style={{ display: 'flex', gap: 8 }}>
                  <Button 
                    size="small"
                    color="success"
                    style={{ flex: 1 }}
                    onClick={() => onConfirmDeliver && onConfirmDeliver(order.uuid)}
                  >
                    {t('orders.confirmDeliver')}
                  </Button>
                  <Button 
                    size="small" 
                    color="primary" 
                    style={{ flex: 1 }}
                    onClick={() => onOrderSelect(order)}
                  >
                    {t('orders.enterChat')}
                  </Button>
                </div>
              </Card>
            ))
          )}
        </List>
          </div>
        </PullToRefresh>
      </div>
    </div>
  );
};

export default AvailableOrders;