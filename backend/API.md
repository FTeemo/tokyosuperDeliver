# Driver Location Backend API

基于 Fastify + Mongoose 的配送追踪后端。基础路径为 `/api/v1`。

## 认证
- 骑手端：在请求头加入 `Authorization: Bearer <rider_token>`
- 管理端：在请求头加入 `Authorization: Bearer <admin_token>`
- Token 生成与校验：`backend/src/utils/jwt.ts:1–15`

**数据类型约定**
- `string` 文本
- `number` 数值（整型或浮点）
- `boolean` 布尔
- `enum<A|B|...>` 枚举集合
- `GeoPoint` 为 `{ type: 'Point', coordinates: [longitude:number, latitude:number] }`

## 骑手账户
- 注册骑手
  - 方法路径：`POST /api/v1/rider/register`
  - 认证：无
  - 请求体类型：`{ riderId: string, name: string, password: string }`
  - 响应体类型：`{ riderId: string, name: string, token: string }`
  - 示例请求：
    ```http
    POST /api/v1/rider/register
    Content-Type: application/json
    
    { "riderId": "RIDER_001", "name": "用户姓名", "password": "password123" }
    ```
  - 示例响应：
    ```json
    { "riderId": "RIDER_001", "name": "用户姓名", "token": "<JWT>" }
    ```
  - 源码: `backend/src/routes/riderRoutes.ts:55–91`
- 登录骑手
  - 方法路径：`POST /api/v1/rider/login`
  - 认证：无
  - 请求体类型：`{ riderId: string, password: string }`
  - 响应体类型：`{ riderId: string, name: string, token: string }`
  - 示例请求：
    ```http
    POST /api/v1/rider/login
    Content-Type: application/json
    
    { "riderId": "RIDER_001", "password": "password123" }
    ```
  - 示例响应：
    ```json
    { "riderId": "RIDER_001", "name": "用户姓名", "token": "<JWT>" }
    ```
  - 源码: `backend/src/routes/riderRoutes.ts:94–121`

## 骑手订单操作
- 获取可接订单与本人配送中的订单
  - 方法路径：`GET /api/v1/rider/orders/available`
  - 认证：`Bearer <rider_token>`
  - 响应体类型：`Array<{ uuid:string, orderId:string, recipientAddress:string, itemsSummary:string, orderTotal:number, status: 'AwaitingPickup'|'Delivering'|'Delivered' }>`
  - 示例响应：
    ```json
    [
      { "uuid":"UUID_1","orderId":"ORDER_001","recipientAddress":"...","itemsSummary":"...","orderTotal":1800,"status":"AwaitingPickup" },
      { "uuid":"UUID_2","orderId":"ORDER_010","recipientAddress":"...","itemsSummary":"...","orderTotal":2200,"status":"Delivering" }
    ]
    ```
  - 源码: `backend/src/routes/riderRoutes.ts:124–149`
- 骑手接单
  - 方法路径：`POST /api/v1/rider/order/pickup`
  - 认证：`Bearer <rider_token>`
  - 请求体类型：`{ uuid:string, riderId:string }`
  - 响应体类型：`Order`
    - `Order`：`{ uuid:string, orderId:string, riderId:string, status:'AwaitingPickup'|'Delivering'|'Delivered', isKitchenCompleted:boolean, customerName?:string, recipientAddress:string, itemsSummary:string, orderTotal:number, createdAt:string, updatedAt:string }`
  - 示例请求：
    ```http
    POST /api/v1/rider/order/pickup
    Authorization: Bearer <rider_token>
    Content-Type: application/json
    
    { "uuid": "UUID_123", "riderId": "RIDER_001" }
    ```
  - 示例响应：
    ```json
    { "uuid":"UUID_123","orderId":"ORDER_001","riderId":"RIDER_001","status":"Delivering","isKitchenCompleted":true,"recipientAddress":"...","itemsSummary":"...","orderTotal":2200,"createdAt":"2025-11-24T10:00:00.000Z","updatedAt":"2025-11-24T10:05:00.000Z" }
    ```
  - 错误: `403 权限不足`、`404 订单未找到或已被接单`
  - 源码: `backend/src/routes/riderRoutes.ts:151–170`
- 标记订单为已送达
  - 方法路径：`POST /api/v1/rider/order/deliver`
  - 认证：`Bearer <rider_token>`
  - 请求体类型：`{ uuid:string }`
  - 响应体类型：`{ message:string, order: Order }`
  - 示例请求：
    ```http
    POST /api/v1/rider/order/deliver
    Authorization: Bearer <rider_token>
    Content-Type: application/json
    
    { "uuid": "UUID_123" }
    ```
  - 示例响应：
    ```json
    { "message":"订单已标记为送达", "order": { "uuid":"UUID_123","status":"Delivered","orderId":"ORDER_001" } }
    ```
  - 源码: `backend/src/routes/riderRoutes.ts:187–211`
