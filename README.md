# OpenCode SDK 前后端演示项目

这是一个使用 OpenCode SDK 构建的完整前后端分离示例项目。后端使用 Node.js + Express 封装 OpenCode SDK，前端使用 React + TypeScript 调用后端 API。

## 项目结构

```
opencode-demo/
├── backend/          # 后端服务
│   ├── package.json
│   └── server.js     # Express + OpenCode SDK
├── frontend/         # 前端应用
│   ├── src/
│   │   ├── App.tsx   # 主组件
│   │   ├── App.css   # 样式
│   │   └── main.tsx  # 入口
│   └── package.json
└── README.md
```

## 前置要求

1. **Node.js** 18+ 和 npm
2. **OpenCode CLI** 已安装（`npm install -g opencode` 或 `bun install -g opencode`）
3. **API Key** - 需要配置至少一个 LLM 提供商的 API Key

## 快速开始

### 1. 安装后端依赖

```bash
cd backend
npm install
```

### 2. 安装前端依赖

```bash
cd ../frontend
npm install
```

### 3. 配置 OpenCode

首次使用前需要配置 OpenCode。在项目目录下创建 `opencode.json`：

```json
{
  "model": "anthropic/claude-3-5-sonnet-20241022",
  "providers": {
    "anthropic": {
      "apiKey": "your-api-key-here"
    }
  }
}
```

或者使用环境变量：

```bash
export ANTHROPIC_API_KEY="your-api-key-here"
```

### 4. 启动后端服务

```bash
cd backend
npm run dev
```

后端服务将在 `http://localhost:3001` 启动，同时自动启动 OpenCode 服务器在 `http://localhost:4096`。

### 5. 启动前端应用

新打开一个终端：

```bash
cd frontend
npm run dev
```

前端应用将在 `http://localhost:5173` 启动。

## 后端 API 列表

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/health` | 健康检查 |
| GET | `/api/sessions` | 获取所有会话 |
| POST | `/api/sessions` | 创建新会话 |
| GET | `/api/sessions/:id` | 获取单个会话 |
| POST | `/api/sessions/:id/prompt` | 发送消息 |
| GET | `/api/sessions/:id/messages` | 获取会话消息 |
| DELETE | `/api/sessions/:id` | 删除会话 |
| GET | `/api/config` | 获取配置 |
| GET | `/api/projects` | 获取项目列表 |
| GET | `/api/find/files` | 搜索文件 |
| GET | `/api/files/read` | 读取文件内容 |

## 核心代码说明

### 后端启动 OpenCode 服务

```javascript
import { createOpencode } from '@opencode-ai/sdk'

const opencode = await createOpencode({
  hostname: '127.0.0.1',
  port: 4096,
  config: {
    model: "anthropic/claude-3-5-sonnet-20241022",
  },
})

// opencode.client - SDK 客户端
// opencode.server - 服务器实例
```

### 后端创建客户端（连接到已有服务）

```javascript
import { createOpencodeClient } from '@opencode-ai/sdk'

const client = createOpencodeClient({
  baseUrl: 'http://localhost:4096',
})
```

### 发送消息获取 AI 回复

```javascript
const result = await client.session.prompt({
  path: { id: sessionId },
  body: {
    parts: [{ type: 'text', text: '你好！' }],
  },
})
```

### 前端调用后端 API

```typescript
// 创建会话
const res = await fetch('http://localhost:3001/api/sessions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: '新会话' }),
})
const data = await res.json()
```

## 前端功能

- 实时显示后端连接状态
- 创建/删除/切换会话
- 发送消息与 AI 对话
- 查看历史消息记录

## 常见问题

### Q: 后端启动时报错 "opencode command not found"
A: 需要先全局安装 OpenCode CLI：`npm install -g opencode`

### Q: 提示 "No API key configured"
A: 需要在 `opencode.json` 中配置相应提供商的 API Key，或设置环境变量。

### Q: 前端无法连接后端
A: 确保后端服务已启动，并检查 CORS 配置是否正确。

## 参考资料

- [OpenCode 官方文档](https://opencode.ai/docs/sdk)
- [OpenCode GitHub](https://github.com/sst/opencode)
