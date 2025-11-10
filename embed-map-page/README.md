# 商城嵌入页面 (Embed Map Page)

这个页面用于在商城系统中嵌入显示骑手位置的地图。

## 功能特性

- 实时显示骑手位置
- 显示订单基本信息
- 响应式设计，适合在iframe中嵌入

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
  src="http://your-domain.com/embed-map-page/?uuid=订单UUID" 
  width="100%" 
  height="400px" 
  frameborder="0">
</iframe>
```

### 参数说明

- `uuid` (必需): 订单跟踪ID，用于获取订单信息和订阅位置更新

## 注意事项

1. 确保后端WebSocket服务正常运行
2. 确保网络环境可以访问地图服务
3. 在生产环境中，需要配置正确的域名和HTTPS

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