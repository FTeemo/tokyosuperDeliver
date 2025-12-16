import React, { useState } from 'react';
import { Form, Input, Button, Toast, Selector } from 'antd-mobile';
import { EyeInvisibleOutline, EyeOutline } from 'antd-mobile-icons';
import apiService from '../services/api';
import { useTranslation } from 'react-i18next';

const RiderLogin = ({ onLogin }) => {
  const { t } = useTranslation();
  const [riderId, setRiderId] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);

  const handleSubmit = async () => {
    if (!riderId || !password) {
      Toast.show({ content: t('app.login.subtitle'), position: 'top' });
      return;
    }
    
    setLoading(true);
    try {
      const data = await apiService.riderLogin(riderId, password);
      onLogin(data, data.token);
    } catch (err) {
      Toast.show({ content: err.message || t('api.error.login'), position: 'top' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-header">
        <h2>{t('app.login.title')}</h2>
        <p>{t('app.login.subtitle')}</p>
      </div>
      
      <Form>
        <Form.Item label={t('app.login.riderId')} name="riderId">
          <Input
            placeholder={t('app.login.riderIdPlaceholder')}
            value={riderId}
            onChange={setRiderId}
            clearable
          />
        </Form.Item>
        
        <Form.Item label={t('app.login.password')} name="password">
          <Input
            placeholder={t('app.login.passwordPlaceholder')}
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
          {loading ? t('app.login.loggingIn') : t('app.login.loginButton')}
        </Button>
      </Form>
    </div>
  );
};

export default RiderLogin;