import React, { useState, useEffect, useRef } from 'react';
import './App.css';
import { Toast, NavBar, Button, ConfigProvider, Modal } from 'antd-mobile';
import zhCN from 'antd-mobile/es/locales/zh-CN';
import RiderLogin from './components/RiderLogin';
import AvailableOrders from './components/AvailableOrders';
import OrderDetail from './components/OrderDetail';
import apiService from './services/api';

function App() {
  const [rider, setRider] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [activeView, setActiveView] = useState('login'); // 'login', 'orders', 'orderDetail'
  const [ws, setWs] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef(null);

  // 检查本地存储中是否已有登录信息
  useEffect(() => {
    const savedRider = localStorage.getItem('rider');
    const savedToken = localStorage.getItem('token');
    
    if (savedRider && savedToken) {
      setRider(JSON.parse(savedRider));
      setActiveView('orders');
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
    setActiveView('orders');
    Toast.show({ content: '登录成功', position: 'top' });
  };

  const handleLogout = () => {
    setRider(null);
    setSelectedOrder(null);
    localStorage.removeItem('rider');
    localStorage.removeItem('token');
    setActiveView('login');
    
    // 关闭WebSocket连接
    if (wsRef.current) {
      wsRef.current.close();
      setWs(null);
    }
    
    Toast.show({ content: '已退出登录', position: 'top' });
  };

  const handleOrderSelect = (order) => {
    if (order.status === 'AwaitingPickup') {
      // 显示订单详情并确认接单
      setSelectedOrder(order);
      setActiveView('orderDetail');
    } else if (order.status === 'Delivering') {
      // 显示确认送达对话框
      Modal.confirm({
        title: '确认送达',
        content: `确认订单 ${order.orderId} 已送达吗？`,
        onConfirm: () => {
          handleDeliverOrder(order.uuid);
        }
      });
    }
  };

  const handleOrderPicked = async (order) => {
    try {
      const updatedOrder = await apiService.pickupOrder(order.uuid, rider.riderId);
      setSelectedOrder(null);
      Toast.show({ content: '接单成功', position: 'top' });
      setActiveView('orders');
    } catch (err) {
      Toast.show({ content: err.message || '接单失败', position: 'top' });
    }
  };

  const handleDeliverOrder = async (uuid) => {
    try {
      await apiService.deliverOrder(uuid);
      Toast.show({ content: '订单已标记为送达', position: 'top' });
      // 刷新订单列表
      setActiveView('orders');
    } catch (err) {
      Toast.show({ content: err.message || '标记送达失败', position: 'top' });
    }
  };

  const handleBackToOrders = () => {
    setSelectedOrder(null);
    setActiveView('orders');
  };

  return (
    <ConfigProvider locale={zhCN}>
      <div className="App">
        {rider && (
          <NavBar 
            className="app-header"
            back={activeView !== 'orders' ? '返回' : null}
            onBack={activeView !== 'orders' ? handleBackToOrders : null}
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
              {activeView === 'orders' && '我的订单'}
              {activeView === 'orderDetail' && '订单详情'}
              <div style={{ 
                position: 'absolute', 
                right: '60px', 
                top: '50%', 
                transform: 'translateY(-50%)',
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: isConnected ? '#2db7f5' : '#ff6b6b'
              }} />
            </div>
          </NavBar>
        )}

        <main className="app-main">
          {activeView === 'login' && (
            <RiderLogin onLogin={handleLogin} />
          )}

          {activeView === 'orders' && rider && (
            <AvailableOrders 
              riderId={rider?.riderId} 
              onOrderSelect={handleOrderSelect}
              ws={ws}
              isConnected={isConnected}
              sendLocationUpdate={sendLocationUpdate}
            />
          )}

          {activeView === 'orderDetail' && selectedOrder && rider && (
            <OrderDetail 
              order={selectedOrder} 
              riderId={rider?.riderId}
              onOrderPicked={handleOrderPicked}
              onBack={handleBackToOrders}
            />
          )}
        </main>
      </div>
    </ConfigProvider>
  );
}

export default App;