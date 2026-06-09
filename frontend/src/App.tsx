import { useState, useEffect, useCallback, useRef } from 'react'
import './App.css'

const API_BASE = '/api'

interface Session {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

interface Message {
  info: {
    id: string
    role: string
  }
  parts: Array<{
    type: string
    text?: string
  }>
}

interface Model {
  id: string
  name: string
  provider: string
  providerName: string
}

function App() {
  const [sessions, setSessions] = useState<Session[]>([])
  const [currentSession, setCurrentSession] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [health, setHealth] = useState<{ opencode?: { version?: string } } | null>(null)
  const [models, setModels] = useState<Model[]>([])
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [showModelSelect, setShowModelSelect] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingText])

  // 获取消息列表
  const fetchMessages = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`${API_BASE}/sessions/${sessionId}/messages`)
      const data = await res.json()
      if (data.success) setMessages(data.data || [])
    } catch {
      // silent
    }
  }, [])

  // 创建新会话
  const createSession = async () => {
    try {
      const res = await fetch(`${API_BASE}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `会话 ${sessions.length + 1}` }),
      })
      const data = await res.json()
      if (data.success) {
        setSessions([data.data, ...sessions])
        setCurrentSession(data.data.id)
        setMessages([])
        setStreamingText('')
      }
    } catch {
      // silent
    }
  }

  // 流式发送消息
  const sendMessage = async () => {
    if (!input.trim() || !currentSession || loading) return

    const userMessage = input.trim()
    setInput('')
    setLoading(true)
    setStreamingText('')

    // 添加用户消息
    const userMsg: Message = {
      info: { id: `temp-${crypto.randomUUID()}`, role: 'user' },
      parts: [{ type: 'text', text: userMessage }],
    }
    setMessages((prev) => [...prev, userMsg])

    // 解析模型
    const parts = selectedModel.split('/')
    const providerID = parts[0]
    const modelID = parts.slice(1).join('/')

    if (!providerID || !modelID) {
      setErrorMsg('请先选择一个模型')
      setLoading(false)
      return
    }

    try {
      abortRef.current = new AbortController()

      const response = await fetch(`${API_BASE}/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortRef.current.signal,
        body: JSON.stringify({
          session_id: currentSession,
          message: userMessage,
          model: { providerID, modelID },
        }),
      })

      if (!response.ok) {
        // 回退到非流式模式
        await sendNonStreaming(currentSession, userMessage, providerID, modelID)
        return
      }

      const reader = response.body?.getReader()
      if (!reader) {
        await sendNonStreaming(currentSession, userMessage, providerID, modelID)
        return
      }

      const decoder = new TextDecoder()
      let accumulated = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = decoder.decode(value, { stream: true })
        const lines = chunk.split('\n')

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const parsed = JSON.parse(line.slice(6))
              if (parsed.text !== undefined) {
                accumulated = parsed.text
                setStreamingText(accumulated)
              }
              if (parsed.done) {
                // 流式完成，刷新消息列表
                await fetchMessages(currentSession)
                setStreamingText('')
                setLoading(false)
              }
            } catch {
              // ignore parse errors
            }
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setErrorMsg(err.message || '发送失败')
        // 回退到非流式
        try {
          await sendNonStreaming(currentSession, userMessage, providerID, modelID)
        } catch {
          setLoading(false)
        }
      }
    }
  }

  // 非流式发送（回退）
  const sendNonStreaming = async (
    sessionId: string,
    message: string,
    providerID: string,
    modelID: string
  ) => {
    try {
      const res = await fetch(`${API_BASE}/sessions/${sessionId}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          model: { providerID, modelID },
        }),
      })
      const data = await res.json()
      if (data.success) {
        await fetchMessages(sessionId)
      } else {
        setErrorMsg(data.message || '发送失败')
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : '发送失败')
    } finally {
      setLoading(false)
      setStreamingText('')
    }
  }

  // 停止生成
  const stopGenerating = () => {
    abortRef.current?.abort()
    setLoading(false)
    setStreamingText('')
    fetchMessages(currentSession || '')
  }

  // 删除会话
  const deleteSession = async (id: string) => {
    try {
      await fetch(`${API_BASE}/sessions/${id}`, { method: 'DELETE' })
      setSessions(sessions.filter((s) => s.id !== id))
      if (currentSession === id) {
        setCurrentSession(null)
        setMessages([])
        setStreamingText('')
      }
    } catch {
      // silent
    }
  }

  // 选择会话
  const selectSession = (id: string) => {
    setCurrentSession(id)
    setStreamingText('')
    fetchMessages(id)
  }

  // 按 Enter 发送，Shift+Enter 换行
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  useEffect(() => {
    let mounted = true
    const init = async () => {
      try {
        const res = await fetch(`${API_BASE}/health`)
        const data = await res.json()
        if (mounted) {
          setHealth(data)
          // 健康检查成功后立即获取会话和模型
          const [sessionsRes, modelsRes] = await Promise.all([
            fetch(`${API_BASE}/sessions`),
            fetch(`${API_BASE}/config`),
          ])
          const sessionsData = await sessionsRes.json()
          const modelsData = await modelsRes.json()
          if (mounted) {
            if (sessionsData.success) setSessions(sessionsData.data || [])
            if (modelsData.success && modelsData.data.models) {
              setModels(modelsData.data.models)
              if (modelsData.data.models.length > 0) {
                setSelectedModel(modelsData.data.models[0].id)
              }
            }
          }
        }
      } catch {
        if (mounted) setHealth(null)
      }
    }
    init()
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE}/health`)
        const data = await res.json()
        if (mounted) setHealth(data)
      } catch {
        if (mounted) setHealth(null)
      }
    }, 5000)
    return () => {
      mounted = false
      clearInterval(interval)
    }
  }, [])

  // 按提供商分组模型
  const modelsByProvider = models.reduce((acc, model) => {
    if (!acc[model.providerName]) acc[model.providerName] = []
    acc[model.providerName].push(model)
    return acc
  }, {} as Record<string, Model[]>)

  // 渲染消息内容（支持简单的代码块）
  const renderMessageContent = (text: string) => {
    const parts = text.split(/(```[\s\S]*?```)/g)
    return parts.map((part, i) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const code = part.slice(3, -3)
        const firstLine = code.indexOf('\n')
        const lang = firstLine > 0 ? code.slice(0, firstLine).trim() : ''
        const codeContent = lang ? code.slice(firstLine + 1) : code
        return (
          <pre key={i} className="code-block">
            {lang && <div className="code-lang">{lang}</div>}
            <code>{codeContent}</code>
          </pre>
        )
      }
      // 处理行内代码
      const inlineParts = part.split(/(`[^`]+`)/g)
      return (
        <span key={i}>
          {inlineParts.map((ip, j) => {
            if (ip.startsWith('`') && ip.endsWith('`')) {
              return <code key={j} className="inline-code">{ip.slice(1, -1)}</code>
            }
            // 简单的换行处理
            return ip.split('\n').map((line, k) => (
              <span key={k}>
                {k > 0 && <br />}
                {line}
              </span>
            ))
          })}
        </span>
      )
    })
  }

  return (
    <div className="app">
      {/* 错误提示 */}
      {errorMsg && (
        <div className="error-toast" onClick={() => setErrorMsg(null)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{errorMsg}</span>
          <button className="btn-icon" title="关闭">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* 移动端遮罩 */}
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}

      <div className="app-body">
        {/* 侧边栏 */}
        <aside className={`sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
          <div className="sidebar-header">
            <h2>对话</h2>
            <button className="btn-icon" onClick={() => setSidebarOpen(false)} title="收起侧边栏">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
          </div>

          <button className="btn-new-chat" onClick={createSession}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            新对话
          </button>

          <div className="session-list">
            {sessions.length === 0 ? (
              <p className="empty-text">暂无对话</p>
            ) : (
              sessions.map((session) => (
                <div
                  key={session.id}
                  className={`session-item ${currentSession === session.id ? 'active' : ''}`}
                  onClick={() => { selectSession(session.id); setSidebarOpen(false) }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  <span className="session-title">{session.title}</span>
                  <button
                    className="btn-delete-session"
                    onClick={(e) => { e.stopPropagation(); deleteSession(session.id) }}
                    title="删除"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M18 6L6 18M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* 主区域 */}
        <main className="main-area">
          {/* 顶栏 */}
          <header className="top-bar">
            <div className="top-bar-left">
              {!sidebarOpen && (
                <button className="btn-icon" onClick={() => setSidebarOpen(true)} title="展开侧边栏">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </button>
              )}
              <h1 className="top-bar-title">AI 对话</h1>
            </div>

            <div className="top-bar-right">
              {models.length > 0 && (
                <div className="model-selector">
                  <button
                    className="btn-model"
                    onClick={() => setShowModelSelect(!showModelSelect)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 2L2 7l10 5 10-5-10-5z" />
                      <path d="M2 17l10 5 10-5" />
                      <path d="M2 12l10 5 10-5" />
                    </svg>
                    {(() => {
                      const model = models.find((m) => m.id === selectedModel)
                      return model ? model.name : '选择模型'
                    })()}
                  </button>
                  {showModelSelect && (
                    <>
                      <div className="model-backdrop" onClick={() => setShowModelSelect(false)} />
                      <div className="model-dropdown">
                        {Object.entries(modelsByProvider).map(([provider, providerModels]) => (
                          <div key={provider} className="model-group">
                            <div className="model-group-title">{provider}</div>
                            {providerModels.map((model) => (
                              <div
                                key={model.id}
                                className={`model-option ${selectedModel === model.id ? 'active' : ''}`}
                                onClick={() => { setSelectedModel(model.id); setShowModelSelect(false) }}
                              >
                                {model.name}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
              <div className={`status-dot ${health ? 'online' : 'offline'}`} title={health ? '已连接' : '未连接'} />
            </div>
          </header>

          {/* 消息区域 */}
          {!currentSession ? (
            <div className="welcome-screen">
              <div className="welcome-icon">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M12 2L2 7l10 5 10-5-10-5z" />
                  <path d="M2 17l10 5 10-5" />
                  <path d="M2 12l10 5 10-5" />
                </svg>
              </div>
              <h2>开始新对话</h2>
              <p className="welcome-desc">选择一个模型，开始与 AI 对话</p>
              {!health && <p className="welcome-warn">后端服务未连接，请确保后端已启动</p>}
              <button className="btn-start" onClick={createSession}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                新对话
              </button>
            </div>
          ) : (
            <>
              <div className="messages-container">
                {messages.length === 0 && !streamingText ? (
                  <div className="empty-chat">
                    <p>发送第一条消息开始对话</p>
                  </div>
                ) : (
                  <>
                    {messages.map((msg, index) => (
                      <div key={msg.info.id || index} className={`message-row ${msg.info.role === 'user' ? 'user' : 'assistant'}`}>
                        <div className="message-avatar">
                          {msg.info.role === 'user' ? (
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                              <circle cx="12" cy="7" r="4" />
                            </svg>
                          ) : (
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M12 2L2 7l10 5 10-5-10-5z" />
                              <path d="M2 17l10 5 10-5" />
                              <path d="M2 12l10 5 10-5" />
                            </svg>
                          )}
                        </div>
                        <div className="message-bubble">
                          <div className="message-text">
                            {msg.parts.map((part, i) =>
                              part.type === 'text' && part.text
                                ? <div key={i}>{renderMessageContent(part.text)}</div>
                                : null
                            )}
                          </div>
                        </div>
                      </div>
                    ))}

                    {/* 流式消息 */}
                    {streamingText && (
                      <div className="message-row assistant">
                        <div className="message-avatar">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 2L2 7l10 5 10-5-10-5z" />
                            <path d="M2 17l10 5 10-5" />
                            <path d="M2 12l10 5 10-5" />
                          </svg>
                        </div>
                        <div className="message-bubble streaming">
                          <div className="message-text">
                            {renderMessageContent(streamingText)}
                          </div>
                          <div className="streaming-cursor" />
                        </div>
                      </div>
                    )}

                    {/* 加载指示器 */}
                    {loading && !streamingText && (
                      <div className="message-row assistant">
                        <div className="message-avatar">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M12 2L2 7l10 5 10-5-10-5z" />
                            <path d="M2 17l10 5 10-5" />
                            <path d="M2 12l10 5 10-5" />
                          </svg>
                        </div>
                        <div className="message-bubble">
                          <div className="typing-dots">
                            <span /><span /><span />
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* 输入区域 */}
              <div className="input-container">
                <div className="input-box">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="输入消息... (Enter 发送, Shift+Enter 换行)"
                    disabled={loading}
                    rows={1}
                  />
                  {loading ? (
                    <button className="btn-stop" onClick={stopGenerating} title="停止生成">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                      </svg>
                    </button>
                  ) : (
                    <button
                      className="btn-send"
                      onClick={sendMessage}
                      disabled={!input.trim()}
                      title="发送"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="22" y1="2" x2="11" y2="13" />
                        <polygon points="22 2 15 22 11 13 2 9 22 2" />
                      </svg>
                    </button>
                  )}
                </div>
                <div className="input-hint">AI 可能会犯错，请验证重要信息</div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
