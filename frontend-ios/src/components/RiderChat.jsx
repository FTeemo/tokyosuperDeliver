import React, { useState, useEffect, useRef } from 'react';
import { Button, Toast, Input } from 'antd-mobile';
import { SendOutline } from 'antd-mobile-icons';
import { useTranslation } from 'react-i18next';

const RiderChat = ({ order, riderId, ws, isConnected, onBack }) => {
  const { t } = useTranslation();
  const [chatMessages, setChatMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [chatHistoryLoaded, setChatHistoryLoaded] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const messagesEndRef = useRef(null);

  // 监听WebSocket消息
  useEffect(() => {
    if (!ws) return;

    const handleMessage = (event) => {
      const message = JSON.parse(event.data);
      
      switch (message.type) {
        case 'chatMessage':
          setChatMessages(prev => [...prev, {
            id: Date.now(),
            sender: message.sender || 'customer',
            message: message.message,
            timestamp: message.timestamp
          }]);
          break;
          
        case 'chatHistory':
          // 收到聊天历史记录
          setChatMessages(message.messages.map(msg => ({
            id: msg._id,
            ...msg
          })));
          setChatHistoryLoaded(true);
          break;
          
        case 'messageSent':
          // 消息发送成功
          setNewMessage('');
          break;
          
        default:
          break;
      }
    };

    ws.addEventListener('message', handleMessage);
    
    if (order && order.uuid && isConnected) {
      ws.send(JSON.stringify({ type: 'fetchChatHistory', orderId: order.uuid }));
    }

    return () => {
      ws.removeEventListener('message', handleMessage);
    };
  }, [ws, order, isConnected]);

  // 滚动到最新消息
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const handler = () => {
      const offset = (window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(offset > 0 ? offset : 0);
    };
    vv.addEventListener('resize', handler);
    vv.addEventListener('scroll', handler);
    handler();
    return () => {
      vv.removeEventListener('resize', handler);
      vv.removeEventListener('scroll', handler);
    };
  }, []);

  // 发送聊天消息
  const sendChatMessage = () => {
    if (!newMessage.trim()) return;
    
    if (ws && ws.readyState === WebSocket.OPEN) {
      const message = {
        type: 'chatMessage',
        orderId: order.uuid,
        message: newMessage,
        timestamp: Date.now()
      };
      setChatMessages(prev => [...prev, {
        id: message.timestamp,
        sender: 'rider',
        message: newMessage,
        timestamp: message.timestamp
      }]);
      ws.send(JSON.stringify(message));
    } else {
      Toast.show({ content: t('app.locationService.disconnected'), position: 'top' });
    }
  };

  // 处理回车键发送消息
  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  };


  return (
    <div className="chat-container">
      <div className="chat-messages">
        {!chatHistoryLoaded ? (
          <div className="chat-empty">{t('chat.loading')}</div>
        ) : chatMessages.length === 0 ? (
          <div className="chat-empty">{t('chat.empty')}</div>
        ) : (
          chatMessages.map((msg) => {
            const m = msg.message || '';
            const isImage = typeof m === 'string' && m.startsWith('data:image/');
            return (
              <div
                key={msg.id}
                className={msg.sender === 'rider' ? 'chat-row chat-row-right' : 'chat-row chat-row-left'}
              >
                <div className={msg.sender === 'rider' ? 'chat-bubble chat-bubble-right' : 'chat-bubble chat-bubble-left'}>
                  {isImage ? (
                    <img alt="图片" src={m} style={{ maxWidth: '100%', borderRadius: 8 }} />
                  ) : (
                    <div className="chat-text">{m}</div>
                  )}
                  <div className="chat-time">{new Date(msg.timestamp).toLocaleTimeString()}</div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      <div
        className="chat-input-bar"
        style={{
          position: 'fixed',
          left: '8px',
          right: '8px',
          bottom: `calc(${keyboardOffset}px + env(safe-area-inset-bottom, 0px))`,
          zIndex: 1000
        }}
      >
        <Input
          placeholder={t('chat.placeholder')}
          value={newMessage}
          onChange={setNewMessage}
          onKeyPress={handleKeyPress}
          style={{ flex: 1 }}
        />
        <Button color="primary" onClick={sendChatMessage} disabled={!isConnected || !newMessage.trim()}>
          <SendOutline />
        </Button>
      </div>
    </div>
  );
};

export default RiderChat;
