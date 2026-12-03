import { useState, useEffect } from 'react'
import { Sidebar, type SessionItem } from './components/Sidebar.tsx'
import { ChatView } from './components/ChatView.tsx'
import { RightRail } from './components/RightRail.tsx'
import { ModelModal, type ModelItem } from './components/ModelModal.tsx'
import { MemoryModal } from './components/MemoryModal.tsx'
import { DriveModal } from './components/DriveModal.tsx'
import { TaskModal } from './components/TaskModal.tsx'

export default function App() {
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [currentSessionId, setCurrentSessionId] = useState<string>('')
  const [models, setModels] = useState<ModelItem[]>([])

  const [isModelsOpen, setIsModelsOpen] = useState(false)
  const [isMemoryOpen, setIsMemoryOpen] = useState(false)
  const [isDriveOpen, setIsDriveOpen] = useState(false)
  const [isTasksOpen, setIsTasksOpen] = useState(false)
  const [interviewPrompt, setInterviewPrompt] = useState<string>('')

  useEffect(() => {
    loadSessions()
    loadModels()
  }, [])

  const loadSessions = async () => {
    try {
      const res = await fetch('/api/sessions')
      const json = await res.json()
      const list = json.data || []
      setSessions(list)
      if (list.length > 0 && !currentSessionId) {
        setCurrentSessionId(list[0].threadId)
      } else if (list.length === 0) {
        handleNewSession()
      }
    } catch {
      // 容错处理
    }
  }

  const loadModels = async () => {
    try {
      const res = await fetch('/api/admin/models')
      const json = await res.json()
      setModels(json.data || [])
    } catch {
      // 容错处理
    }
  }

  const handleNewSession = async () => {
    try {
      const res = await fetch('/api/sessions/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '新对话' }),
      })
      const json = await res.json()
      if (json.data) {
        setSessions((prev) => [json.data, ...prev])
        setCurrentSessionId(json.data.threadId)
      }
    } catch (err: any) {
      alert('创建新会话失败: ' + err.message)
    }
  }

  return (
    <div className="flex h-screen bg-surface-300 text-slate-100 font-sans">
      {/* 侧边栏 */}
      <Sidebar
        sessions={sessions}
        currentSessionId={currentSessionId}
        onSelectSession={(th) => setCurrentSessionId(th)}
        onNewSession={handleNewSession}
      />

      {/* 主对话区 */}
      <ChatView
        threadId={currentSessionId}
        onNewSession={handleNewSession}
        onOpenMemory={() => setIsMemoryOpen(true)}
        onOpenDrive={() => setIsDriveOpen(true)}
        onOpenTasks={() => setIsTasksOpen(true)}
        interviewPrompt={interviewPrompt}
        onClearInterviewPrompt={() => setInterviewPrompt('')}
      />

      {/* 右侧工具栏 */}
      <RightRail
        onOpenModels={() => setIsModelsOpen(true)}
        onOpenMemory={() => setIsMemoryOpen(true)}
        onOpenDrive={() => setIsDriveOpen(true)}
        onOpenTasks={() => setIsTasksOpen(true)}
      />

      {/* 弹窗：模型管理 */}
      <ModelModal
        isOpen={isModelsOpen}
        onClose={() => setIsModelsOpen(false)}
        models={models}
        onRefresh={loadModels}
      />

      {/* 弹窗：长期记忆 */}
      <MemoryModal
        isOpen={isMemoryOpen}
        onClose={() => setIsMemoryOpen(false)}
      />

      {/* 弹窗：用户文件工作区 */}
      <DriveModal
        isOpen={isDriveOpen}
        onClose={() => setIsDriveOpen(false)}
      />

      {/* 弹窗：后台任务与人机确认流水 */}
      <TaskModal
        isOpen={isTasksOpen}
        onClose={() => setIsTasksOpen(false)}
        onStartInterview={(prompt) => setInterviewPrompt(prompt)}
      />
    </div>
  )
}
