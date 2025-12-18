import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Geolocation } from '@capacitor/geolocation';
import { registerPlugin } from '@capacitor/core';
const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');
import { List, Card, Button, Toast, PullToRefresh, DotLoading, Dialog } from 'antd-mobile';
import { CameraOutline, LeftOutline } from 'antd-mobile-icons';
import apiService from '../services/api';
import { useTranslation } from 'react-i18next';

const AvailableOrders = ({ riderId, riderName, onOrderSelect, isConnected, sendLocationUpdate, ws, onConfirmDeliver, onFullScreenChange }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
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
                closeOnAction: true,
                actions: [{ key: 'cancel', text: t('location.cancel') }, { key: 'settings', text: t('location.settings') }],
                onAction: (action) => {
                  if (action.key === 'settings') {
                    BackgroundGeolocation.openSettings().then(() => { needOpenSettingsRef.current = false; }).catch(() => {
                      Toast.show({ content: t('location.openSettings'), position: 'top' });
                    });
                  }else if (action.key === 'cancel') {
                    Dialog.clear();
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
            closeOnAction: true,
            actions: [{ key: 'cancel', text: t('location.cancel') }, { key: 'settings', text: t('location.settings') }],
            onAction: (action) => {
              if (action.key === 'settings') {
                BackgroundGeolocation.openSettings().then(() => { needOpenSettingsRef.current = false; }).catch(() => {
                  Toast.show({ content: t('location.openSettings'), position: 'top' });
                });
              } else if (action.key === 'cancel') {
                Dialog.clear();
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

  const handleDeliverDialog = (order) => {
    Dialog.show({
      content: t('orders.deliverMethod') || '选择送达方式',
      closeOnAction: true,
      closeOnMaskClick: true,
      actions: [
        { key: 'face', text: (t('orders.deliverFace') || '当面交付'), onClick: async () => {
          try {
            await apiService.deliverOrder(order.uuid, 'FaceToFace');
            Toast.show({ content: (t('orders.deliveredSuccess') || '已送达'), position: 'top' });
            Dialog.clear();
            await fetchAvailableOrders();
          } catch (e) {
            Toast.show({ content: e?.message || '送达失败', position: 'top' });
            Dialog.clear();
          }
        } },
        { key: 'place', text: (t('orders.deliverPlace') || '放置送达'), onClick: async () => {
          Dialog.clear();
          await openDeliveryCamera(order);
        } }
      ]
    });
  };

  const openDeliveryCamera = async (order) => {
    deliveryOrderRef.current = order;
    setDeliveryOpen(true);
    onFullScreenChange && onFullScreenChange(true);
    await initDeliveryCamera();
  };

  const initDeliveryCamera = async () => {
    try {
      if (deliveryStreamRef.current) {
        deliveryStreamRef.current.getTracks().forEach((t) => t.stop());
        deliveryStreamRef.current = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      deliveryStreamRef.current = stream;
      if (deliveryVideoRef.current) {
        deliveryVideoRef.current.srcObject = stream;
        await deliveryVideoRef.current.play?.();
      }
    } catch (e) {
      Toast.show({ content: (t('orders.cameraError') || '相机错误') + ': ' + (e?.message || ''), position: 'top' });
      setDeliveryOpen(false);
    }
  };

  const closeDeliveryCamera = () => {
    setDeliveryOpen(false);
    onFullScreenChange && onFullScreenChange(false);
    if (deliveryStreamRef.current) {
      deliveryStreamRef.current.getTracks().forEach((t) => t.stop());
      deliveryStreamRef.current = null;
    }
    deliveryOrderRef.current = null;
  };

  const captureDeliveryPhoto = async () => {
    try {
      const video = deliveryVideoRef.current;
      if (!video) return;
      const canvas = deliveryCanvasRef.current || document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0);
      const base64 = canvas.toDataURL('image/jpeg', 0.85);
      try { localStorage.setItem('deliverPhotoBase64', base64); } catch {}
      Toast.show({ content: (t('orders.photoSaved') || '已拍照'), position: 'top' });
      const order = deliveryOrderRef.current;
      closeDeliveryCamera();
      if (order && order.uuid) {
        navigate(`/deliver/${order.uuid}`, { state: { order } });
      }
    } catch (e) {
      Toast.show({ content: e?.message || '拍照失败', position: 'top' });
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
  const fileInputRef = useRef(null);
  const currentOrderForOCRRef = useRef(null);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const overlayRef = useRef(null);

  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const deliveryVideoRef = useRef(null);
  const deliveryStreamRef = useRef(null);
  const deliveryOrderRef = useRef(null);
  const deliveryCanvasRef = useRef(null);

  const openOcrPage = () => {
    setOcrOpen(true);
    onFullScreenChange && onFullScreenChange(true);
    initCamera();
  };

  const triggerOCRCapture = (order) => {
    currentOrderForOCRRef.current = order;
    openOcrPage();
  };

const onFileSelected = async (e) => {
  try {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const order = currentOrderForOCRRef.current;
    if (!order) return;
    Toast.show({ content: t('orders.recognizing') || '识别中...', position: 'top' });
    const res = await apiService.recognizeReceipt(file);
    const text = res?.text || '';
    const lines = text.toLowerCase().replace('\n', ' ').replace(' ','');
    // const orderId = lines
    //   .map((line) => (line.includes('-') ? line : null))
    //   .filter(Boolean)[0] || text;
    const orderId = lines.split('tokyosuper')[1].trim().split('#')[1].trim().split('=')[0].trim().split('配')[0].trim();
    if (text) {
      Toast.show({ content: (t('orders.ocrResult') || '识别结果') + ': ' + String(text).slice(0, 80), position: 'top' });
    }
    await apiService.pickupByOrderId(orderId);
    Toast.show({ content: t('orders.pickupSuccess') || '已取餐', position: 'top' });
    await fetchAvailableOrders();
  } catch (err) {
    Toast.show({ content: err?.message || '操作失败', position: 'top' });
  }
};

  const initCamera = async () => {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play?.();
      }
    } catch (e) {
      Toast.show({ content: (t('orders.cameraError') || '相机错误') + ': ' + (e?.message || ''), position: 'top' });
      setOcrOpen(false);
    }
  };

  const closeOcr = () => {
    setOcrOpen(false);
    onFullScreenChange && onFullScreenChange(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    currentOrderForOCRRef.current = null;
  };

  const captureAndScan = async () => {
    try {
      if (!videoRef.current || !canvasRef.current || !overlayRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      const overlayRect = overlayRef.current.getBoundingClientRect();
      const videoRect = video.getBoundingClientRect();
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const ew = videoRect.width;
      const eh = videoRect.height;
      const scale = Math.max(ew / vw, eh / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const ox = (dw - ew) / 2;
      const oy = (dh - eh) / 2;
      const sx = ((overlayRect.left - videoRect.left) + ox) / scale;
      const sy = ((overlayRect.top - videoRect.top) + oy) / scale;
      const sWidth = overlayRect.width / scale;
      const sHeight = overlayRect.height / scale;
      canvas.width = sWidth;
      canvas.height = sHeight;
      ctx.drawImage(video, sx, sy, sWidth, sHeight, 0, 0, sWidth, sHeight);
      setOcrLoading(true);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      const res = await apiService.recognizeReceipt(new File([blob], 'capture.jpg', { type: 'image/jpeg' }));
      const text = res?.text || '';
      if (text) {
        Toast.show({ content: (t('orders.ocrResult') || '识别结果') + ': ' + String(text).slice(0, 80), position: 'top' });
      }
      await apiService.pickupByOrderId(text);
      Toast.show({ content: t('orders.pickupSuccess') || '已取餐', position: 'top' });
      await fetchAvailableOrders();
      // 保持拍照页面开启，支持连续识别
    } catch (e) {
      Toast.show({ content: e?.message || '识别失败', position: 'top' });
    } finally {
      setOcrLoading(false);
    }
  };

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

  useEffect(() => {
    return () => {
      onFullScreenChange && onFullScreenChange(false);
    };
  }, []);

  return (
    <>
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
            {locationLoading ? <DotLoading color="white" /> : t('location.sendUpdate')}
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
                alignItems: 'center',
                justifyContent: 'space-between'
              }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <div style={{ width: '4px', height: '16px', backgroundColor: '#faad14', marginRight: '8px', borderRadius: '2px' }}></div>
                  {t('orders.status.awaitingPickup')} ({pendingOrders.length})
                </div>
                <Button size="small" color="primary" onClick={openOcrPage}><CameraOutline /></Button>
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
                  {order.phone && (
                    <div className="detail-item">
                      <span className="detail-label">{t('orders.phone')}:</span>
                      <span className="detail-value">{order.phone}</span>
                    </div>
                  )}
                </div>
                
                <div className="order-actions" style={{ display: 'flex', gap: 8 }}>
                  <Button 
                    size="small"
                    color="warning"
                    style={{ flex: 1 }}
                    onClick={(e) => { 
                      e.stopPropagation(); 
                      if (order.phone) {
                        window.location.href = `tel:${order.phone}`; 
                      } else {
                        Toast.show({ content: t('orders.noPhone'), position: 'top' });
                      }
                    }}
                  >
                    {t('orders.callCustomer')}
                  </Button>
                  <Button 
                    size="small"
                    color="primary" 
                    style={{ flex: 1 }}
                    onClick={async (e) => { 
                      e.stopPropagation(); 
                      try {
                        await apiService.pickupOrder(order.uuid, riderId);
                        Toast.show({ content: t('orders.pickupSuccess'), position: 'top' });
                        await fetchAvailableOrders();
                      } catch (err) {
                        Toast.show({ content: err?.message || t('orders.pickupFailed'), position: 'top' });
                      }
                    }}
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
                  {order.phone && (
                    <div className="detail-item">
                      <span className="detail-label">{t('orders.phone')}:</span>
                      <span className="detail-value">{order.phone}</span>
                    </div>
                  )}
                </div>
                
                <div className="order-actions" style={{ display: 'flex', gap: 8 }}>
                  <Button 
                    size="small"
                    color="warning"
                    style={{ flex: 1 }}
                    onClick={(e) => { 
                      e.stopPropagation(); 
                      if (order.phone) {
                        window.location.href = `tel:${order.phone}`; 
                      } else {
                        Toast.show({ content: t('orders.noPhone'), position: 'top' });
                      }
                    }}
                  >
                    {t('orders.callCustomer')}
                  </Button>
                  <Button 
                    size="small"
                    color="success"
                    style={{ flex: 1 }}
                    onClick={(e) => { e.stopPropagation(); handleDeliverDialog(order); }}
                  >
                    {t('orders.confirmDeliver')}
                  </Button>
                  <Button 
                    size="small" 
                    color="primary" 
                    style={{ flex: 1 }}
                    onClick={(e) => { e.stopPropagation(); onOrderSelect(order); }}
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
      {/* 隐藏的拍照/选择图片输入 */}
      <input 
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={onFileSelected}
      />
    </div>
    {ocrOpen && (
      <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 10001, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <div ref={overlayRef} style={{ position: 'absolute', width: '70%', maxWidth: 600, aspectRatio: '3 / 1', border: '2px dashed #00d1b2', borderRadius: 8, boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)' }} />
          <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 12px)', left: '12px', zIndex: 1001 }}>
            <Button color="default" onClick={closeOcr}><LeftOutline /> {t('app.back')}</Button>
          </div>
          <div style={{ position: 'absolute', bottom: 'calc(24px + env(safe-area-inset-bottom))', left: 0, right: 0, display: 'flex', gap: 12, justifyContent: 'center', padding: '0 24px' }}>
            <Button color="primary" style={{ flex: 1 }} loading={ocrLoading} onClick={captureAndScan}><CameraOutline /></Button>
          </div>
          <canvas ref={canvasRef} style={{ display: 'none' }} />
        </div>
      </div>
    )}
    {deliveryOpen && (
      <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 10001, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <video ref={deliveryVideoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 12px)', left: '12px', zIndex: 1001 }}>
            <Button color="default" onClick={closeDeliveryCamera}><LeftOutline /> {t('app.back')}</Button>
          </div>
          <div style={{ position: 'absolute', bottom: 'calc(24px + env(safe-area-inset-bottom))', left: 0, right: 0, display: 'flex', gap: 12, justifyContent: 'center', padding: '0 24px' }}>
            <Button color="primary" style={{ flex: 1 }} onClick={captureDeliveryPhoto}><CameraOutline /></Button>
          </div>
          <canvas ref={deliveryCanvasRef} style={{ display: 'none' }} />
        </div>
      </div>
    )}
    </>
  );
};

export default AvailableOrders;
