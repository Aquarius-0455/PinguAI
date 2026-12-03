import React, { useState, useEffect, useRef } from 'react'
import {
  Sparkles,
  ChevronDown,
  ChevronRight,
  User,
  Bot,
  AlertCircle,
  Wrench,
  CheckCircle,
  FileText,
  ExternalLink,
} from 'lucide-react'
import { PinguLogo } from './PinguLogo.tsx'
import { Composer, type ComposerAttachment } from './Composer.tsx'
import { ArtifactDrawer, type ArtifactData } from './ArtifactDrawer.tsx'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  attachments?: ComposerAttachment[]
  reasoning?: string
  toolCalls?: Array<{ toolName: string; status: 'calling' | 'done' }>
  artifact?: ArtifactData
  isStreaming?: boolean
  isError?: boolean
}

interface ChatViewProps {
  threadId: string
  onNewSession: () => void
  onOpenMemory?: () => void
  onOpenDrive?: () => void
  onOpenTasks?: () => void
  interviewPrompt?: string
  onClearInterviewPrompt?: () => void
}

export const ChatView: React.FC<ChatViewProps> = ({
  threadId,
  onNewSession,
  onOpenMemory,
  onOpenDrive,
  onOpenTasks,
  interviewPrompt,
  onClearInterviewPrompt,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isStreaming, setIsStreaming] = useState(false)
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({})
  const [activeArtifact, setActiveArtifact] = useState<ArtifactData | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (interviewPrompt && threadId && !isStreaming) {
      handleSend(interviewPrompt, [])
      onClearInterviewPrompt?.()
    }
  }, [interviewPrompt, threadId, isStreaming])

  useEffect(() => {
    if (!threadId) return
    setMessages([])
    setIsStreaming(false)

    const eventSource = new EventSource(`/api/chat/stream?threadId=${encodeURIComponent(threadId)}`)

    eventSource.onmessage = (e) => {
      try {
        const payload = JSON.parse(e.data)
        if (payload.kind === 'status') {
          setIsStreaming(payload.state === 'running')
        } else if (payload.kind === 'chunk') {
          const chunk = payload.chunk

          // 1. 文本内容增量
          if (chunk.type === 'text-delta') {
            setMessages((prev) => {
              const last = prev[prev.length - 1]
              if (last && last.role === 'assistant' && last.isStreaming) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, content: last.content + chunk.textDelta },
                ]
              } else {
                return [
                  ...prev,
                  {
                    id: payload.runId || Date.now().toString(),
                    role: 'assistant',
                    content: chunk.textDelta,
                    isStreaming: true,
                  },
                ]
              }
            })
          }

          // 2. 深度思考增量 (Reasoning)
          else if (chunk.type === 'reasoning-delta') {
            setMessages((prev) => {
              const last = prev[prev.length - 1]
              if (last && last.role === 'assistant' && last.isStreaming) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, reasoning: (last.reasoning || '') + chunk.reasoningDelta },
                ]
              } else {
                return [
                  ...prev,
                  {
                    id: payload.runId || Date.now().toString(),
                    role: 'assistant',
                    content: '',
                    reasoning: chunk.reasoningDelta,
                    isStreaming: true,
                  },
                ]
              }
            })
          }

          // 3. 工具调用提示
          else if (chunk.type === 'tool-call') {
            setMessages((prev) => {
              const last = prev[prev.length - 1]
              const currentCalls = last?.toolCalls || []
              const updatedCalls = [...currentCalls, { toolName: chunk.toolName, status: 'calling' as const }]

              let artifactData: ArtifactData | undefined = last?.artifact
              if (chunk.toolName === 'interactive_artifact' && chunk.args?.title && chunk.args?.html) {
                artifactData = {
                  id: `art_${Date.now()}`,
                  title: chunk.args.title,
                  html: chunk.args.html,
                }
              }

              if (last && last.role === 'assistant') {
                return [
                  ...prev.slice(0, -1),
                  { ...last, toolCalls: updatedCalls, artifact: artifactData || last.artifact },
                ]
              }
              return [
                ...prev,
                {
                  id: payload.runId || Date.now().toString(),
                  role: 'assistant',
                  content: '',
                  toolCalls: updatedCalls,
                  artifact: artifactData,
                  isStreaming: true,
                },
              ]
            })
          }

          // 4. 工具执行完成
          else if (chunk.type === 'tool-result') {
            setMessages((prev) => {
              const last = prev[prev.length - 1]
              if (!last || last.role !== 'assistant') return prev
              const updatedCalls = (last.toolCalls || []).map((t) =>
                t.toolName === chunk.toolName ? { ...t, status: 'done' as const } : t
              )
              return [
                ...prev.slice(0, -1),
                { ...last, toolCalls: updatedCalls },
              ]
            })
          }

          // 5. 错误提示
          else if (chunk.type === 'error') {
            setMessages((prev) => [
              ...prev,
              {
                id: payload.runId || Date.now().toString(),
                role: 'assistant',
                content: `⚠️ 生成遇到错误: ${chunk.error}`,
                isError: true,
                isStreaming: false,
              },
            ])
            setIsStreaming(false)
          }
        } else if (payload.kind === 'finish') {
          setIsStreaming(false)
          setMessages((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.role === 'assistant') {
              return [
                ...prev.slice(0, -1),
                { ...last, isStreaming: false },
              ]
            }
            return prev
          })
        }
      } catch (err) {
        console.error('SSE JSON 解析错误:', err)
      }
    }

    eventSource.onerror = () => {
      setIsStreaming(false)
    }

    return () => {
      eventSource.close()
    }
  }, [threadId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // 发送消息
  const handleSend = async (text: string, attachments: ComposerAttachment[]) => {
    if (isStreaming) return

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: text,
      attachments,
    }
    setMessages((prev) => [...prev, userMsg])
    setIsStreaming(true)

    try {
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId,
          text,
          attachments,
        }),
      })
      if (!res.ok) {
        const errJson = await res.json()
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now().toString(),
            role: 'assistant',
            content: `❌ 发送失败: ${errJson.error || '服务器拒绝'}`,
            isError: true,
          },
        ])
        setIsStreaming(false)
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'assistant',
          content: `❌ 网络连接异常: ${err.message}`,
          isError: true,
        },
      ])
      setIsStreaming(false)
    }
  }

  // 停止生成
  const handleStop = async () => {
    await fetch('/api/chat/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threadId }),
    })
    setIsStreaming(false)
  }

  // 客户端斜杠命令分发
  const handleCommand = (cmd: string) => {
    if (cmd === 'new') onNewSession()
    else if (cmd === 'compact') {
      fetch('/api/conversation/compact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId }),
      }).then(() => {
        onNewSession()
      })
    }
  }

  const toggleReasoning = (msgId: string) => {
    setExpandedReasoning((prev) => ({ ...prev, [msgId]: !prev[msgId] }))
  }

  return (
    <div className="flex-1 h-screen flex flex-col bg-surface-300 relative overflow-hidden">
      {/* 顶部标题栏 */}
      <div className="h-14 border-b border-slate-800 flex items-center justify-between px-6 bg-surface-200/50 backdrop-blur-sm z-10">
        <div className="flex items-center gap-2 text-sm text-slate-300">
          <Bot className="w-4 h-4 text-indigo-400" />
          <span className="font-medium text-slate-100">
            自主 Agent 对话 (Segment: {threadId.slice(-6)})
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isStreaming && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-medium animate-pulse">
              <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
              Agent 正在思考并执行...
            </span>
          )}
        </div>
      </div>

      {/* 消息滚动流 */}
      <div className="flex-1 overflow-y-auto">
      <div className="min-h-full flex flex-col max-w-4xl w-full mx-auto p-6 space-y-6">
        {messages.length === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-4">
            <PinguLogo className="w-20 h-20 drop-shadow-lg" />
            <div>
              <h3 className="text-base font-semibold text-slate-200">欢迎使用 PinguAI 智能全栈工作台</h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md">
                已集成真实数据库查询、公网 MCP 微服务、三层 Skills 规范与图片/文件多模态。
              </p>
            </div>
            <div className="flex flex-wrap gap-2 justify-center max-w-lg mt-2">
              <button
                onClick={() =>
                  handleSend(
                    '帮我查一下当前系统数据库里配置启用了哪些模型，分别是什么提供商和算力档位？',
                    []
                  )
                }
                className="px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 rounded-lg transition"
              >
                📊 查真实数据库模型配置
              </button>
              <button
                onClick={() =>
                  handleSend(
                    '帮我查一下上海今天现在的实时天气，顺便算一下 500 美元能换多少人民币？',
                    []
                  )
                }
                className="px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 rounded-lg transition"
              >
                🌐 调外部 MCP 查实时天气与汇率
              </button>
              <button
                onClick={() =>
                  handleSend(
                    '在 GitHub 上实时搜一下星标排名前 3 的 DeepSeek 开源项目。',
                    []
                  )
                }
                className="px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs text-slate-300 rounded-lg transition"
              >
                🐙 调 GitHub MCP 搜热门开源
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user'
          return (
            <div
              key={msg.id}
              className={`flex gap-3.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
            >
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-sm font-semibold ${
                  isUser
                    ? 'bg-indigo-600 text-white'
                    : msg.isError
                    ? 'bg-red-500/10 text-red-400 border border-red-500/20'
                    : 'bg-slate-800 text-indigo-400 border border-slate-700'
                }`}
              >
                {isUser ? (
                  <User className="w-4 h-4" />
                ) : msg.isError ? (
                  <AlertCircle className="w-4 h-4" />
                ) : (
                  <Bot className="w-4 h-4" />
                )}
              </div>

              <div className={`max-w-[85%] space-y-2 ${isUser ? 'items-end' : 'items-start'}`}>
                {/* 用户消息附件展示 */}
                {isUser && msg.attachments && msg.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 justify-end mb-1">
                    {msg.attachments.map((att) => {
                      const isImg = att.mimeType.startsWith('image/')
                      return (
                        <div
                          key={att.id}
                          className="flex items-center gap-1.5 p-1 bg-indigo-900/40 border border-indigo-700/60 rounded-lg text-xs text-indigo-200"
                        >
                          {isImg ? (
                            <img
                              src={att.url}
                              alt={att.name}
                              className="w-10 h-10 object-cover rounded"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded bg-indigo-800/60 flex items-center justify-center">
                              <FileText className="w-3.5 h-3.5 text-indigo-200" />
                            </div>
                          )}
                          <span className="truncate max-w-[100px] text-[11px] pr-1">
                            {att.name}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* 思考折叠面板 */}
                {msg.reasoning && (
                  <div className="bg-slate-800/40 border border-slate-700/60 rounded-xl overflow-hidden text-xs">
                    <button
                      onClick={() => toggleReasoning(msg.id)}
                      className="w-full px-3 py-1.5 flex items-center justify-between text-slate-400 hover:text-slate-200"
                    >
                      <span className="flex items-center gap-1.5 font-medium text-amber-300/80">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        深度思考过程
                      </span>
                      {expandedReasoning[msg.id] ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {expandedReasoning[msg.id] && (
                      <div className="p-3 bg-slate-900/50 text-slate-300 font-mono text-[11px] leading-relaxed border-t border-slate-700/50 whitespace-pre-wrap">
                        {msg.reasoning}
                      </div>
                    )}
                  </div>
                )}

                {/* 工具调用状态卡片 */}
                {msg.toolCalls && msg.toolCalls.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.toolCalls.map((t, idx) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono border ${
                          t.status === 'done'
                            ? 'bg-emerald-950/30 text-emerald-300 border-emerald-800/50'
                            : 'bg-amber-950/30 text-amber-300 border-amber-800/50 animate-pulse'
                        }`}
                      >
                        {t.status === 'done' ? (
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Wrench className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                        )}
                        <span>{t.toolName}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* 交互式产物 (Artifact) 预览卡片按钮 */}
                {msg.artifact && (
                  <button
                    onClick={() => setActiveArtifact(msg.artifact!)}
                    className="flex items-center gap-2.5 px-3.5 py-2 bg-indigo-950/50 hover:bg-indigo-900/60 border border-indigo-700/70 rounded-xl text-xs text-indigo-300 font-medium transition group shadow-md"
                  >
                    <Sparkles className="w-4 h-4 text-amber-400 group-hover:scale-110 transition" />
                    <span className="font-semibold text-slate-100">{msg.artifact.title}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-600 text-white flex items-center gap-1">
                      <span>查看交互看板</span>
                      <ExternalLink className="w-3 h-3" />
                    </span>
                  </button>
                )}

                {/* 正文气泡 */}
                {msg.content && (
                  <div
                    className={`p-4 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-indigo-600 text-white rounded-tr-none'
                        : msg.isError
                        ? 'bg-red-950/40 border border-red-800/50 text-red-300 rounded-tl-none'
                        : 'bg-surface-200 border border-slate-700/60 text-slate-100 rounded-tl-none shadow-sm'
                    }`}
                  >
                    {msg.content}
                  </div>
                )}
              </div>
            </div>
          )
        })}
        <div ref={messagesEndRef} />
      </div>
      </div>

      {/* 现代智能 Composer 输入区 (支持文件/图片上传、斜杠命令 / 与 @ 引用) */}
      <Composer
        busy={isStreaming}
        threadId={threadId}
        onSend={handleSend}
        onStop={handleStop}
        onCommand={handleCommand}
        onOpenMemory={onOpenMemory}
        onOpenDrive={onOpenDrive}
        onOpenTasks={onOpenTasks}
      />

      {/* 右侧滑出的 Artifact 交互产物全屏抽屉 */}
      <ArtifactDrawer
        artifact={activeArtifact}
        onClose={() => setActiveArtifact(null)}
      />
    </div>
  )
}