- 注册推送设备
  - 方法路径：`POST /api/v1/rider/push/register`
  - 认证：`Bearer <rider_token>`
  - 请求体类型：`{ deviceToken:string, pushEnv?: 'development'|'production' }`
  - 响应体类型：`{ ok: true }`
  - 示例请求：
    ```http
    POST /api/v1/rider/push/register
    Authorization: Bearer <rider_token>
    Content-Type: application/json
    
    { "deviceToken": "<apns_token>", "pushEnv": "development" }
    ```
  - 源码: `backend/src/routes/riderRoutes.ts:213–239`
- 上报骑手位置（REST 兜底）
  - 方法路径：`POST /api/v1/rider/location/update`
  - 认证：`Bearer <rider_token>`
  - 请求体类型：`{ latitude:number, longitude:number }`
  - 响应体类型：`{ ok: true }`
  - 示例请求：
    ```http
    POST /api/v1/rider/location/update
    Authorization: Bearer <rider_token>
    Content-Type: application/json
    
    { "latitude": 35.6895, "longitude": 139.6917 }
    ```
  - 源码: `backend/src/routes/riderRoutes.ts:241–266`

## 订单创建与厨房完成
- 出餐即创建/更新订单
  - 方法路径：`POST /api/v1/status/kitchen-complete`
  - 认证：`Bearer <admin_token>`
  - 请求体类型（两种模式）：
    - 更新已存在：`{ orderId:string }`
    - 创建不存在：`{ orderId:string, recipientAddress:string, itemsSummary:string, orderTotal:number, customerName?:string }`
  - 响应体类型：`{ message:string, uuid:string, orderId:string }`
  - 示例请求（创建）：
    ```http
    POST /api/v1/status/kitchen-complete
    Authorization: Bearer <admin_token>
    Content-Type: application/json
    
    { "orderId":"ORDER_001","recipientAddress":"某某街道1号","itemsSummary":"1 份零食","orderTotal":2200,"customerName":"张三" }
    ```
  - 示例响应：
    ```json
    { "message":"厨房完成状态更新成功","uuid":"UUID_123","orderId":"ORDER_001" }
    ```
  - 源码: `backend/src/routes/trackingRoutes.ts:57–96`
- 启动订单追踪（可选）
  - 方法路径：`POST /api/v1/tracking/start`
  - 认证：无
  - 请求体类型：`{ orderId:string, recipientAddress:string, itemsSummary:string, orderTotal:number, isKitchenCompleted:boolean, customerName?:string }`
  - 响应体类型：`{ uuid:string }`
  - 示例请求：
    ```http
    POST /api/v1/tracking/start
    Content-Type: application/json
    
    { "orderId":"ORDER_100","recipientAddress":"东京都...","itemsSummary":"1 份拉面","orderTotal":1800,"isKitchenCompleted":false }
    ```
  - 源码: `backend/src/routes/trackingRoutes.ts:24–51`

## 订单与位置查询
- 获取订单与当前位置
  - 方法路径：`GET /api/v1/location/:uuid`
  - 认证：无
  - 路径参数类型：`{ uuid:string }`
  - 响应体类型：`OrderLocation`
    - 未接单：`{ uuid, orderId, status, isKitchenCompleted, recipientAddress, itemsSummary, orderTotal, riderId:null, currentLocation:null }`
    - 已接单：`{ uuid, orderId, status, isKitchenCompleted, recipientAddress, itemsSummary, orderTotal, riderId:string, currentLocation:GeoPoint }`
  - 示例响应（未接单）：
    ```json
    { "uuid":"UUID_123","orderId":"ORDER_001","status":"AwaitingPickup","isKitchenCompleted":true,"recipientAddress":"...","itemsSummary":"...","orderTotal":2200,"riderId":null,"currentLocation":null }
    ```
  - 示例响应（已接单）：
    ```json
    { "uuid":"UUID_123","orderId":"ORDER_001","status":"Delivering","isKitchenCompleted":true,"recipientAddress":"...","itemsSummary":"...","orderTotal":2200,"riderId":"RIDER_001","currentLocation": { "type":"Point","coordinates":[139.6917,35.6895] } }
    ```
  - 源码: `backend/src/routes/trackingRoutes.ts:98–133`

## 管理后台
- 管理员登录
  - 方法路径：`POST /api/v1/admin/login`
  - 认证：无
  - 请求体类型：`{ username:string, password:string }`（来自环境变量）
  - 响应体类型：`{ username:string, token:string }`
  - 示例请求：
    ```http
    POST /api/v1/admin/login
    Content-Type: application/json
    
    { "username": "admin", "password": "admin123" }
    ```
  - 源码: `backend/src/admin/adminRoutes.ts:17–37`
- 管理后台页面
  - 方法路径：`GET /admin`
  - 响应：HTML 页面
  - 源码: `backend/src/admin/adminRoutes.ts:39–132`
