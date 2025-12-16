import React, { useEffect, useState, useRef } from 'react';
import { Button, Toast, Tag, TextArea } from 'antd-mobile';
import apiService from '../services/api';

const DeliverMessage = ({ uuid, ws, isConnected, riderId, onBack }) => {
  const [photo, setPhoto] = useState('');
  const [text, setText] = useState('');
  const [quickMessages, setQuickMessages] = useState([]);
  const [adding, setAdding] = useState('');
  const mountedRef = useRef(false);

  useEffect(() => {
    try {
      const p = localStorage.getItem('deliverPhotoBase64') || '';
      setPhoto(p);
    } catch {}
  }, []);

  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;
    (async () => {
      try {
        const res = await apiService.getQuickMessages();
        setQuickMessages(res.quickMessages || []);
      } catch {}
    })();
  }, []);

  const sendWsMessage = (message) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      Toast.show({ content: '连接不可用', position: 'top' });
      return false;
    }
    try {
      ws.send(JSON.stringify({ type: 'chatMessage', orderId: uuid, message, timestamp: Date.now() }));
      return true;
    } catch (e) {
      Toast.show({ content: e?.message || '发送失败', position: 'top' });
      return false;
    }
  };

  const handleComplete = async () => {
    try {
      if (photo) {
        sendWsMessage(photo);
      }
      const t = (text || '').trim();
      if (t) {
        sendWsMessage(t);
      }
      await apiService.deliverOrder(uuid, 'LeftAtPlace');
      Toast.show({ content: '已送达（指定位置），消息已发送', position: 'top' });
      try { localStorage.removeItem('deliverPhotoBase64'); } catch {}
      onBack && onBack();
    } catch (e) {
      Toast.show({ content: e?.message || '完成失败', position: 'top' });
    }
  };

  const addQuickMessage = async () => {
    const t = (adding || '').trim();
    if (!t) return;
    try {
      const res = await apiService.addQuickMessage(t);
      setQuickMessages(res.quickMessages || []);
      setAdding('');
      Toast.show({ content: '快捷消息已添加', position: 'top' });
    } catch (e) {
      Toast.show({ content: e?.message || '添加失败', position: 'top' });
    }
  };

  return (
    <div style={{ padding: 12 }}>
      <div style={{ marginBottom: 12 }}>
        {photo ? (
          <img alt="配送照片" src={photo} style={{ width: '100%', borderRadius: 12 }} />
        ) : (
          <div style={{ color: '#999' }}>未拍照</div>
        )}
      </div>
      <div style={{ marginBottom: 12 }}>
        <div style={{ marginBottom: 8, fontSize: 14, color: '#666' }}>快捷消息</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {quickMessages.map((m, idx) => (
            <Tag key={idx} onClick={() => setText((prev) => (prev ? prev + '\n' + m : m))}>
              {m}
            </Tag>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'flex-start' }}>
        <TextArea
          value={adding}
          onChange={setAdding}
          placeholder="添加快捷消息"
          autoSize={{ minRows: 2, maxRows: 6 }}
          style={{ flex: 1, border: '1px solid #1677ff', borderRadius: 8 }}
        />
        <Button color="primary" onClick={addQuickMessage}>添加</Button>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <TextArea
          value={text}
          onChange={setText}
          placeholder="输入要发送给顾客的消息"
          autoSize={{ minRows: 3, maxRows: 8 }}
          style={{ flex: 1, border: '1px solid #1677ff', borderRadius: 8 }}
        />
        <Button color="success" onClick={handleComplete}>完成</Button>
      </div>
    </div>
  );
};

export default DeliverMessage;
