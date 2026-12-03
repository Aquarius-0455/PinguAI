import React from 'react'
import { Settings, Brain, FolderOpen, Activity } from 'lucide-react'

interface RightRailProps {
  onOpenModels: () => void
  onOpenMemory: () => void
  onOpenDrive: () => void
  onOpenTasks: () => void
}

export const RightRail: React.FC<RightRailProps> = ({
  onOpenModels,
  onOpenMemory,
  onOpenDrive,
  onOpenTasks,
}) => {
  const items = [
    { label: '任务与确认流水', icon: Activity, color: 'text-emerald-400', onClick: onOpenTasks },
    { label: '用户文件工作区', icon: FolderOpen, color: 'text-amber-400', onClick: onOpenDrive },
    { label: 'Soul 灵魂记忆', icon: Brain, color: 'text-purple-400', onClick: onOpenMemory },
    { label: '模型配置网关', icon: Settings, color: 'text-indigo-400', onClick: onOpenModels },
  ]

  return (
    <nav
      aria-label="工具栏"
      className="w-14 h-screen shrink-0 bg-surface-200 border-l border-slate-800 flex flex-col items-center py-4 gap-2"
    >
      {items.map(({ label, icon: Icon, color, onClick }) => (
        <div key={label} className="relative group">
          <button
            onClick={onClick}
            aria-label={label}
            className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Icon className={`w-5 h-5 ${color}`} />
          </button>
          {/* 悬停提示 */}
          <span className="pointer-events-none absolute right-full top-1/2 -translate-y-1/2 mr-2 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-900 opacity-0 shadow-lg transition group-hover:opacity-100 group-focus-within:opacity-100 z-30">
            {label}
          </span>
        </div>
      ))}
    </nav>
  )
}
