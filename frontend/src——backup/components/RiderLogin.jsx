import React, { useState } from 'react';
import { Form, Input, Button, Toast } from 'antd-mobile';
import { EyeInvisibleOutline, EyeOutline } from 'antd-mobile-icons';
import apiService from '../services/api';

const RiderLogin = ({ onLogin }) => {
  const [riderId, setRiderId] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);

  const handleSubmit = async () => {
    if (!riderId || !password) {
      Toast.show({ content: '请输入骑手ID和密码', position: 'top' });
      return;
    }

    setLoading(true);
    
    try {
      const data = await apiService.riderLogin(riderId, password);
      onLogin(data, data.token);
    } catch (err) {
      Toast.show({ content: err.message || '登录失败', position: 'top' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-header">
        <h2>骑手登录</h2>
        <p>请输入您的骑手ID和密码</p>
      </div>
      
      <Form>
        <Form.Item label="骑手ID" name="riderId">
          <Input
            placeholder="请输入骑手ID"
            value={riderId}
            onChange={setRiderId}
            clearable
          />
        </Form.Item>
        
        <Form.Item label="密码" name="password">
          <Input
            placeholder="请输入密码"
            value={password}
            onChange={setPassword}
            clearable
            type={visible ? 'text' : 'password'}
            extra={
              <div onClick={() => setVisible(!visible)}>
                {visible ? <EyeInvisibleOutline /> : <EyeOutline />}
              </div>
            }
          />
        </Form.Item>
        
        <Button 
          block 
          type="submit" 
          color="primary" 
          loading={loading}
          onClick={handleSubmit}
          style={{ marginTop: '24px' }}
        >
          {loading ? '登录中...' : '登录'}
        </Button>
      </Form>
    </div>
  );
};

export default RiderLogin;