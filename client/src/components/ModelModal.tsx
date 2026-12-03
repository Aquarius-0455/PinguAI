import React, { useState } from 'react'
import { X, Plus, Sparkles, Trash2, Cpu } from 'lucide-react'

export interface ModelItem {
  id: string
  code: string
  label: string
  provider: 'OPENAI' | 'ANTHROPIC' | 'GOOGLE'
  modelId: string
  baseUrl: string | null
  apiKeyConfigured: boolean
  contextWindow: number | null
  supportsThinking: boolean
  enabled: boolean
  tier: 'FLASH' | 'PRO' | 'ULTRA' | null
  defaultThinkingLevel: string | null
}

interface ModelModalProps {
  isOpen: boolean
  onClose: () => void
  models: ModelItem[]
  onRefresh: () => void
}

const PRESETS = [
  {
    code: 'deepseek-v3',
    label: 'DeepSeek V3',
    provider: 'OPENAI' as const,
    modelId: 'deepseek-chat',
    baseUrl: 'https://api.deepseek.com/v1',
    tier: 'FLASH' as const,
    supportsThinking: false,
  },
  {
    code: 'deepseek-r1',
    label: 'DeepSeek R1 (推理版)',
    provider: 'OPENAI' as const,
    modelId: 'deepseek-reasoner',
    baseUrl: 'https://api.deepseek.com/v1',
    tier: 'PRO' as const,
    supportsThinking: true,
    defaultThinkingLevel: 'ADVANCED',
  },
  {
    code: 'gpt-4o',
    label: 'OpenAI GPT-4o',
    provider: 'OPENAI' as const,
    modelId: 'gpt-4o',
    baseUrl: 'https://api.openai.com/v1',
    tier: 'PRO' as const,
    supportsThinking: false,
  },
  {
    code: 'claude-3-7-sonnet',
    label: 'Claude 3.7 Sonnet',
    provider: 'ANTHROPIC' as const,
    modelId: 'claude-3-7-sonnet-20250219',
    baseUrl: null,
    tier: 'ULTRA' as const,
    supportsThinking: true,
    defaultThinkingLevel: 'STANDARD',
  },
  {
    code: 'qwen-max',
    label: '通义千问 Qwen Max (兼容 OpenAI 转发)',
    provider: 'OPENAI' as const,
    modelId: 'qwen-max',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    tier: 'PRO' as const,
    supportsThinking: false,
  },
  {
    code: 'kimi-moonshot',
    label: 'Kimi Moonshot (兼容 OpenAI 转发)',
    provider: 'OPENAI' as const,
    modelId: 'moonshot-v1-128k',
    baseUrl: 'https://api.moonshot.cn/v1',
    tier: 'PRO' as const,
    supportsThinking: false,
  },
  {
    code: 'ollama-local',
    label: 'Ollama 本地模型 (如 qwen2.5:32b)',
    provider: 'OPENAI' as const,
    modelId: 'qwen2.5:32b',
    baseUrl: 'http://localhost:11434/v1',
    tier: 'FLASH' as const,
    supportsThinking: false,
  },
]

