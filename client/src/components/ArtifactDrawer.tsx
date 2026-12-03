import React, { useState } from 'react'
import { X, Maximize2, Minimize2, Copy, Check } from 'lucide-react'

export interface ArtifactData {
  id: string
  title: string
  html: string
  version?: number
}

interface ArtifactDrawerProps {
  artifact: ArtifactData | null
  onClose: () => void
}

export const ArtifactDrawer: React.FC<ArtifactDrawerProps> = ({ artifact, onClose }) => {
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [copied, setCopied] = useState(false)

  if (!artifact) return null

  const handleCopy = () => {
    navigator.clipboard.writeText(artifact.html)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div
      className={`fixed top-0 right-0 h-full bg-slate-900/95 border-l border-slate-800 shadow-2xl z-50 flex flex-col transition-all duration-300 backdrop-blur-md ${
        isFullScreen ? 'w-full' : 'w-full max-w-2xl'
      }`}
    >
      {/* 头部工具栏 */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/60">
        <div className="flex items-center gap-2">
          <span className="p-1.5 bg-indigo-500/10 text-indigo-400 rounded-lg text-xs font-semibold">
            Artifact
          </span>
          <h3 className="text-sm font-semibold text-slate-100 truncate max-w-xs sm:max-w-md">
            {artifact.title}
          </h3>
          {artifact.version && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
              v{artifact.version}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-slate-400">
          <button
            onClick={handleCopy}
            title="复制代码"
            className="p-1.5 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setIsFullScreen(!isFullScreen)}
            title={isFullScreen ? '退出全屏' : '全屏预览'}
            className="p-1.5 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition"
          >
            {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            onClick={onClose}
            title="关闭抽屉"
            className="p-1.5 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 实时安全 IFrame 预览区 */}
      <div className="flex-1 p-4 bg-slate-950 overflow-hidden flex flex-col">
        <iframe
          title={artifact.title}
          srcDoc={artifact.html}
          sandbox="allow-scripts allow-forms allow-same-origin"
          className="w-full h-full bg-white rounded-xl border border-slate-800 shadow-inner"
        />
      </div>
    </div>
  )
}
