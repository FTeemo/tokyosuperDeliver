import i18n from '../i18n';

const API_BASE_URL = (import.meta?.env?.VITE_API_BASE_URL || 'https://backend.nabitgao.com:8033/api/v1');

class ApiService {
  constructor() {
    this.token = localStorage.getItem('token') || null;
  }

  setToken(token) {
    this.token = token;
    localStorage.setItem('token', token);
  }

  removeToken() {
    this.token = null;
    localStorage.removeItem('token');
  }

  getAuthHeaders() {
    return {
      'Content-Type': 'application/json',
      ...(this.token && { 'Authorization': `Bearer ${this.token}` })
    };
  }

  async uploadPushToken(deviceToken, pushEnv) {
    const envVal = pushEnv || (import.meta?.env?.VITE_PUSH_ENV || 'development');
    console.log('uploadPushToken:start', { deviceToken, pushEnv: envVal });
    const response = await fetch(`${API_BASE_URL}/rider/push/register`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ deviceToken, pushEnv: envVal })
    });
    if (!response.ok) {
      console.log('uploadPushToken:fail', { status: response.status });
      throw new Error(i18n.t('api.error.uploadPushToken'));
    }
    const data = await response.json();
    console.log('uploadPushToken:ok', data);
    return data;
  }

  async registerPushToken(deviceToken, pushEnv) {
    return this.uploadPushToken(deviceToken, pushEnv);
  }

  async updateLocation(latitude, longitude) {
    const response = await fetch(`${API_BASE_URL}/rider/location/update`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ latitude, longitude })
    });
    if (!response.ok) {
      throw new Error(i18n.t('api.error.updateLocation'));
    }
    return await response.json();
  }

  // 骑手登录
  async riderLogin(riderId, password) {
    const response = await fetch(`${API_BASE_URL}/rider/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ riderId, password })
    });

    if (!response.ok) {
      throw new Error(i18n.t('api.error.login'));
    }

    const data = await response.json();
    this.setToken(data.token);
    return data;
  }

  // 获取可接订单
  async getAvailableOrders() {
    const response = await fetch(`${API_BASE_URL}/rider/orders/available`, {
      method: 'GET',
      headers: this.getAuthHeaders()
    });

    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
        throw new Error(i18n.t('api.error.auth'));
      }
      throw new Error(i18n.t('api.error.fetchOrders'));
    }

    return await response.json();
  }

  // 骑手接单
  async pickupOrder(uuid, riderId) {
    const response = await fetch(`${API_BASE_URL}/rider/order/pickup`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ uuid, riderId })
    });

    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
        throw new Error(i18n.t('api.error.auth'));
      }
      throw new Error(i18n.t('api.error.pickupOrder'));
    }

    return await response.json();
  }
  
  // 按订单号取餐
  async pickupByOrderId(orderId) {
    const response = await fetch(`${API_BASE_URL}/rider/order/pickup-by-orderId`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ orderId })
    });
    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
        throw new Error(i18n.t('api.error.auth'));
      }
      throw new Error(i18n.t('api.error.pickupOrder'));
    }
    return await response.json();
  }

  async getQuickMessages() {
    const response = await fetch(`${API_BASE_URL}/rider/quick-messages`, {
      method: 'GET',
      headers: this.getAuthHeaders()
    });
    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
        throw new Error(i18n.t('api.error.auth'));
      }
      throw new Error('获取快捷消息失败');
    }
    return await response.json();
  }

  async addQuickMessage(text) {
    const response = await fetch(`${API_BASE_URL}/rider/quick-messages`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ text })
    });
    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
        throw new Error(i18n.t('api.error.auth'));
      }
      throw new Error('添加快捷消息失败');
    }
    return await response.json();
  }
  
  // 标记订单为已送达
  async deliverOrder(uuid, deliveryMethod) {
    const response = await fetch(`${API_BASE_URL}/rider/order/deliver`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify({ uuid, deliveryMethod })
    });

    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
        throw new Error(i18n.t('api.error.auth'));
      }
      throw new Error(i18n.t('api.error.deliverOrder'));
    }

    return await response.json();
  }

  // OCR识别：上传图片到后端OCR服务
  async recognizeReceipt(file) {
    const formData = new FormData();
    formData.append('image', file, file.name || 'capture.jpg');
    const headers = { ...(this.token && { 'Authorization': `Bearer ${this.token}` }) };
    const response = await fetch(`${API_BASE_URL}/admin/ocr`, {
      method: 'POST',
      headers,
      body: formData
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(errText || 'OCR识别失败');
    }
    return await response.json();
  }

  async getWebVersion() {
    const envUrl = import.meta?.env?.VITE_WEB_VERSION_URL;
    const base = String(API_BASE_URL || '').replace(/\/$/, '');
    const url = envUrl || `${base}/app/web-version`;
    const ts = Date.now();
    const finalUrl = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'ts=' + ts;
    const response = await fetch(finalUrl, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('获取Web版本失败');
    }
    return await response.json();
  }
}

export default new ApiService();