export const ModelModal: React.FC<ModelModalProps> = ({
  isOpen,
  onClose,
  models,
  onRefresh,
}) => {
  const [editingModel, setEditingModel] = useState<Partial<ModelItem> & { apiKey?: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!isOpen) return null

  const handleApplyPreset = (preset: typeof PRESETS[0]) => {
    setEditingModel({
      code: preset.code,
      label: preset.label,
      provider: preset.provider,
      modelId: preset.modelId,
      baseUrl: preset.baseUrl,
      tier: preset.tier,
      supportsThinking: preset.supportsThinking,
      defaultThinkingLevel: preset.defaultThinkingLevel || null,
      apiKey: '',
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingModel) return
    setSubmitting(true)
    try {
      const isEdit = !!editingModel.id
      const url = isEdit ? `/api/admin/models/${editingModel.id}` : '/api/admin/models'
      const method = isEdit ? 'PATCH' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingModel),
      })
      if (!res.ok) {
        const data = await res.json()
        alert(data.error || '保存失败')
      } else {
        setEditingModel(null)
        onRefresh()
      }
    } catch (err: any) {
      alert(err.message || '网络异常')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('确定删除该模型配置吗？')) return
    await fetch(`/api/admin/models/${id}`, { method: 'DELETE' })
    onRefresh()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface-200 border border-slate-700/80 rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        {/* 头部 */}
        <div className="px-6 py-4 border-b border-slate-700/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-100">模型管理与网关转发配置</h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100 p-1 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 内容区 */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* 快捷预设入口 */}
          <div>
            <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>快速添加官方/国产/转发模型预设</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => handleApplyPreset(p)}
                  className="px-3 py-2 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 rounded-lg text-left text-xs transition text-slate-200 truncate group"
                >
                  <div className="font-medium text-slate-100 truncate group-hover:text-indigo-300">
                    {p.label}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{p.modelId}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 表单（如果处于编辑/新增状态） */}
          {editingModel && (
            <form onSubmit={handleSave} className="bg-slate-800/50 border border-indigo-500/40 rounded-xl p-4 space-y-3">
              <div className="text-sm font-semibold text-indigo-300">
                {editingModel.id ? '编辑模型' : '新增模型'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">唯一标识 (Code)</label>
                  <input
                    type="text"
                    required
                    disabled={!!editingModel.id}
                    value={editingModel.code || ''}
                    onChange={(e) => setEditingModel({ ...editingModel, code: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">展示名称 (Label)</label>
                  <input
                    type="text"
                    required
                    value={editingModel.label || ''}
                    onChange={(e) => setEditingModel({ ...editingModel, label: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Provider 协议类型</label>
                  <select
                    value={editingModel.provider || 'OPENAI'}
                    onChange={(e) => setEditingModel({ ...editingModel, provider: e.target.value as any })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100"
                  >
                    <option value="OPENAI">OPENAI (兼容 OneAPI / DeepSeek / 通义 / Kimi / Ollama)</option>
                    <option value="ANTHROPIC">ANTHROPIC (Claude 官方/自建代理)</option>
                    <option value="GOOGLE">GOOGLE (Gemini 官方/代理)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">模型 ID (Model ID)</label>
                  <input
                    type="text"
                    required
                    value={editingModel.modelId || ''}
                    onChange={(e) => setEditingModel({ ...editingModel, modelId: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs text-slate-400 block mb-1">Base URL (网关/转发地址，可选)</label>
                  <input
                    type="text"
                    placeholder="例如: https://api.deepseek.com/v1 或自己的 OneAPI 转发地址"
                    value={editingModel.baseUrl || ''}
                    onChange={(e) => setEditingModel({ ...editingModel, baseUrl: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs text-slate-400 block mb-1">API Key 密钥</label>
                  <input
                    type="password"
                    placeholder={editingModel.apiKeyConfigured ? '已配置 (留空表示不修改)' : '填入 API Key'}
                    value={editingModel.apiKey || ''}
                    onChange={(e) => setEditingModel({ ...editingModel, apiKey: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">执行档位 (Tier)</label>
                  <select
                    value={editingModel.tier || ''}
                    onChange={(e) => setEditingModel({ ...editingModel, tier: (e.target.value || null) as any })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100"
                  >
                    <option value="">不指定档位</option>
                    <option value="FLASH">FLASH 快速档 (PM Agent 调度使用)</option>
                    <option value="PRO">PRO 高级档 (Worker Agent 常用)</option>
                    <option value="ULTRA">ULTRA 顶级档 (Worker 重度思考)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">思考强度支持</label>
                  <div className="flex items-center gap-4 mt-2">
                    <label className="flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingModel.supportsThinking || false}
                        onChange={(e) => setEditingModel({ ...editingModel, supportsThinking: e.target.checked })}
                      />
                      <span>支持深度推理/Thinking</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingModel(null)}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-medium"
                >
                  {submitting ? '保存中...' : '确认保存'}
                </button>
              </div>
            </form>
          )}

          {/* 已配置模型列表 */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                已注册模型列表 ({models.length})
              </span>
              {!editingModel && (
                <button
                  onClick={() => setEditingModel({ provider: 'OPENAI', supportsThinking: false })}
                  className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>手动添加模型</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {models.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between p-3 bg-slate-800/40 border border-slate-700/60 rounded-xl hover:border-slate-600 transition"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center font-bold text-xs text-indigo-400">
                      {m.provider[0]}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm text-slate-100">{m.label}</span>
                        {m.tier && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 font-semibold">
                            {m.tier}
                          </span>
                        )}
                        {m.supportsThinking && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            Thinking
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5 font-mono">
                        {m.modelId} {m.baseUrl ? `· ${m.baseUrl}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setEditingModel(m)}
                      className="px-2.5 py-1 text-xs text-slate-300 hover:text-slate-100 bg-slate-700/60 hover:bg-slate-700 rounded-md transition"
                    >
                      编辑
                    </button>
                    <button
                      onClick={() => handleDelete(m.id)}
                      className="p-1 text-slate-500 hover:text-red-400 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