- 管理创建订单
  - 方法路径：`POST /api/v1/admin/order/create`
  - 认证：`Bearer <admin_token>`
  - 请求体类型：`{ orderId:string, recipientAddress:string, itemsSummary:string, orderTotal:number, isKitchenCompleted:boolean }`
  - 响应体类型：`{ ok:boolean, uuid:string, orderId:string, isKitchenCompleted:boolean }`
  - 示例请求：
    ```http
    POST /api/v1/admin/order/create
    Authorization: Bearer <admin_token>
    Content-Type: application/json
    
    { "orderId":"ORDER_200","recipientAddress":"东京都...","itemsSummary":"1 份牛丼","orderTotal":950,"isKitchenCompleted":true }
    ```
  - 源码: `backend/src/admin/adminRoutes.ts:134–160`
- 管理查询订单历史
  - 方法路径：`GET /api/v1/admin/orders`
  - 认证：`Bearer <admin_token>`
  - 查询参数类型：`{ status?: 'AwaitingPickup'|'Delivering'|'Delivered'|'all', limit?: number }`
  - 响应体类型：`Array<{ uuid:string, orderId:string, status:string, isKitchenCompleted:boolean, recipientAddress:string, itemsSummary:string, orderTotal:number, riderId?:string, createdAt:string }>`
  - 示例请求：
    ```http
    GET /api/v1/admin/orders?status=Delivering&limit=20
    Authorization: Bearer <admin_token>
    ```
  - 源码: `backend/src/admin/adminRoutes.ts:162–175`

## WebSocket 协议
- 连接地址: 与 HTTP 同源（例如 `ws://localhost:3000`）
- 认证
  - 发送：`{ "type":"auth", "apiKey"?: string, "token"?: string }`
  - 成功：`{ "type":"authSuccess", "message": string, "payload"?: { "username"?: string, "iat"?: number, "exp"?: number } }`
  - 源码: `backend/src/websocket/websocketServer.ts:171–232`
- 位置订阅
  - 订阅：`{ "type":"subscribe", "uuid": string }`
  - 取消：`{ "type":"unsubscribe", "uuid": string }`
  - 推送：`{ "type":"locationUpdate", "uuid": string, "latitude": number, "longitude": number, "timestamp": number }`
  - 源码: `backend/src/websocket/websocketServer.ts:234–260, 530–550`
- 聊天
  - 获取历史：`{ "type":"fetchChatHistory", "orderId": string }` → `{ "type":"chatHistory", "orderId": string, "messages": ChatMessage[] }`
  - 发送消息：`{ "type":"chatMessage", "orderId": string, "message": string, "timestamp": number }`
  - 自回执：`{ "type":"messageSent", "orderId": string, "message": string }`
  - 广播：`{ "type":"chatMessage", "orderId": string, "message": string, "timestamp": number, "sender": "customer"|"rider", "customerName"?: string|null }`
  - 源码: `backend/src/websocket/websocketServer.ts:340–429`
- 订单状态通知
  - 厨房完成：`{ "type":"orderAvailable", "order": { "uuid": string, "orderId": string, "recipientAddress": string, "itemsSummary": string, "orderTotal": number, "status": string, "isKitchenCompleted": boolean } }`
  - 状态变更：`{ "type":"orderStatusUpdate", "order": { "uuid": string, "orderId": string, "status": string, "riderId": string } }`
  - 源码: `backend/src/websocket/websocketServer.ts:584–638`

## 错误码
- `401` 未认证/Token 无效
- `403` 权限不足（接单时 `riderId` 与 token 不一致）
- `404` 资源未找到（订单不存在或已被接单；查询位置时骑手不存在）
- `400` 参数错误（厨房完成创建订单参数缺失）
- `500` 服务端错误（统一异常捕获）

## 环境变量
- `PORT`, `MONGODB_URI`, `JWT_SECRET`, `API_KEY`
- APNs：`APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_PRIVATE_KEY`, `APNS_ENV`
- 管理员：`ADMIN_USER`, `ADMIN_PASS`
- 加载与连接：`backend/src/index.ts:11–13, 30–41`

## 示例
- 骑手接单
```http
POST /api/v1/rider/order/pickup
Authorization: Bearer <rider_token>
Content-Type: application/json

{ "uuid": "UUID_123", "riderId": "RIDER_001" }
```
成功：
```json
{ "uuid":"UUID_123","orderId":"ORDER_001","status":"Delivering","riderId":"RIDER_001" }
```

- 出餐创建订单
```http
POST /api/v1/status/kitchen-complete
Content-Type: application/json

{ "orderId":"ORDER_001","recipientAddress":"...","itemsSummary":"...","orderTotal":2200,"customerName":"张三" }
```
返回：
```json
{ "message":"厨房完成状态更新成功","uuid":"UUID_123","orderId":"ORDER_001" }
```
