import React, { useState, useEffect } from 'react'
import { X, Brain, Save, Check } from 'lucide-react'

interface MemoryModalProps {
  isOpen: boolean
  onClose: () => void
}

type Tab = 'soul' | 'user' | 'memory'

export const MemoryModal: React.FC<MemoryModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<Tab>('memory')
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedSuccess, setSavedSuccess] = useState(false)

  useEffect(() => {
    if (isOpen) {
      loadContent(activeTab)
    }
  }, [isOpen, activeTab])

  const loadContent = async (tab: Tab) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/soul/${tab}`)
      const json = await res.json()
      setContent(json.data?.content || '')
    } catch {
      setContent('')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await fetch(`/api/soul/${activeTab}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
      setSavedSuccess(true)
      setTimeout(() => setSavedSuccess(false), 2000)
    } catch (err: any) {
      alert('保存失败: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface-200 border border-slate-700/80 rounded-2xl w-full max-w-4xl h-[82vh] flex flex-col shadow-2xl overflow-hidden">
        {/* 头部 */}
        <div className="px-6 py-4 border-b border-slate-700/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain className="w-5 h-5 text-purple-400" />
            <h2 className="text-base font-semibold text-slate-100">Soul 灵魂记忆沉淀库</h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100 p-1 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 标签栏 */}
        <div className="flex items-center gap-2 px-6 pt-3 border-b border-slate-800">
          <button
            onClick={() => setActiveTab('memory')}
            className={`px-4 py-2 text-xs font-medium rounded-t-lg transition border-b-2 ${
              activeTab === 'memory'
                ? 'border-purple-500 text-purple-300 bg-purple-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            🧠 长期记忆 (MEMORY.md)
          </button>
          <button
            onClick={() => setActiveTab('user')}
            className={`px-4 py-2 text-xs font-medium rounded-t-lg transition border-b-2 ${
              activeTab === 'user'
                ? 'border-purple-500 text-purple-300 bg-purple-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            👤 用户画像偏好 (USER.md)
          </button>
          <button
            onClick={() => setActiveTab('soul')}
            className={`px-4 py-2 text-xs font-medium rounded-t-lg transition border-b-2 ${
              activeTab === 'soul'
                ? 'border-purple-500 text-purple-300 bg-purple-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            🤖 核心设定与原则 (SOUL.md)
          </button>
        </div>

        {/* 编辑区 */}
        <div className="flex-1 p-6 flex flex-col">
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
              加载中...
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="在此输入 Markdown 内容..."
              className="flex-1 w-full bg-slate-900/90 border border-slate-700/80 rounded-xl p-4 text-sm font-mono text-slate-100 resize-none focus:outline-none focus:border-purple-500/60 leading-relaxed"
            />
          )}
        </div>

        {/* 底部按钮 */}
        <div className="px-6 py-3 border-t border-slate-800/80 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            记忆内容将在每一次对话启动时，动态注入 PM Agent 与 Worker Agent 的 System Prompt 中。
          </span>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-medium transition active:scale-95"
          >
            {savedSuccess ? (
              <>
                <Check className="w-3.5 h-3.5 text-green-300" />
                <span>已保存</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? '保存中...' : '保存记忆'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
