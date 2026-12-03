import React, { useState, useEffect, useRef } from 'react'
import {
  X,
  FolderOpen,
  FileText,
  RefreshCw,
  Folder,
  FolderPlus,
  FilePlus,
  Upload,
  Trash2,
  Pencil,
  ArrowLeft,
  ChevronRight,
  Image as ImageIcon,
  Save,
  Check,
  Download,
  Loader2,
} from 'lucide-react'

interface DriveModalProps {
  isOpen: boolean
  onClose: () => void
}

interface FileItem {
  name: string
  path: string
  isDirectory: boolean
  size: number
  updatedAt: string
}

export const DriveModal: React.FC<DriveModalProps> = ({ isOpen, onClose }) => {
  const [currentDir, setCurrentDir] = useState<string>('')
  const [files, setFiles] = useState<FileItem[]>([])
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(null)
  const [fileContent, setFileContent] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)

  // 弹窗状态：新建文件夹 / 新建文件 / 重命名
  const [actionDialog, setActionDialog] = useState<
    | { type: 'new_folder' }
    | { type: 'new_file' }
    | { type: 'rename'; item: FileItem }
    | null
  >(null)
  const [dialogInput, setDialogInput] = useState('')

  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isOpen) {
      loadFiles(currentDir)
    }
  }, [isOpen, currentDir])

  const loadFiles = async (dirPath: string = '') => {
    setLoading(true)
    try {
      const res = await fetch(`/api/drive/files?path=${encodeURIComponent(dirPath)}`)
      const json = await res.json()
      setFiles(json.data || [])
    } catch {
      setFiles([])
    } finally {
      setLoading(false)
    }
  }

  // 点击选中文件或进入目录
  const handleItemClick = async (item: FileItem) => {
    if (item.isDirectory) {
      setCurrentDir(item.path)
      setSelectedFile(null)
      setFileContent('')
    } else {
      setSelectedFile(item)
      const ext = item.name.split('.').pop()?.toLowerCase() || ''
      const isImage = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext)

      if (isImage) {
        setFileContent('')
      } else {
        try {
          const res = await fetch(`/api/drive/read?path=${encodeURIComponent(item.path)}`)
          const json = await res.json()
          setFileContent(json.data?.content || '')
        } catch {
          setFileContent('读取文件失败')
        }
      }
    }
  }

  // 保存修改 (支持 Ctrl+S)
  const handleSave = async () => {
    if (!selectedFile || selectedFile.isDirectory) return
    setSaving(true)
    try {
      const res = await fetch('/api/drive/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: selectedFile.path, content: fileContent }),
      })
      const json = await res.json()
      if (json.success) {
        setSaveSuccess(true)
        setTimeout(() => setSaveSuccess(false), 2000)
        loadFiles(currentDir)
      } else {
        alert(`保存失败: ${json.error}`)
      }
    } catch (err: any) {
      alert('保存失败: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  // 上传文件到当前目录
  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = e.target.files
    if (!uploaded || uploaded.length === 0) return

    for (let i = 0; i < uploaded.length; i++) {
      const file = uploaded[i]
      const formData = new FormData()
      formData.append('file', file)
      formData.append('dir', currentDir)

      try {
        await fetch(`/api/drive/upload?dir=${encodeURIComponent(currentDir)}`, {
          method: 'POST',
          body: formData,
        })
      } catch (err) {
        console.error('上传失败:', err)
      }
    }

    e.target.value = ''
    loadFiles(currentDir)
  }

  // 确认创建文件夹 / 创建文件 / 重命名
  const handleDialogConfirm = async () => {
    const val = dialogInput.trim()
    if (!val || !actionDialog) return

    if (actionDialog.type === 'new_folder') {
      const fullPath = currentDir ? `${currentDir}/${val}` : val
      const res = await fetch('/api/drive/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fullPath }),
      })
      const json = await res.json()
      if (!json.success) alert(json.error || '创建文件夹失败')
    } else if (actionDialog.type === 'new_file') {
      const fullPath = currentDir ? `${currentDir}/${val}` : val
      const res = await fetch('/api/drive/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fullPath, content: '' }),
      })
      const json = await res.json()
      if (json.success) {
        setSelectedFile({
          name: val,
          path: fullPath,
          isDirectory: false,
          size: 0,
          updatedAt: new Date().toISOString(),
        })
        setFileContent('')
      } else {
        alert(json.error || '创建文件失败')
      }
    } else if (actionDialog.type === 'rename') {
      const parent = currentDir
      const toPath = parent ? `${parent}/${val}` : val
      const res = await fetch('/api/drive/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: actionDialog.item.path, to: toPath }),
      })
      const json = await res.json()
      if (!json.success) alert(json.error || '重命名失败')
    }

    setActionDialog(null)
    setDialogInput('')
    loadFiles(currentDir)
  }

  // 删除文件或文件夹
  const handleDelete = async (item: FileItem, e: React.MouseEvent) => {
    e.stopPropagation()
    const confirmMsg = item.isDirectory
      ? `确定要递归删除文件夹 "${item.name}" 及其所有内容吗？`
      : `确定要删除文件 "${item.name}" 吗？`
    if (!window.confirm(confirmMsg)) return

    try {
      const res = await fetch(`/api/drive/files?path=${encodeURIComponent(item.path)}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (json.success) {
        if (selectedFile?.path === item.path) {
          setSelectedFile(null)
          setFileContent('')
        }
        loadFiles(currentDir)
      } else {
        alert(json.error || '删除失败')
      }
    } catch (err: any) {
      alert('删除失败: ' + err.message)
    }
  }

  // 面包屑导航切片
  const breadcrumbs = currentDir ? currentDir.split('/') : []

  if (!isOpen) return null

  const isSelectedImage =
    selectedFile &&
    !selectedFile.isDirectory &&
    ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(
      selectedFile.name.split('.').pop()?.toLowerCase() || ''
    )

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface-200 border border-slate-700/80 rounded-2xl w-full max-w-6xl h-[86vh] flex flex-col shadow-2xl overflow-hidden">
        {/* 顶部标题与操作栏 */}
        <div className="px-6 py-3.5 border-b border-slate-700/80 flex items-center justify-between bg-surface-200/90">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">用户个人文件工作区 (Drive)</h2>
            <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 ml-2">
              与 AI 共享读写
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* 新建文件 */}
            <button
              onClick={() => {
                setActionDialog({ type: 'new_file' })
                setDialogInput('')
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs font-medium text-slate-200 transition"
            >
              <FilePlus className="w-3.5 h-3.5 text-blue-400" />
              <span>新建文件</span>
            </button>

            {/* 新建文件夹 */}
            <button
              onClick={() => {
                setActionDialog({ type: 'new_folder' })
                setDialogInput('')
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs font-medium text-slate-200 transition"
            >
              <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
              <span>新建文件夹</span>
            </button>

            {/* 上传文件 */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleUpload}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-xs font-medium text-white transition shadow-sm"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>上传文件</span>
            </button>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-100 p-1.5 rounded-lg hover:bg-slate-800 ml-2 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 路径面包屑导航 */}
        <div className="px-6 py-2.5 bg-slate-900/50 border-b border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto text-slate-400">
            <button
              onClick={() => setCurrentDir('')}
              className={`hover:text-slate-200 font-medium ${
                currentDir === '' ? 'text-indigo-400' : ''
              }`}
            >
              工作区根目录
            </button>
            {breadcrumbs.map((segment, idx) => {
              const fullPath = breadcrumbs.slice(0, idx + 1).join('/')
              const isLast = idx === breadcrumbs.length - 1
              return (
                <React.Fragment key={fullPath}>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <button
                    onClick={() => setCurrentDir(fullPath)}
                    className={`hover:text-slate-200 font-medium ${
                      isLast ? 'text-indigo-400' : ''
                    }`}
                  >
                    {segment}
                  </button>
                </React.Fragment>
              )
            })}
          </div>

          <div className="flex items-center gap-2 text-slate-400">
            {currentDir && (
              <button
                onClick={() => {
                  const parts = currentDir.split('/')
                  parts.pop()
                  setCurrentDir(parts.join('/'))
                }}
                className="flex items-center gap-1 text-slate-400 hover:text-slate-200"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>返回上一层</span>
              </button>
            )}
            <button onClick={() => loadFiles(currentDir)} className="hover:text-slate-200 p-1">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 主体分栏 */}
        <div className="flex-1 flex overflow-hidden">
          {/* 左侧文件/文件夹目录树 */}
          <div className="w-80 border-r border-slate-800 p-3 overflow-y-auto space-y-1 bg-slate-950/40">
            {files.length === 0 ? (
              <div className="text-xs text-slate-500 py-12 text-center flex flex-col items-center gap-2">
                <FolderOpen className="w-8 h-8 text-slate-700" />
                <span>当前目录下空空如也</span>
                <span className="text-[11px] text-slate-600">点击上方按钮上传或新建</span>
              </div>
            ) : (
              files.map((item) => {
                const isSelected = selectedFile?.path === item.path
                const isImg = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(
                  item.name.split('.').pop()?.toLowerCase() || ''
                )
                return (
                  <div
                    key={item.path}
                    onClick={() => handleItemClick(item)}
                    className={`group flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer transition ${
                      isSelected
                        ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                        : 'text-slate-300 hover:bg-slate-800/80 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      {item.isDirectory ? (
                        <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : isImg ? (
                        <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                      )}
                      <span className="truncate font-medium">{item.name}</span>
                    </div>

                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                      {!item.isDirectory && (
                        <a
                          href={`/api/drive/raw?path=${encodeURIComponent(item.path)}`}
                          download={item.name}
                          onClick={(e) => e.stopPropagation()}
                          title="下载文件"
                          className="p-1 hover:text-indigo-300 text-slate-400 rounded"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setActionDialog({ type: 'rename', item })
                          setDialogInput(item.name)
                        }}
                        title="重命名"
                        className="p-1 hover:text-amber-300 text-slate-400 rounded"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => handleDelete(item, e)}
                        title="删除"
                        className="p-1 hover:text-red-400 text-slate-400 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* 右侧编辑与预览工作台 */}
          <div className="flex-1 flex flex-col bg-slate-900/60 overflow-hidden">
            {selectedFile ? (
              <>
                {/* 编辑器工具栏 */}
                <div className="px-6 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-200">
                      {selectedFile.path}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      ({Math.round(selectedFile.size / 1024)} KB)
                    </span>
                  </div>

                  {!isSelectedImage && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500">支持快捷键 Ctrl + S</span>
                      <button
                        onClick={handleSave}
                        disabled={saving}
                        className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition ${
                          saveSuccess
                            ? 'bg-emerald-600 text-white'
                            : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                        }`}
                      >
                        {saving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : saveSuccess ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>{saveSuccess ? '已保存' : '保存修改'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* 预览 / 编辑主体 */}
                <div className="flex-1 p-4 overflow-hidden flex flex-col">
                  {isSelectedImage ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-slate-950/80 rounded-xl border border-slate-800/80 overflow-auto">
                      <img
                        src={`/api/drive/raw?path=${encodeURIComponent(selectedFile.path)}`}
                        alt={selectedFile.name}
                        className="max-h-[60vh] max-w-full rounded-lg object-contain shadow-lg border border-slate-700"
                      />
                      <span className="text-xs text-slate-400 mt-4 font-mono">
                        {selectedFile.name}
                      </span>
                    </div>
                  ) : (
                    <textarea
                      value={fileContent}
                      onChange={(e) => setFileContent(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                          e.preventDefault()
                          handleSave()
                        }
                      }}
                      placeholder="开始在此处编写代码或编辑文本..."
                      className="w-full flex-1 bg-slate-950 text-slate-200 font-mono text-xs p-4 rounded-xl border border-slate-800 focus:outline-none focus:border-indigo-500/80 resize-none leading-relaxed"
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-slate-500 text-xs p-6 space-y-2">
                <FileText className="w-12 h-12 text-slate-700 mb-2" />
                <p className="font-medium text-slate-400">选择左侧的文件进行预览或在线编辑</p>
                <p className="text-slate-600 text-[11px]">
                  支持代码编辑、Markdown 记事、图片预览以及随时保存
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 交互弹窗：新建文件夹 / 新建文件 / 重命名 */}
        {actionDialog && (
          <div className="fixed inset-0 z-60 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 w-full max-w-sm shadow-2xl space-y-4">
              <h3 className="text-sm font-semibold text-slate-100">
                {actionDialog.type === 'new_folder' && '新建文件夹'}
                {actionDialog.type === 'new_file' && '新建文件 (例如 main.py 或 note.md)'}
                {actionDialog.type === 'rename' && '重命名'}
              </h3>

              <input
                type="text"
                autoFocus
                value={dialogInput}
                onChange={(e) => setDialogInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleDialogConfirm()
                  if (e.key === 'Escape') setActionDialog(null)
                }}
                placeholder="请输入名称..."
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
              />

              <div className="flex items-center justify-end gap-2 text-xs">
                <button
                  onClick={() => setActionDialog(null)}
                  className="px-3 py-1.5 rounded-lg text-slate-400 hover:bg-slate-800"
                >
                  取消
                </button>
                <button
                  onClick={handleDialogConfirm}
                  disabled={!dialogInput.trim()}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 font-medium"
                >
                  确定
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
