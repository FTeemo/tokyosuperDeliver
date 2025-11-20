import React, { useState, useEffect, useRef } from 'react';
import './App.css';
import { Toast, NavBar, Button, ConfigProvider, Modal } from 'antd-mobile';
import zhCN from 'antd-mobile/es/locales/zh-CN';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import RiderLogin from './components/RiderLogin';
import AvailableOrders from './components/AvailableOrders';
import OrderDetail from './components/OrderDetail';
import RiderLocation from './components/RiderLocation';
import RiderChat from './components/RiderChat';
import apiService from './services/api';
import { PushNotifications } from '@capacitor/push-notifications';

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [rider, setRider] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [activeView, setActiveView] = useState('login'); // 'login', 'orders', 'orderDetail', 'location', 'chat'
  const [ws, setWs] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef(null);

  // 检查本地存储中是否已有登录信息
  useEffect(() => {
    const savedRider = localStorage.getItem('rider');
    const savedToken = localStorage.getItem('token');
    
    if (savedRider && savedToken) {
      setRider(JSON.parse(savedRider));
      navigate('/orders', { replace: true });
    }
  }, []);

  // 建立WebSocket连接
  useEffect(() => {
    if (rider && !ws) {
      connectWebSocket();
    }

    // 清理函数
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [rider]);

  const connectWebSocket = () => {
    const websocket = new WebSocket('ws://localhost:3000');
    wsRef.current = websocket;

    websocket.onopen = () => {
      console.log('WebSocket连接已建立');
      setIsConnected(true);
      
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
          Toast.show({ content: '位置服务已连接', position: 'top' });
          break;
          
        case 'error':
          Toast.show({ content: `连接错误: ${message.message}`, position: 'top' });
          break;
          
        default:
          console.log('未知消息类型:', message);
      }
    };

    websocket.onerror = (error) => {
      console.error('WebSocket错误:', error);
      setIsConnected(false);
      Toast.show({ content: '位置服务连接错误', position: 'top' });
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
    PushNotifications.requestPermissions().then((result) => {
      if (result.receive === 'granted') {
        PushNotifications.register();
      }
    });
    const onReg = async (token) => {
      try {
        if (token?.value) {
          localStorage.setItem('pushToken', token.value);
        }
        await apiService.registerPushToken(token?.value);
        Toast.show({ content: '推送已注册', position: 'top' });
      } catch {}
    };
    const onErr = () => {
      Toast.show({ content: '推送注册失败', position: 'top' });
    };
    const onRecv = (notification) => {
      Toast.show({ content: notification?.title || '收到推送', position: 'top' });
    };
    PushNotifications.addListener('registration', onReg);
    PushNotifications.addListener('registrationError', onErr);
    PushNotifications.addListener('pushNotificationReceived', onRecv);
    return () => {
      PushNotifications.removeAllListeners();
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
      return true;
    }
    return false;
  };

  const handleLogin = (riderData, token) => {
    setRider(riderData);
    localStorage.setItem('rider', JSON.stringify(riderData));
    localStorage.setItem('token', token);
    const t = localStorage.getItem('pushToken');
    if (t) {
      void apiService.registerPushToken(t).catch(() => {});
    }
    Toast.show({ content: '登录成功', position: 'top' });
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
    
    Toast.show({ content: '已退出登录', position: 'top' });
    navigate('/login', { replace: true });
  };

  const handleOrderSelect = (order) => {
    if (order.status === 'AwaitingPickup') {
      navigate(`/orders/${order.uuid}`, { state: { order } });
    } else if (order.status === 'Delivering') {
      navigate(`/chat/${order.uuid}`, { state: { order } });
    }
  };

  const handleOrderPicked = async (order) => {
    try {
      const updatedOrder = await apiService.pickupOrder(order.uuid, rider.riderId);
      Toast.show({ content: '接单成功', position: 'top' });
      navigate(`/location/${updatedOrder.uuid}`, { state: { order: updatedOrder } });
    } catch (err) {
      Toast.show({ content: err.message || '接单失败', position: 'top' });
    }
  };

  const handleDeliverOrder = async (uuid) => {
    try {
      await apiService.deliverOrder(uuid);
      Toast.show({ content: '订单已标记为送达', position: 'top' });
      navigate('/orders');
    } catch (err) {
      Toast.show({ content: err.message || '标记送达失败', position: 'top' });
    }
  };

  const handleBackToOrders = () => {
    navigate('/orders');
  };

  // 处理标签页切换
  const handleTabChange = (key) => {
    setActiveView(key);
  };

  const pathname = location.pathname;
  const title = pathname.startsWith('/orders/')
    ? '订单详情'
    : pathname.startsWith('/location/')
    ? '位置更新'
    : pathname.startsWith('/chat/')
    ? '聊天'
    : pathname === '/orders'
    ? '我的订单'
    : '';
  const showBack = rider && pathname !== '/orders' && pathname !== '/login';

  return (
    <ConfigProvider locale={zhCN} theme={{ radius: 12 }}>
      <div className="App">
        {rider && pathname !== '/login' && (
          <NavBar
            className="app-header"
            back={showBack ? '返回' : null}
            onBack={showBack ? () => navigate(-1) : null}
            right={
              <Button
                size="small"
                color="danger"
                onClick={handleLogout}
                style={{ '--background-color': '#ff6b6b' }}
              >
                登出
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
          </Routes>
        </main>
      </div>
    </ConfigProvider>
  );
};

export default App;