import React, { useEffect, useState, useRef } from 'react';
import { Button, Toast, Tag, TextArea } from 'antd-mobile';
import { useTranslation } from 'react-i18next';
import apiService from '../services/api';

const DeliverMessage = ({ uuid, ws, isConnected, riderId, onBack }) => {
  const { t } = useTranslation();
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
      Toast.show({ content: t('deliver.wsUnavailable'), position: 'top' });
      return false;
    }
    try {
      ws.send(JSON.stringify({ type: 'chatMessage', orderId: uuid, message, timestamp: Date.now() }));
      return true;
    } catch (e) {
      Toast.show({ content: e?.message || t('deliver.sendFailed'), position: 'top' });
      return false;
    }
  };

  const handleComplete = async () => {
    try {
      if (photo) {
        sendWsMessage(photo);
      }
      const trimmedText = (text || '').trim();
      if (trimmedText) {
        sendWsMessage(trimmedText);
      }
      await apiService.deliverOrder(uuid, 'LeftAtPlace');
      Toast.show({ content: t('deliver.deliveredAndSent'), position: 'top' });
      try { localStorage.removeItem('deliverPhotoBase64'); } catch {}
      onBack && onBack();
    } catch (e) {
      Toast.show({ content: e?.message || t('deliver.completeFailed'), position: 'top' });
    }
  };

  const addQuickMessage = async () => {
    const trimmed = (adding || '').trim();
    if (!trimmed) return;
    try {
      const res = await apiService.addQuickMessage(trimmed);
      setQuickMessages(res.quickMessages || []);
      setAdding('');
      Toast.show({ content: t('deliver.quickAdded'), position: 'top' });
    } catch (e) {
      Toast.show({ content: e?.message || t('deliver.addFailed'), position: 'top' });
    }
  };

  return (
    <div style={{ padding: 12 }}>
      <div style={{ marginBottom: 12 }}>
        {photo ? (
          <img alt={t('deliver.photoAlt') || 'Photo'} src={photo} style={{ width: '100%', borderRadius: 12 }} />
        ) : (
          <div style={{ color: '#999' }}>{t('deliver.noPhoto')}</div>
        )}
      </div>
      <div style={{ marginBottom: 12 }}>
        <div style={{ marginBottom: 8, fontSize: 14, color: '#666' }}>{t('deliver.quickTitle')}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%', maxWidth: 'calc(100vw - env(safe-area-inset-left) - env(safe-area-inset-right) - 24px)', margin: '0 auto' }}>
          {quickMessages.map((m, idx) => (
            <Tag key={idx} style={{ whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere', maxWidth: '100%' }} onClick={() => setText((prev) => (prev ? prev + '\n' + m : m))}>
              {m}
            </Tag>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'flex-start' }}>
        <TextArea
          value={adding}
          onChange={setAdding}
          placeholder={t('deliver.addQuickPlaceholder')}
          autoSize={{ minRows: 2, maxRows: 6 }}
          style={{ flex: 1, border: '1px solid #1677ff', borderRadius: 8 }}
        />
        <Button color="primary" onClick={addQuickMessage}>{t('deliver.addQuickButton')}</Button>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <TextArea
          value={text}
          onChange={setText}
          placeholder={t('deliver.enterMessagePlaceholder')}
          autoSize={{ minRows: 3, maxRows: 8 }}
          style={{ flex: 1, border: '1px solid #1677ff', borderRadius: 8 }}
        />
        <Button color="success" onClick={handleComplete}>{t('deliver.completeButton')}</Button>
      </div>
    </div>
  );
};

export default DeliverMessage;
