import React, { useState, useEffect, useRef } from 'react';
import './App.css';
import { Toast, NavBar, Button, ConfigProvider, Dialog, ProgressBar } from 'antd-mobile';
import zhCN from 'antd-mobile/es/locales/zh-CN';
import enUS from 'antd-mobile/es/locales/en-US';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import RiderLogin from './components/RiderLogin';
import AvailableOrders from './components/AvailableOrders';
import OrderDetail from './components/OrderDetail';
import RiderLocation from './components/RiderLocation';
import RiderChat from './components/RiderChat';
import DeliverMessage from './components/DeliverMessage';
import apiService from './services/api';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { PushNotifications } from '@capacitor/push-notifications';
import './i18n';
import { useTranslation } from 'react-i18next';

const WS_URL = (import.meta?.env?.VITE_WS_URL || 'wss://backend.nabitgao.com:8033');
const PUSH_ENV = (import.meta?.env?.VITE_PUSH_ENV || 'development');

function App() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [rider, setRider] = useState(null);
  const [ws, setWs] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef(null);
  const wsInitRef = useRef(false);
  const pendingPositionsRef = useRef([]);
  const [chatAlert, setChatAlert] = useState(null);
  const chatTimerRef = useRef(null);
  const [hideHeaderFullScreen, setHideHeaderFullScreen] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);

  useEffect(() => {
    try {
      const isNative = Capacitor.getPlatform() !== 'web';
      if (isNative) {
        void CapacitorUpdater.notifyAppReady();
      }
    } catch {}
  }, []);

  const checkWebUpdate = async () => {
    try {
      const isNative = Capacitor.getPlatform() !== 'web';
      if (!isNative) return;
      const localVersion = localStorage.getItem('web_version') || '';
      const res = await apiService.getWebVersion();
      const version = res?.version || '';
      const zip = (res?.zip || import.meta?.env?.VITE_WEB_ZIP_URL);
      if (!version || !zip) return;
      const key = `web_reloaded_${version}`;
      const hasReloaded = sessionStorage.getItem(key) === '1';
      if (version !== localVersion && !hasReloaded) {
        const ok = await Dialog.confirm({
          content: (t('app.updateConfirm') || `发现新版本 ${version}，是否更新？`),
          // cancelText: (t('common.later') || '稍后'),
          confirmText: (t('common.updateNow') || '立即更新')
        });
        if (!ok) return;
        setUpdateProgress(0);
        let l1 = null;
        let l2 = null;
        let l3 = null;
        try { l1 = await CapacitorUpdater.addListener?.('download', (ev) => { const p = typeof ev?.percent === 'number' ? ev.percent : null; if (p != null) setUpdateProgress(p); }); } catch {}
        try { l2 = await CapacitorUpdater.addListener?.('downloadComplete', () => { setUpdateProgress(100); }); } catch {}
        try { l3 = await CapacitorUpdater.addListener?.('downloadFailed', () => { Toast.show({ content: (t('app.updateFailed') || '下载失败'), position: 'top' }); setUpdateProgress(null); }); } catch {}
        try {
          const info = await CapacitorUpdater.download({ url: zip, version });
          const bundleId = info?.id;
          if (!bundleId) {
            throw new Error('bundleId missing from download result');
          }
          await CapacitorUpdater.set({ id: bundleId });
          localStorage.setItem('web_version', version);
          sessionStorage.setItem(key, '1');
          setUpdateProgress(null);
          await CapacitorUpdater.reload();
        } catch (err) {
          Toast.show({ content: (t('app.updateFailed') || '更新失败'), position: 'top' });
          setUpdateProgress(null);
        } finally {
          try { await l1?.remove?.(); await l2?.remove?.(); await l3?.remove?.(); } catch {}
        }
      }
    } catch (e) {
      console.log('web-update:skip', e?.message);
    }
  };

  // 检查本地存储中是否已有登录信息
  useEffect(() => {
    const savedRider = localStorage.getItem('rider');
    const savedToken = localStorage.getItem('token');
    
    if (savedRider && savedToken) {
      setRider(JSON.parse(savedRider));
      navigate('/orders', { replace: true });
    }
  }, []);

  useEffect(() => {
    void checkWebUpdate();
  }, []);

  // 建立WebSocket连接
  useEffect(() => {
    if (rider && !wsInitRef.current) {
      wsInitRef.current = true;
      connectWebSocket();
    }
  }, [rider]);

  const connectWebSocket = () => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const websocket = new WebSocket(WS_URL);
    wsRef.current = websocket;

    websocket.onopen = () => {
      console.log('WebSocket连接已建立');
      setIsConnected(true);
      
      // 发送认证消息
      const token = localStorage.getItem('token');
      if (token) {
        websocket.send(JSON.stringify({ type: 'auth', token }));
      }
      if (pendingPositionsRef.current.length > 0) {
        pendingPositionsRef.current.forEach(({ latitude, longitude }) => {
          const message = {
            type: 'riderLocationUpdate',
            riderId: rider.riderId,
            latitude: parseFloat(latitude),
            longitude: parseFloat(longitude)
          };
          websocket.send(JSON.stringify(message));
        });
        pendingPositionsRef.current = [];
      }
    };

    websocket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      console.log('收到WebSocket消息:', message);
      
      switch (message.type) {
        case 'authSuccess':
          Toast.show({ content: t('app.locationService.connected'), position: 'top' });
          break;
          
        case 'error':
          Toast.show({ content: `${t('app.locationService.error')}: ${message.message}`, position: 'top' });
          break;
        case 'chatMessage': {
          if (message.sender && message.sender !== 'customer') {
            break;
          }
          if (document.hidden) {
            break;
          }
          const content = message.message || '';
          const uuidFromServer = message.orderId;
          const name = message.customerName || t('app.customer');
          setChatAlert({ uuid: uuidFromServer, content, name });
          if (chatTimerRef.current) {
            clearTimeout(chatTimerRef.current);
          }
          chatTimerRef.current = setTimeout(() => {
            setChatAlert(null);
          }, 6000);
          break;
        }
        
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
      // 尝试重新连接
      setTimeout(() => {
        if (rider) {
          connectWebSocket();
        }
      }, 3000);
    };

    setWs(websocket);
  };

  useEffect(() => {
    const onReg = async (token) => {
      try {
        console.log('push:registration', token);
        if (token?.value) {
          localStorage.setItem('pushToken', token.value);
        }
        const hasAuth = !!(apiService.token || localStorage.getItem('token'));
        if (hasAuth) {
          await apiService.uploadPushToken(token?.value, PUSH_ENV);
        } else {
          console.log('push:registration:skipNoAuth');
        }
        Toast.show({ content: t('app.push.registered'), position: 'top' });
      } catch (e) {
        console.log('push:registration:fail', e?.message);
      }
    };
    const onErr = (err) => {
      console.log('push:registrationError', err);
      Toast.show({ content: t('app.push.failed'), position: 'top' });
    };
    const onRecv = (notification) => {
      const title = notification?.title || t('app.push.received');
      const body = notification?.body || notification?.data?.body || notification?.data?.message || '';
      const content = body ? `${title}：${body}` : title;
      Toast.show({ content, position: 'top' });
      console.log('push:received', notification);
    };
    PushNotifications.addListener('registration', onReg);
    PushNotifications.addListener('registrationError', onErr);
    PushNotifications.addListener('pushNotificationReceived', onRecv);
    PushNotifications.requestPermissions().then((result) => {
      console.log('push:permissions', result);
      if (result.receive === 'granted' || result.receive === 'prompt') {
        PushNotifications.register();
      } else {
        console.log('push:permissionDenied');
      }
    });
    return () => {
      PushNotifications.removeAllListeners();
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      const visible = !document.hidden;
      console.log('app:visibility', { visible });
      if (visible) {
        const t = localStorage.getItem('pushToken');
        const hasAuth = !!(apiService.token || localStorage.getItem('token'));
        if (t && hasAuth) {
          console.log('push:resumeRegister', { t, env: PUSH_ENV });
          void apiService.uploadPushToken(t, PUSH_ENV).catch((e) => { console.log('push:resumeRegister:fail', e?.message); });
        } else {
          console.log('push:resumeNoToken');
          Promise.resolve(PushNotifications.checkPermissions?.())
            .then((status) => {
              if (status) {
                console.log('push:resumePermissions', status);
              }
              if (!status || status.receive === 'granted') {
                PushNotifications.register();
              } else {
                return PushNotifications.requestPermissions().then((res) => {
                  console.log('push:resumeRequest', res);
                  if (res.receive === 'granted') {
                    PushNotifications.register();
                  }
                });
              }
            })
            .catch(() => {
              PushNotifications.register();
            });
        }
        void checkWebUpdate();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const sendLocationUpdate = (latitude, longitude) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      const message = {
        type: 'riderLocationUpdate',
        riderId: rider.riderId,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude)
      };
      
      wsRef.current.send(JSON.stringify(message));
      console.log('WS位置已发送', message);
      return true;
    }
    pendingPositionsRef.current.push({ latitude, longitude, ts: Date.now() });
    if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
      connectWebSocket();
    }
    // 兜底：WS不可用时也更新到后端，防止数据丢失
    void apiService.updateLocation(latitude, longitude).catch(() => {});
    return false;
  };

  const handleLogin = (riderData, token) => {
    setRider(riderData);
    localStorage.setItem('rider', JSON.stringify(riderData));
    localStorage.setItem('token', token);
    // Language is determined by system language (i18n.js), ignoring riderData.language
    const pushToken = localStorage.getItem('pushToken');
    if (pushToken) {
      console.log('push:loginRegister', { t: pushToken, env: PUSH_ENV });
      void apiService.registerPushToken(pushToken, PUSH_ENV).catch((e) => { console.log('push:loginRegister:fail', e?.message); });
    }
    Toast.show({ content: t('app.login.success'), position: 'top' });
    void checkWebUpdate();
    navigate('/orders', { replace: true });
  };

  const handleLogout = () => {
    setRider(null);
    localStorage.removeItem('rider');
    localStorage.removeItem('token');
    
    // 关闭WebSocket连接
    if (wsRef.current) {
      wsRef.current.close();
      setWs(null);
    }
    
    Toast.show({ content: t('app.login.logout'), position: 'top' });
    navigate('/login', { replace: true });
  };

  const handleOrderSelect = (order) => {
    if (order.status === 'AwaitingPickup') {
      navigate(`/orders/${order.uuid}`, { state: { order } });
    } else if (order.status === 'Delivering') {
      navigate(`/chat/${order.uuid}`, { state: { order } });
    }
  };

  const handleOrderPicked = (updatedOrder) => {
    Toast.show({ content: t('orders.pickupSuccess'), position: 'top' });
    navigate(`/orders`);
  };

  const handleDeliverOrder = async (uuid) => {
    try {
      await apiService.deliverOrder(uuid);
      Toast.show({ content: t('orders.deliveredSuccess'), position: 'top' });
      navigate('/orders');
    } catch (err) {
      Toast.show({ content: err.message || t('orders.deliveredFailed'), position: 'top' });
    }
  };

  const handleBackToOrders = () => {
    navigate('/orders');
  };


  const pathname = location.pathname;
  const title = pathname.startsWith('/orders/')
    ? t('app.title.orders')
    : pathname.startsWith('/location/')
    ? t('app.title.location')
    : pathname.startsWith('/chat/')
    ? t('app.title.chat')
    : pathname === '/orders'
    ? t('app.title.myOrders')
    : '';
  const isOrderDetail = pathname.startsWith('/orders/') && pathname !== '/orders';
  const showBack = rider && pathname !== '/orders' && pathname !== '/login' && !isOrderDetail;

  return (
    <ConfigProvider locale={i18n.language === 'en' ? enUS : zhCN} theme={{ radius: 12 }}>
      <div className="App">
        {chatAlert && (
          <div style={{ position: 'fixed', top: 'calc(env(safe-area-inset-top) + 8px)', left: 0, right: 0, display: 'flex', justifyContent: 'center', zIndex: 10000, pointerEvents: 'none' }}>
            <div
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 28, background: 'rgba(0,0,0,0.85)', color: '#fff', boxShadow: '0 8px 24px rgba(0,0,0,0.25)', backdropFilter: 'blur(8px)', maxWidth: '86%', pointerEvents: 'auto' }}
              onClick={() => navigate(`/chat/${chatAlert.uuid}`, { state: { order: { uuid: chatAlert.uuid } } })}
            >
              <span style={{ fontSize: 14 }}>{`${t('app.customer')} ${chatAlert.name}：`}</span>
              <span style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{chatAlert.content}</span>
            </div>
          </div>
        )}
        {rider && pathname !== '/login' && !isOrderDetail && !hideHeaderFullScreen && (
          <NavBar
            className="app-header"
            back={showBack ? t('app.back') : null}
            onBack={showBack ? () => navigate(-1) : null}
            right={
              <Button
                size="small"
                color="danger"
                onClick={handleLogout}
                style={{ '--background-color': '#ff6b6b' }}
              >
                {t('app.logout')}
              </Button>
            }
          >
            <div style={{ fontSize: '16px', fontWeight: 'normal' }}>
              {title}
              <div style={{ position: 'absolute', right: '60px', top: '50%', transform: 'translateY(-50%)', width: '10px', height: '10px', borderRadius: '50%', backgroundColor: isConnected ? '#2db7f5' : '#ff6b6b' }} />
            </div>
          </NavBar>
        )}

        <main className="app-main">
          {updateProgress != null && (
            <div style={{ position: 'fixed', top: 'calc(env(safe-area-inset-top) + 4px)', left: 0, right: 0, zIndex: 10000, padding: '8px 12px' }}>
              <div style={{ margin: '0 12px', background: 'rgba(0,0,0,0.75)', borderRadius: 12, padding: 12, color: '#fff' }}>
                <div style={{ fontSize: 14, marginBottom: 8 }}>{t('app.updating') || '更新下载中...'}</div>
                <ProgressBar percent={Math.max(0, Math.min(100, Number(updateProgress) || 0))} />
              </div>
            </div>
          )}
          <Routes>
            <Route path="/login" element={<RiderLogin onLogin={handleLogin} />} />
            <Route path="/" element={<Navigate to={rider ? '/orders' : '/login'} replace />} />
            <Route
              path="/orders"
              element={
                rider ? (
                  <AvailableOrders
                    riderId={rider?.riderId}
                    riderName={rider?.username || rider?.riderId}
                    onOrderSelect={handleOrderSelect}
                    isConnected={isConnected}
                    ws={ws}
                    sendLocationUpdate={sendLocationUpdate}
                    onConfirmDeliver={handleDeliverOrder}
                    onFullScreenChange={setHideHeaderFullScreen}
                  />
                ) : (
                  <Navigate to="/login" replace />
                )
              }
            />
            <Route
              path="/orders/:uuid"
              element={
                rider ? (
                  <OrderDetail
                    order={location.state?.order}
                    riderId={rider?.riderId}
                    onOrderPicked={handleOrderPicked}
                    onBack={() => navigate(-1)}
                  />
                ) : (
                  <Navigate to="/login" replace />
                )
              }
            />
            <Route
              path="/location/:uuid"
              element={
                rider ? (
                  <RiderLocation
                    order={location.state?.order}
                    riderId={rider?.riderId}
                  />
                ) : (
                  <Navigate to="/login" replace />
                )
              }
            />
            <Route
              path="/chat/:uuid"
              element={
                rider ? (
                  <RiderChat
                    order={location.state?.order}
                    riderId={rider?.riderId}
                    ws={ws}
                    isConnected={isConnected}
                    onBack={handleBackToOrders}
                  />
                ) : (
                  <Navigate to="/login" replace />
                )
              }
            />
            <Route
              path="/deliver/:uuid"
              element={
                rider ? (
                  <DeliverMessage
                    uuid={location.pathname.split('/').pop()}
                    riderId={rider?.riderId}
                    ws={ws}
                    isConnected={isConnected}
                    onBack={handleBackToOrders}
                  />
                ) : (
                  <Navigate to="/login" replace />
                )
              }
            />
          </Routes>
        </main>
      </div>
    </ConfigProvider>
  );
};

export default App;
