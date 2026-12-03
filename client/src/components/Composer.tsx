import React, { useState, useEffect, useRef } from 'react'
import {
  Send,
  Square,
  Paperclip,
  X,
  FileText,
  Layers,
  Sparkles,
  Command,
  Loader2,
} from 'lucide-react'

export interface ComposerAttachment {
  id: string
  name: string
  path: string
  size: number
  mimeType: string
  url: string
  isUploading?: boolean
}

export interface SkillItem {
  name: string
  description: string
  source: 'builtin' | 'user'
}

interface ComposerProps {
  busy: boolean
  threadId: string
  onSend: (text: string, attachments: ComposerAttachment[]) => void
  onStop: () => void
  onCommand: (command: string, arg?: string) => void
  onOpenMemory?: () => void
  onOpenDrive?: () => void
  onOpenTasks?: () => void
}

const BUILTIN_COMMANDS = [
  { name: 'new', label: '/new', desc: '开辟新的一段会话上下文，重新开始对话' },
  { name: 'compact', label: '/compact', desc: '压缩当前会话历史，提炼上下文并释放 Token' },
  { name: 'stop', label: '/stop', desc: '强制停止正在流式回复的对话轮次' },
  { name: 'tasks', label: '/tasks', desc: '打开后台 Worker 任务面板' },
  { name: 'memory', label: '/memory', desc: '打开并编辑长期记忆 (SOUL/USER/MEMORY)' },
  { name: 'drive', label: '/drive', desc: '打开工作区文件网盘 (Drive)' },
  { name: 'help', label: '/help', desc: '查看支持的所有快捷命令与说明' },
]

