import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ConfigProvider, TabBar, NavBar, Input, Button, Toast } from 'antd-mobile';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function useQuery() {
  return useMemo(() => new URLSearchParams(window.location.search), []);
}

function App() {
  const query = useQuery();
  const navigate = useNavigate();
  const location = useLocation();
  const uuid = query.get('uuid');
  const apiKey = query.get('api_key');
  const token = query.get('token');

  const API_BASE_URL = (import.meta?.env?.VITE_API_BASE_URL || 'https://backend.nabitgao.com:8033/api/v1');
  const WS_URL = (import.meta?.env?.VITE_WS_URL || 'wss://backend.nabitgao.com:8033');

  const [ws, setWs] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef(null);
  const [orderStatus, setOrderStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const pollRef = useRef(null);

  useEffect(() => {
    if (!uuid) {
      Toast.show({ content: '缺少订单跟踪ID (uuid)', position: 'top' });
      setLoading(false);
      return;
    }
    const fetchStatus = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/location/${uuid}`);
        const data = await res.json();
        if (data && typeof data.status === 'string') {
          setOrderStatus(data.status);
        }
      } catch {} finally {
        setLoading(false);
      }
    };
    fetchStatus();
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    pollRef.current = setInterval(fetchStatus, 5000);
    return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
  }, [uuid, API_BASE_URL]);

  useEffect(() => {
    if (orderStatus === 'Delivered') {
      if (location.pathname.startsWith('/map')) {
        navigate(`/chat${location.search}`, { replace: true });
      }
    }
  }, [orderStatus, location.pathname]);
  useEffect(() => {
    const connect = () => {
      const socket = new WebSocket(WS_URL);
      wsRef.current = socket;
      socket.onopen = () => {
        setIsConnected(true);
        const authMessage = apiKey
          ? { type: 'auth', apiKey }
          : token
          ? { type: 'auth', token }
          : { type: 'auth', token: token || '' };
        socket.send(JSON.stringify(authMessage));
      };
      socket.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'authSuccess') {
          const subscribe = { type: 'subscribe', uuid };
          socket.send(JSON.stringify(subscribe));
        }
        if (msg.type === 'orderStatusUpdate' && msg.order && typeof msg.order.status === 'string') {
          setOrderStatus(msg.order.status);
        }
        if (msg.type === 'error' || msg.type === 'authError') {
          Toast.show({ content: msg.message || '连接错误', position: 'top' });
        }
      };
      socket.onerror = () => setIsConnected(false);
      socket.onclose = () => {
        setIsConnected(false);
        setTimeout(() => {
          if (uuid) connect();
        }, 3000);
      };
      setWs(socket);
    };
    connect();
    return () => {
      if (wsRef.current) {
        try { wsRef.current.close(); } catch {}
      }
    };
  }, [uuid, apiKey, token]);

  const pathname = location.pathname;
  const activeKey = pathname.startsWith('/chat') ? 'chat' : 'map';

  if (loading) {
    return (
      <div className="full-screen-center">
        <div style={{ color: '#999' }}>加载中...</div>
      </div>
    );
  }

  return (
    <ConfigProvider theme={{ radius: 12 }}>
      <div className="app-root">
        <NavBar back={null} style={{ background: '#fff' }}>
          <div style={{ fontSize: 16 }}>订单跟踪</div>
        </NavBar>
        <div style={{ flex: 1, overflow: 'hidden' }}>
          <Routes>
            <Route path="/" element={<Navigate to={(orderStatus !== 'Delivered' ? `/map${location.search}` : `/chat${location.search}`)} replace />} />
            <Route path="/map" element={orderStatus !== 'Delivered' ? <MapView ws={ws} isConnected={isConnected} /> : <Navigate to={`/chat${location.search}`} replace />} />
            <Route path="/chat" element={<ChatView ws={ws} uuid={uuid} isConnected={isConnected} orderStatus={orderStatus} />} />
          </Routes>
        </div>
        <TabBar safeArea activeKey={activeKey} onChange={key => navigate(key === 'map' ? `/map${location.search}` : `/chat${location.search}`)}>
          {orderStatus !== 'Delivered' && <TabBar.Item key="map" title="地图" icon={<span>🗺️</span>} />}
          <TabBar.Item key="chat" title="聊天" icon={<span>💬</span>} />
        </TabBar>
      </div>
    </ConfigProvider>
  );
}

function MapView({ ws, isConnected }) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const riderMarkerRef = useRef(null);
  const userMarkerRef = useRef(null);
  const geoWatchIdRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const userIconRef = useRef(null);

  useEffect(() => {
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
      iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
      shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
    });
    const sid = 'user-pulse-style';
    if (!document.getElementById(sid)) {
      const style = document.createElement('style');
      style.id = sid;
      style.textContent = `
        .user-pulse-marker { position: relative; width: 24px; height: 24px; }
        .user-pulse-marker .dot { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); width: 12px; height: 12px; border-radius: 50%; background: #fa8c16; box-shadow: 0 0 0 2px rgba(250,140,22,0.35); }
        .user-pulse-marker .pulse { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); width: 24px; height: 24px; border-radius: 50%; background: rgba(250,140,22,0.25); animation: userPulse 1.6s ease-out infinite; }
        @keyframes userPulse { 0% { transform: translate(-50%,-50%) scale(0.6); opacity: 0.9; } 100% { transform: translate(-50%,-50%) scale(1.8); opacity: 0; } }
      `;
      document.head.appendChild(style);
    }
    const map = L.map(mapContainerRef.current).setView([35.6895, 139.6917], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    mapRef.current = map;
    setMapReady(true);
    return () => map.remove();
  }, []);

  useEffect(() => {
    if (!ws) return;
    const handler = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'locationUpdate') {
          const { latitude, longitude } = msg;
          if (typeof latitude !== 'number' || typeof longitude !== 'number') return;
          if (!riderMarkerRef.current) {
            riderMarkerRef.current = L.marker([latitude, longitude]).addTo(mapRef.current);
            mapRef.current.setView([latitude, longitude], 15);
          } else {
            riderMarkerRef.current.setLatLng([latitude, longitude]);
          }
        }
      } catch {}
    };
    ws.addEventListener('message', handler);
    return () => ws.removeEventListener('message', handler);
  }, [ws]);

  useEffect(() => {
    if (!mapReady) return;
    if (!navigator.geolocation) return;
    geoWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const latlng = [latitude, longitude];
        if (!userMarkerRef.current) {
          if (!userIconRef.current) {
            userIconRef.current = L.divIcon({
              className: 'user-pulse-marker',
              html: '<span class="pulse"></span><span class="dot"></span>',
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            });
          }
          userMarkerRef.current = L.marker(latlng, { icon: userIconRef.current }).addTo(mapRef.current);
          mapRef.current.setView(latlng, 15);
        } else {
          userMarkerRef.current.setLatLng(latlng);
        }
      },
      () => {},
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
    return () => {
      if (geoWatchIdRef.current) navigator.geolocation.clearWatch(geoWatchIdRef.current);
    };
  }, [mapReady]);

  return (
    <div style={{ height: '100%', padding: '12px' }}>
      <div style={{ height: '100%', borderRadius: 12, overflow: 'hidden', boxShadow: '0 6px 16px rgba(0,0,0,0.06)' }} ref={mapContainerRef} />
    </div>
  );
}

function ChatView({ ws, uuid, isConnected, orderStatus }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');

  useEffect(() => {
    if (!ws || !uuid) return;
    const handler = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'chatHistory') {
          setMessages(msg.messages || []);
        } else if (msg.type === 'chatMessage') {
          setMessages(prev => [...prev, msg]);
        } else if (msg.type === 'messageSent') {
          setInput('');
        }
      } catch {}
    };
    ws.addEventListener('message', handler);
    const sendFetch = () => {
      try {
        ws.send(JSON.stringify({ type: 'fetchChatHistory', orderId: uuid }));
      } catch {}
    };
    if (ws.readyState === WebSocket.OPEN) {
      sendFetch();
    } else {
      const onOpen = () => sendFetch();
      ws.addEventListener('open', onOpen, { once: true });
      return () => {
        ws.removeEventListener('message', handler);
        ws.removeEventListener('open', onOpen);
      };
    }
    return () => ws.removeEventListener('message', handler);
  }, [ws, uuid]);

  const send = () => {
    if (orderStatus === 'Delivered') return;
    const text = input.trim();
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    const payload = { type: 'chatMessage', orderId: uuid, message: text, timestamp: Date.now() };
    setMessages(prev => [...prev, { ...payload, sender: 'customer' }]);
    ws.send(JSON.stringify(payload));
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', padding: '12px' }}>
      <div style={{ flex: 1, overflowY: 'auto', background: '#fff', borderRadius: 12, padding: 12, boxShadow: '0 6px 16px rgba(0,0,0,0.06)' }}>
        {messages.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#999' }}>暂无消息</div>
        ) : (
          messages.map((m, idx) => {
            const msg = m.message || '';
            const isImage = typeof msg === 'string' && msg.startsWith('data:image/');
            return (
              <div key={idx} style={{ display: 'flex', justifyContent: (m.sender === 'customer' ? 'flex-end' : 'flex-start'), marginBottom: 8 }}>
                <div style={{ maxWidth: '78%', padding: '10px 12px', borderRadius: 18, background: (m.sender === 'customer' ? '#52c41a' : '#f0f0f0'), color: (m.sender === 'customer' ? '#fff' : '#333') }}>
                  {isImage ? (
                    <img alt="图片" src={msg} style={{ maxWidth: '100%', borderRadius: 8 }} />
                  ) : (
                    <div style={{ whiteSpace: 'pre-wrap' }}>{msg}</div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      {orderStatus !== 'Delivered' && (
        <div style={{ display: 'flex', gap: 8, paddingTop: 12 }}>
          <Input value={input} onChange={setInput} placeholder="输入消息..." clearable style={{ flex: 1 }} />
          <Button color="primary" onClick={send}>发送</Button>
        </div>
      )}
    </div>
  );
}

export default App;
