# 商城嵌入页面 (Embed Map Page)

这个页面用于在商城系统中嵌入显示骑手位置的地图。

## 功能特性

- 实时显示骑手位置
- 显示订单基本信息
- 响应式设计，适合在iframe中嵌入
- 支持多种认证方式（API密钥或JWT令牌）
- 支持商城用户与骑手之间的实时聊天功能

## 技术栈

- Vite (构建工具)
- Leaflet (地图库)
- WebSocket (实时通信)

## 使用方法

### 1. 安装依赖

```bash
npm install
```

### 2. 开发环境运行

```bash
npm run dev
```

默认运行在 http://localhost:5174

### 3. 构建生产版本

```bash
npm run build
```

构建后的文件位于 `dist` 目录

## 集成到商城系统

在商城系统的订单详情页面中，通过iframe嵌入此页面：

```html
<iframe 
  src="http://your-domain.com/embed-map-page/?uuid=订单UUID&token=访问令牌" 
  width="100%" 
  height="400px" 
  frameborder="0">
</iframe>
```

### 参数说明

- `uuid` (必需): 订单跟踪ID，用于获取订单信息和订阅位置更新
- `token` (可选): 访问令牌，用于认证WebSocket连接和API请求
- `api_key` (可选): API密钥，用于认证WebSocket连接（优先级高于[token]）

注：如果同时提供了`api_key`和`token`参数，系统会优先使用`api_key`进行认证。

## 聊天功能

嵌入页面支持商城用户与骑手之间的实时聊天功能。商城系统需要在签发JWT token时包含订单ID信息，这样系统就能自动将聊天消息路由到正确的骑手。

JWT token中应包含以下信息：
```json
{
  "orderId": "订单UUID",
  "iat": 1624506345,
  "exp": 1624592745
}
```

聊天消息会通过WebSocket进行传输，消息格式如下：
```json
{
  "type": "chatMessage",
  "orderId": "订单UUID",
  "message": "聊天内容",
  "timestamp": 1624506345123
}
```

## 注意事项

1. 确保后端WebSocket服务正常运行
2. 确保网络环境可以访问地图服务
3. 在生产环境中，需要配置正确的域名和HTTPS
4. 访问令牌需要由后端生成并安全传递给前端

## 自定义配置

可以通过修改 `vite.config.js` 文件来配置端口和其他设置：

```javascript
export default defineConfig({
  server: {
    port: 5174,        // 开发服务器端口
    host: '0.0.0.0'    // 服务器主机名
  },
  build: {
    outDir: 'dist'     // 构建输出目录
  }
});
```