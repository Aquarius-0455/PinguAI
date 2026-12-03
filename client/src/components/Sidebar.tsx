import React from 'react'
import { PinguLogo } from './PinguLogo.tsx'
import { MessageSquare, Plus } from 'lucide-react'

export interface SessionItem {
  id: string
  threadId: string
  title: string
  updatedAt: string
}

interface SidebarProps {
  sessions: SessionItem[]
  currentSessionId: string
  onSelectSession: (threadId: string) => void
  onNewSession: () => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  sessions,
  currentSessionId,
  onSelectSession,
  onNewSession,
}) => {
  return (
    <div className="w-64 h-screen shrink-0 bg-surface-200 border-r border-slate-800 flex flex-col">
      {/* 顶部 Logo & 新建对话 */}
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2.5 px-2 py-1">
          <PinguLogo className="w-9 h-9 drop-shadow-md" />
          <div>
            <h1 className="font-bold text-slate-100 text-sm tracking-wide">PinguAI</h1>
            <p className="text-xs text-slate-400">Autonomous Dual-Agent</p>
          </div>
        </div>

        <button
          onClick={onNewSession}
          className="flex items-center justify-center gap-2 w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition shadow-sm active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" />
          <span>新对话 (/new)</span>
        </button>
      </div>

      {/* 会话列表 */}
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
          历史会话
        </div>
        {sessions.map((session) => {
          const isActive = session.threadId === currentSessionId
          return (
            <button
              key={session.id}
              onClick={() => onSelectSession(session.threadId)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm transition group ${
                isActive
                  ? 'bg-indigo-600/20 text-indigo-300 font-medium border border-indigo-500/30'
                  : 'text-slate-300 hover:bg-slate-800/60 hover:text-slate-100'
              }`}
            >
              <MessageSquare className={`w-4 h-4 shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
              <span className="truncate flex-1">{session.title || '新对话'}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
