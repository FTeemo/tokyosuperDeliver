# ✅ 骑手定位插件项目实施清单 (已集成骑手取餐流程)

## Ⅰ. 架构与初始化阶段 (Infrastructure & Setup)

[x] A1. 项目结构初始化: 创建项目仓库和基础目录 (backend, rider-frontend, embed-map-page)。

[x] A2. 后端技术栈初始化: 使用 TypeScript/Node.js/Fastify 初始化项目。

[~] A3. 后端数据库初始化: 配置数据库连接（e.g., PostgreSQL/Redis）。
备注: 使用了MongoDB而不是PostgreSQL/Redis

[x] A4. 前端技术栈初始化: 分别初始化 rider-frontend 和 embed-map-page (Vite/React/TS)。

[x] A5. 前端 UI 库集成: 在两个前端项目中集成 Ant Design。

[ ] A6. 状态管理集成: 在两个前端项目中集成 Zustand。

## Ⅱ. 后端服务 (Fastify/TypeScript + MongoDB)

### 1. MongoDB Collection/Schema 设计

[x] B1. $\text{Rider}$ $\text{Collection}$ (核心用户表): 存储骑手身份和实时位置。
字段: riderId (Unique Index), name, status, currentLocation ({ type: "Point", coordinates: [...] }, 最新定位)。

[x] B2. $\text{OrderTracking}$ $\text{Collection}$ (追踪表): 存储订单状态、引用骑手和订单详情。
字段: uuid (Unique Index, $\text{tracking ID}$), orderId (Index), riderId ($\text{FK}$ 引用 $\text{Rider}$ 表), status (String), isKitchenCompleted (Boolean).
新增订单信息字段： recipientAddress (收货地址), itemsSummary (商品简述，如 '1 份麻辣小龙虾'), orderTotal (订单总额), 等。

### 2. 核心 API 接口实现

[x] B3. 骑手身份验证 ($\text{POST } /api/v1/rider/login$):
验证骑手身份，返回 $\text{riderId}$。

[x] B4. 启动追踪接口 ($\text{POST } /api/v1/tracking/start$):
商城调用。接收参数：orderId，以及 B2 中新增的所有订单信息字段（如 $\text{recipientAddress}$, $\text{itemsSummary}$）。
生成并返回 $\text{uuid}$，同时创建 $\text{OrderTracking}$ 文档并存储所有传入的订单信息。

[x] B5. 获取待取餐订单 ($\text{GET } /api/v1/rider/orders/available$):
骑手端调用。查询 OrderTracking $\text{Collection}$，返回已出餐且未被接单的订单基本信息 (uuid, $\text{orderId}$, $\text{recipientAddress}$ 等)。

[x] B6. 骑手接单/确认取餐 ($\text{POST } /api/v1/rider/order/pickup$):
骑手端调用。接收 $\text{uuid}$ 和 $\text{riderId}$。
原子操作更新 $\text{OrderTracking}$ 文档：设置 riderId 和 $\text{status='Delivering'}$。

[~] B7. 骑手定位上报接口 ($\text{POST } /api/v1/rider/location/update$):
接收 riderId、$\text{latitude}$、$\text{longitude}$。
核心逻辑: 仅更新 $\text{Rider}$ 表中该 $\text{riderId}$ 对应的 currentLocation 字段。
触发 B10 ($\text{WebSocket}$ 推送)。
备注: 已修改为通过WebSocket发送位置更新

[x] B8. 获取订单和定位接口 ($\text{GET } /api/v1/location/:uuid$):
商城嵌入页面调用。
步骤 1: 用 $\text{uuid}$ 查 $\text{OrderTracking}$，获取 $\text{riderId}$ 和订单信息。
步骤 2: 用 $\text{riderId}$ 查 $\text{Rider}$ 表，获取 $\text{currentLocation}$。
步骤 3: 返回 $\text{currentLocation}$ 和订单信息。

[x] B9. 商城更新出餐状态 ($\text{POST } /api/v1/status/kitchen-complete$):
商城调用。接收 $\text{orderId}$ 或 $\text{uuid}$。
更新 $\text{OrderTracking}$ 文档：设置 isKitchenCompleted = true。

### 3. 实时通信 (WebSocket)

[x] B10. 实时推送逻辑:
当 $\text{Rider}$ 表位置更新时，找到所有与该 $\text{riderId}$ 关联的 $\text{OrderTracking}$ 文档。
将新坐标推送到所有这些订单 $\text{uuid}$ 的订阅者客户端。

[x] B11. 客户端订阅机制 ($\text{WS } /ws/location/:uuid$):
实现基于 $\text{uuid}$ 的 $\text{WebSocket}$ 订阅隔离。

## Ⅲ. 前端应用 (Vite/React/Leaflet)

### 1. 骑手端应用 (rider-frontend)

[x] C1. 骑手登录/身份识别: 实现登录并获取当前操作骑手的 riderId。

[x] C2. 待取订单列表页:
调用 B5 接口，获取"已出餐"且"待取餐"的订单列表（展示 orderId 和收货地址等）。
允许骑手点击查看订单详情。

[x] C3. "取餐"按钮逻辑:
在订单详情或列表项上添加"确认取餐"按钮。
点击后，调用 B6 接口，将订单与当前 riderId 绑定，状态变更为"Delivering"。

[x] C4. 定位上报页面:
骑手确认取餐后，导航到定位上报页面。
定时调用 B7 接口上报坐标，或通过 WebSocket 发送。

[x] C5. 订单状态管理:
已取餐的订单不立即消失，而是更改状态为"配送中"。
允许骑手点击"送达"按钮将订单标记为"已送达"。
只有标记为"已送达"的订单才会从列表中移除。

[x] C6. 真实地理位置获取:
使用浏览器的 Geolocation API 获取骑手的真实地理位置。
定时获取并上报位置信息。

### 2. 商城嵌入页面 (embed-map-page)

[x] D1. $\text{UUID}$ 获取: 从 iframe 的 URL 参数中获取 uuid。

[x] D2. WebSocket 连接: 连接到 B11 WebSocket 接口，并使用 uuid 进行订阅。

[x] D3. Leaflet 地图初始化与更新: 实时更新地图上唯一的骑手标记。

## Ⅳ. 集成与部署 (Integration & Deployment)

[x] E1. $\text{CORS}$ 配置: 配置后端允许商城和骑手端的前端域名跨域。

[~] E2. 商城系统集成 (后端):
订单表修改: 增加 trackingUuid (string) 字段。
订单生成: 调用 B4 接口，获取并保存 trackingUuid。
"出餐"状态触发: 商城系统在厨房确认出餐时，调用 B9 接口通知插件。
备注: 只需在商城系统中添加 trackingUuid 字段并调用相应接口

[x] E3. 商城系统集成 (前端): 当订单状态确认有 trackingUuid 且骑手已取餐时，在派送详情页嵌入 iframe，URL 附带 trackingUuid。

[x] E4. 生产环境部署: 部署前后端应用，并配置域名和 $\text{HTTPS}$。

[x] E5. 安全审计: 确保所有接口的权限验证和数据隔离（特别是基于 $\text{UUID}$ 的隔离）。