export const Composer: React.FC<ComposerProps> = ({
  busy,
  threadId,
  onSend,
  onStop,
  onCommand,
  onOpenMemory,
  onOpenDrive,
  onOpenTasks,
}) => {
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([])
  const [isComposing, setIsComposing] = useState(false) // 避开中文输入法回车
  const [availableSkills, setAvailableSkills] = useState<SkillItem[]>([])
  const [driveFiles, setDriveFiles] = useState<Array<{ name: string; path: string }>>([])

  // 浮层菜单状态
  const [slashMenuOpen, setSlashMenuOpen] = useState(false)
  const [slashQuery, setSlashQuery] = useState('')
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionStart, setMentionStart] = useState(-1)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const selectedItemRef = useRef<HTMLDivElement>(null)

  // 键盘上下切换时，让高亮项始终滚动到浮层可视区内
  useEffect(() => {
    if (slashMenuOpen || mentionMenuOpen) {
      selectedItemRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedIndex, slashMenuOpen, mentionMenuOpen, slashQuery, mentionQuery])

  // 1. 初始化拉取技能列表与文件列表
  useEffect(() => {
    fetch('/api/skills')
      .then((res) => res.json())
      .then((json) => {
        if (json.success && Array.isArray(json.data)) {
          setAvailableSkills(json.data)
        }
      })
      .catch(() => {})

    fetch('/api/drive/files')
      .then((res) => res.json())
      .then((json) => {
        if (json.data && Array.isArray(json.data)) {
          setDriveFiles(json.data.filter((f: any) => !f.isDirectory))
        }
      })
      .catch(() => {})
  }, [threadId])

  // 2. 文件上传逻辑
  const handleUploadFiles = async (files: FileList | File[]) => {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const tempId = `temp_${Date.now()}_${i}`
      
      // 先推入待上传占位胶囊
      setAttachments((prev) => [
        ...prev,
        {
          id: tempId,
          name: file.name,
          path: '',
          size: file.size,
          mimeType: file.type,
          url: '',
          isUploading: true,
        },
      ])

      const formData = new FormData()
      formData.append('file', file)
      formData.append('threadId', threadId)

      try {
        const res = await fetch('/api/drive/upload', {
          method: 'POST',
          body: formData,
        })
        const json = await res.json()
        if (json.success) {
          setAttachments((prev) =>
            prev.map((att) =>
              att.id === tempId
                ? {
                    id: `att_${Date.now()}`,
                    name: json.name,
                    path: json.path,
                    size: json.size,
                    mimeType: json.mimeType,
                    url: json.url,
                    isUploading: false,
                  }
                : att
            )
          )
        }
      } catch (err) {
        setAttachments((prev) => prev.filter((att) => att.id !== tempId))
      }
    }
  }

  // 3. 剪贴板粘贴（支持 Ctrl+V 贴图）
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData.files
    if (items && items.length > 0) {
      e.preventDefault()
      handleUploadFiles(items)
    }
  }

  // 4. 输入变化与 / 和 @ 检测
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    setText(val)
    const caret = e.target.selectionStart || 0

    // 检测斜杠命令（以 / 开头，且中间无换行）
    if (val.startsWith('/') && !val.includes('\n')) {
      const query = val.slice(1, caret)
      if (!/\s/.test(query)) {
        setSlashQuery(query.toLowerCase())
        setSlashMenuOpen(true)
        setMentionMenuOpen(false)
        setSelectedIndex(0)
        return
      }
    }
    setSlashMenuOpen(false)

    // 检测 @ 引用
    const lastAt = val.lastIndexOf('@', caret - 1)
    if (lastAt >= 0 && (lastAt === 0 || /\s/.test(val[lastAt - 1]))) {
      const query = val.slice(lastAt + 1, caret)
      if (!/\s/.test(query)) {
        setMentionQuery(query.toLowerCase())
        setMentionStart(lastAt)
        setMentionMenuOpen(true)
        setSelectedIndex(0)
        return
      }
    }
    setMentionMenuOpen(false)
  }

  // 5. 过滤斜杠候选项
  const slashOptions = [
    ...BUILTIN_COMMANDS.map((c) => ({ ...c, type: 'command' as const })),
    ...availableSkills.map((s) => ({
      name: s.name,
      label: `/${s.name}`,
      desc: s.description,
      type: 'skill' as const,
    })),
  ].filter(
    (item) =>
      item.label.toLowerCase().includes(slashQuery) ||
      item.desc.toLowerCase().includes(slashQuery)
  )

  // 6. 过滤 @ 引用候选项
  const mentionOptions = [
    ...availableSkills.map((s) => ({
      name: s.name,
      label: `@${s.name}`,
      desc: `[技能] ${s.description}`,
      type: 'skill' as const,
    })),
    ...driveFiles.map((f) => ({
      name: f.name,
      label: `@${f.path}`,
      desc: `[工作区文件] ${f.path}`,
      type: 'file' as const,
    })),
  ].filter(
    (item) =>
      item.label.toLowerCase().includes(mentionQuery) ||
      item.desc.toLowerCase().includes(mentionQuery)
  )

  // 7. 选中某个斜杠命令
  const handleSelectSlash = (item: (typeof slashOptions)[0]) => {
    setSlashMenuOpen(false)
    if (item.type === 'command') {
      if (item.name === 'new') onCommand('new')
      else if (item.name === 'compact') onCommand('compact')
      else if (item.name === 'stop') onStop()
      else if (item.name === 'tasks') onOpenTasks ? onOpenTasks() : onCommand('tasks')
      else if (item.name === 'memory') onOpenMemory ? onOpenMemory() : onCommand('memory')
      else if (item.name === 'drive') onOpenDrive ? onOpenDrive() : onCommand('drive')
      else if (item.name === 'help') {
        setText('帮我列出目前支持的所有内置指令与可用技能。')
      }
      setText('')
    } else {
      setText(`激活技能: /${item.name} `)
      textareaRef.current?.focus()
    }
  }

  // 8. 选中某个 @ 引用
  const handleSelectMention = (item: (typeof mentionOptions)[0]) => {
    setMentionMenuOpen(false)
    const before = text.slice(0, mentionStart)
    const after = text.slice(textareaRef.current?.selectionStart || text.length)
    const insertText = `${item.label} `
    setText(before + insertText + after)
    setTimeout(() => {
      if (textareaRef.current) {
        const nextPos = before.length + insertText.length
        textareaRef.current.focus()
        textareaRef.current.setSelectionRange(nextPos, nextPos)
      }
    }, 10)
  }

  // 9. 键盘导航 (上下键选菜单，Enter确认或发消息)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // 菜单展开时的键盘选择
    if (slashMenuOpen && slashOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev + 1) % slashOptions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev - 1 + slashOptions.length) % slashOptions.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        handleSelectSlash(slashOptions[selectedIndex])
        return
      }
      if (e.key === 'Escape') {
        setSlashMenuOpen(false)
        return
      }
    }

    if (mentionMenuOpen && mentionOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev + 1) % mentionOptions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev - 1 + mentionOptions.length) % mentionOptions.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        handleSelectMention(mentionOptions[selectedIndex])
        return
      }
      if (e.key === 'Escape') {
        setMentionMenuOpen(false)
        return
      }
    }

    // 普通发送
    if (e.key === 'Enter' && !e.shiftKey && !isComposing) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleSend = () => {
    if (busy) return
    const trimmed = text.trim()
    if (!trimmed && attachments.length === 0) return

    // 检查是否有直接输入的客户端斜杠命令
    if (trimmed.startsWith('/')) {
      const match = trimmed.toLowerCase()
      if (match === '/new') {
        onCommand('new')
        setText('')
        return
      }
      if (match === '/compact') {
        onCommand('compact')
        setText('')
        return
      }
      if (match === '/memory' && onOpenMemory) {
        onOpenMemory()
        setText('')
        return
      }
    }

    onSend(trimmed, attachments)
    setText('')
    setAttachments([])
    setSlashMenuOpen(false)
    setMentionMenuOpen(false)
  }

  return (
    <div className="relative border-t border-slate-800 bg-surface-200/50 backdrop-blur-md p-4">
      {/* 斜杠命令浮层弹窗 */}
      {slashMenuOpen && slashOptions.length > 0 && (
        <div className="absolute bottom-full left-4 mb-2 w-96 max-h-64 overflow-y-auto bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl z-40 p-1.5 space-y-1">
          <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 flex items-center justify-between border-b border-slate-800">
            <span>快捷斜杠指令 / 技能</span>
            <span>Tab / Enter 选中</span>
          </div>
          {slashOptions.map((item, idx) => (
            <div
              key={item.label}
              ref={idx === selectedIndex ? selectedItemRef : undefined}
              onMouseDown={(e) => {
                e.preventDefault()
                handleSelectSlash(item)
              }}
              className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs cursor-pointer transition ${
                idx === selectedIndex
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-200 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {item.type === 'command' ? (
                  <Command className="w-3.5 h-3.5 opacity-70" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span className="font-mono font-medium">{item.label}</span>
              </div>
              <span className={`text-[11px] truncate max-w-[180px] ${idx === selectedIndex ? 'text-indigo-100' : 'text-slate-400'}`}>
                {item.desc}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* @ 引用浮层弹窗 */}
      {mentionMenuOpen && mentionOptions.length > 0 && (
        <div className="absolute bottom-full left-4 mb-2 w-96 max-h-64 overflow-y-auto bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl z-40 p-1.5 space-y-1">
          <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 flex items-center justify-between border-b border-slate-800">
            <span>引用专业技能 @ 或文件</span>
            <span>Tab / Enter 选中</span>
          </div>
          {mentionOptions.map((item, idx) => (
            <div
              key={item.label}
              ref={idx === selectedIndex ? selectedItemRef : undefined}
              onMouseDown={(e) => {
                e.preventDefault()
                handleSelectMention(item)
              }}
              className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs cursor-pointer transition ${
                idx === selectedIndex
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-200 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {item.type === 'skill' ? (
                  <Layers className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-blue-400" />
                )}
                <span className="font-mono font-medium">{item.label}</span>
              </div>
              <span className={`text-[11px] truncate max-w-[180px] ${idx === selectedIndex ? 'text-indigo-100' : 'text-slate-400'}`}>
                {item.desc}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 附件预览卡片条 */}
      {attachments.length > 0 && (
        <div className="max-w-4xl mx-auto flex flex-wrap gap-2 mb-2.5">
          {attachments.map((att) => {
            const isImage = att.mimeType.startsWith('image/')
            return (
              <div
                key={att.id}
                className="group relative flex items-center gap-2 bg-slate-800/90 border border-slate-700 rounded-lg p-1.5 pr-2.5 text-xs text-slate-200 shadow-sm transition hover:border-slate-600"
              >
                {att.isUploading ? (
                  <Loader2 className="w-4 h-4 text-indigo-400 animate-spin ml-1" />
                ) : isImage ? (
                  <img
                    src={att.url}
                    alt={att.name}
                    className="w-7 h-7 object-cover rounded border border-slate-700"
                  />
                ) : (
                  <div className="w-7 h-7 rounded bg-slate-700/80 flex items-center justify-center">
                    <FileText className="w-3.5 h-3.5 text-slate-300" />
                  </div>
                )}
                <div className="flex flex-col">
                  <span className="font-medium truncate max-w-[120px]">{att.name}</span>
                  <span className="text-[10px] text-slate-400">
                    {Math.round(att.size / 1024)} KB
                  </span>
                </div>
                <button
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  className="ml-1 p-0.5 text-slate-400 hover:text-red-400 rounded transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* 核心输入框容器 */}
      <div className="max-w-4xl mx-auto flex items-end gap-2 bg-surface-200 border border-slate-700/80 rounded-2xl p-2 shadow-inner focus-within:border-indigo-500/80 transition">
        {/* 文件上传触发按钮 */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) handleUploadFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          title="上传文件或图片（也支持直接粘贴截图）"
          className="p-2 text-slate-400 hover:text-slate-100 hover:bg-slate-700/50 rounded-xl transition"
        >
          <Paperclip className="w-4 h-4" />
        </button>

        {/* 动态输入区域 */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onCompositionStart={() => setIsComposing(true)}
          onCompositionEnd={() => setIsComposing(false)}
          placeholder="问任何问题、输入 / 选择命令、输入 @ 引用技能与文件（支持拖入或粘贴图片）..."
          className="flex-1 bg-transparent border-0 text-sm text-slate-100 placeholder-slate-500 resize-none focus:outline-none py-1.5 max-h-36 overflow-y-auto leading-relaxed"
        />

        {/* 发送或停止按钮 */}
        {busy ? (
          <button
            onClick={onStop}
            title="停止生成"
            className="p-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl flex items-center justify-center transition active:scale-95 shadow-md shadow-red-600/20"
          >
            <Square className="w-4 h-4 fill-current" />
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={!text.trim() && attachments.length === 0}
            title="发送消息 (Enter)"
            className="p-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-xl flex items-center justify-center transition active:scale-95 shadow-md shadow-indigo-600/20"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  )
}
