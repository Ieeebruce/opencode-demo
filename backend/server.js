import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

// ===== 配置 =====
const OPENCODE_URL = process.env.OPENCODE_URL || 'http://127.0.0.1:4096';
const BACKEND_PORT = process.env.BACKEND_PORT || 3001;

// 通用请求函数
async function opencodeFetch(path, options = {}) {
  const url = `${OPENCODE_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`opencode ${res.status}: ${text}`);
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  return res.text();
}

// ===== API 路由 =====

// 健康检查
app.get('/api/health', async (req, res) => {
  try {
    const data = await opencodeFetch('/global/health');
    res.json({ status: 'ok', opencode: data });
  } catch (error) {
    res.status(503).json({ status: 'error', message: error.message });
  }
});

// 获取所有会话
app.get('/api/sessions', async (req, res) => {
  try {
    const data = await opencodeFetch('/session');
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 创建新会话
app.post('/api/sessions', async (req, res) => {
  try {
    const { title, parentID } = req.body;
    const data = await opencodeFetch('/session', {
      method: 'POST',
      body: JSON.stringify({ title: title || '新会话', parentID }),
    });
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 获取会话详情
app.get('/api/sessions/:id', async (req, res) => {
  try {
    const data = await opencodeFetch(`/session/${req.params.id}`);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 更新会话
app.patch('/api/sessions/:id', async (req, res) => {
  try {
    const data = await opencodeFetch(`/session/${req.params.id}`, {
      method: 'PATCH',
      body: JSON.stringify(req.body),
    });
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 删除会话
app.delete('/api/sessions/:id', async (req, res) => {
  try {
    await opencodeFetch(`/session/${req.params.id}`, { method: 'DELETE' });
    res.json({ success: true, message: '会话已删除' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 获取会话消息
app.get('/api/sessions/:id/messages', async (req, res) => {
  try {
    const limit = req.query.limit ? `?limit=${req.query.limit}` : '';
    const data = await opencodeFetch(`/session/${req.params.id}/message${limit}`);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 发送消息并等待响应（非流式）
app.post('/api/sessions/:id/prompt', async (req, res) => {
  try {
    const { message, model, noReply, system, tools } = req.body;
    const body = {
      parts: [{ type: 'text', text: message }],
    };
    if (model) body.model = { providerID: model.providerID, modelID: model.modelID };
    if (noReply !== undefined) body.noReply = noReply;
    if (system) body.system = system;
    if (tools) body.tools = tools;

    const data = await opencodeFetch(`/session/${req.params.id}/message`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 异步发送消息（不等待响应）
app.post('/api/sessions/:id/prompt_async', async (req, res) => {
  try {
    const { message, model } = req.body;
    await opencodeFetch(`/session/${req.params.id}/prompt_async`, {
      method: 'POST',
      body: JSON.stringify({
        parts: [{ type: 'text', text: message }],
        ...(model && { model: { providerID: model.providerID, modelID: model.modelID } }),
      }),
    });
    res.json({ success: true, message: '消息已发送' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 中止会话
app.post('/api/sessions/:id/abort', async (req, res) => {
  try {
    await opencodeFetch(`/session/${req.params.id}/abort`, { method: 'POST' });
    res.json({ success: true, message: '会话已中止' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 获取配置
app.get('/api/config', async (req, res) => {
  try {
    const [config, providers] = await Promise.all([
      opencodeFetch('/config'),
      opencodeFetch('/config/providers'),
    ]);

    // 构建模型列表
    const models = [];
    if (providers?.providers) {
      for (const provider of providers.providers) {
        if (provider.models && typeof provider.models === 'object') {
          for (const model of Object.values(provider.models)) {
            models.push({
              id: `${provider.id}/${model.id}`,
              name: model.name || model.id,
              provider: provider.id,
              providerName: provider.name || provider.id,
            });
          }
        }
      }
    }

    res.json({ success: true, data: { config, providers, models } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 获取提供商列表
app.get('/api/providers', async (req, res) => {
  try {
    const data = await opencodeFetch('/provider');
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 流式发送消息 (SSE)
// opencode /session/:id/message 返回完整 JSON，不是 SSE
// 策略: 1) 异步发送 2) 轮询消息列表 3) 推送增量到前端
app.post('/api/stream', async (req, res) => {
  try {
    const { session_id, message, model } = req.body;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    // 获取当前消息数作为起点
    const messagesBefore = await opencodeFetch(`/session/${session_id}/message`);
    const countBefore = Array.isArray(messagesBefore) ? messagesBefore.length : 0;

    // 异步发送消息（不等待）
    await opencodeFetch(`/session/${session_id}/prompt_async`, {
      method: 'POST',
      body: JSON.stringify({
        parts: [{ type: 'text', text: message }],
        ...(model && { model: { providerID: model.providerID, modelID: model.modelID } }),
      }),
    });

    // 轮询获取新消息
    let completed = false;
    let lastText = '';
    const maxAttempts = 240; // 最多 2 分钟
    let attempts = 0;

    while (!completed && attempts < maxAttempts) {
      attempts++;
      await new Promise((resolve) => setTimeout(resolve, 500));

      try {
        const messages = await opencodeFetch(`/session/${session_id}/message`);
        if (!Array.isArray(messages)) continue;

        // 查找新增的 assistant 消息
        for (let i = countBefore; i < messages.length; i++) {
          const msg = messages[i];
          if (msg.info?.role !== 'assistant' || !msg.parts) continue;

          // 收集文本
          let fullText = '';
          for (const part of msg.parts) {
            if (part.type === 'text' && part.text) {
              fullText += part.text;
            }
          }

          if (fullText && fullText !== lastText) {
            lastText = fullText;
            res.write(`data: ${JSON.stringify({ text: fullText })}\n\n`);
          }

          // 检查完成状态
          if (msg.info.finish === 'stop' || msg.info.finish === 'error') {
            completed = true;
            res.write(`data: ${JSON.stringify({ text: fullText || lastText, done: true })}\n\n`);
            res.end();
            break;
          }
        }
      } catch {
        // 继续轮询
      }
    }

    if (!completed) {
      res.write(`data: ${JSON.stringify({ text: lastText, done: true })}\n\n`);
      res.end();
    }
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: error.message });
    } else {
      res.write(`data: ${JSON.stringify({ error: error.message, done: true })}\n\n`);
      res.end();
    }
  }
});

// 全局事件 (SSE 透传)
app.get('/api/events', async (req, res) => {
  try {
    const response = await fetch(`${OPENCODE_URL}/global/event`);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const reader = response.body?.getReader();
    if (!reader) return res.status(500).json({ error: 'Stream not supported' });

    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(decoder.decode(value, { stream: true }));
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({ error: error.message });
    }
  }
});

// 查找文件
app.get('/api/find/files', async (req, res) => {
  try {
    const { query, type, limit } = req.query;
    const params = new URLSearchParams();
    if (query) params.set('query', query);
    if (type) params.set('type', type);
    if (limit) params.set('limit', limit);
    const data = await opencodeFetch(`/find/file?${params}`);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 搜索文件内容
app.get('/api/find/content', async (req, res) => {
  try {
    const { pattern } = req.query;
    const data = await opencodeFetch(`/find?pattern=${encodeURIComponent(pattern || '')}`);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 读取文件
app.get('/api/files/read', async (req, res) => {
  try {
    const { path } = req.query;
    const data = await opencodeFetch(`/file/content?path=${encodeURIComponent(path || '')}`);
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 获取项目列表
app.get('/api/projects', async (req, res) => {
  try {
    const data = await opencodeFetch('/project');
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 启动服务
app.listen(BACKEND_PORT, () => {
  console.log(`\n=================================`);
  console.log(`后端服务: http://localhost:${BACKEND_PORT}`);
  console.log(`OpenCode 服务: ${OPENCODE_URL}`);
  console.log(`=================================\n`);
  console.log('可用 API:');
  console.log(`  GET    /api/health`);
  console.log(`  GET    /api/sessions`);
  console.log(`  POST   /api/sessions`);
  console.log(`  GET    /api/sessions/:id`);
  console.log(`  PATCH  /api/sessions/:id`);
  console.log(`  DELETE /api/sessions/:id`);
  console.log(`  GET    /api/sessions/:id/messages`);
  console.log(`  POST   /api/sessions/:id/prompt`);
  console.log(`  POST   /api/sessions/:id/prompt_async`);
  console.log(`  POST   /api/sessions/:id/abort`);
  console.log(`  GET    /api/config`);
  console.log(`  GET    /api/providers`);
  console.log(`  POST   /api/stream`);
  console.log(`  GET    /api/events`);
  console.log(`  GET    /api/find/files`);
  console.log(`  GET    /api/find/content`);
  console.log(`  GET    /api/files/read`);
  console.log(`  GET    /api/projects`);
  console.log(`=================================\n`);
});
