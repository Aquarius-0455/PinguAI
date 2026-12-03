import React, { useState, useEffect } from 'react'
import {
  X,
  ListTodo,
  ShieldCheck,
  RefreshCw,
  Trash2,
  Check,
  AlertTriangle,
  Activity,
  Plus,
  Play,
  Pause,
  Clock,
  Sparkles,
  ChevronRight,
  Database,
  Calendar,
} from 'lucide-react'

interface TaskModalProps {
  isOpen: boolean
  onClose: () => void
  initialTab?: 'jobs' | 'confirmations'
  onStartInterview?: (prompt: string) => void
}

interface JobItem {
  id: string
  title: string
  instructions: string
  tier: string
  triggerType: string // NOW, AT, CRON, CHECK
  runAt?: string | null
  cron?: string | null
  timezone?: string | null
  checkQuery?: string | null
  status: string // ACTIVE, PAUSED, ENDED
  lastCheckedAt?: string | null
  lastCheckResult?: string | null
  createdAt: string
}

interface RunItem {
  id: string
  jobId: string
  trigger: string
  status: string
  resultState?: string
  summary?: string
  files?: Array<{ path: string; name: string; size: number }>
  startedAt?: string
  endedAt?: string
}

interface ConfirmationItem {
  id: string
  title: string
  description: string
  status: string // PENDING, APPROVED, DECLINED, EXPIRED
  jobId?: string | null
  jobSpec?: Record<string, unknown>
  declineReason?: string
  createdAt: string
  decidedAt?: string
}

const TEMPLATES = [
  {
    key: 'forexReport',
    title: '每日情报与外汇早报',
    desc: '每天早上 09:00 调用真实 MCP 工具获取汇率与天气，生成早报存入网盘。',
  },
  {
    key: 'systemHealthCheck',
    title: '系统流水与健康巡检',
    desc: '每小时通过 SQL 条件检查失败任务与超时确认卡，有异常才唤醒 AI 告警。',
  },
  {
    key: 'memoryReview',
    title: '长期记忆每日自愈复盘',
    desc: '每天下班自动总结当天对话要点，将用户习惯和偏好沉淀进 USER.md。',
  },
  {
    key: 'dataScriptRunner',
    title: '工作区脚本定时批处理',
    desc: '每天深夜在安全沙箱中执行工作区 Python 数据脚本，产出报表文件。',
  },
]

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'jobs',
  onStartInterview,
}) => {
  const [activeTab, setActiveTab] = useState<'jobs' | 'confirmations'>(initialTab)
  const [jobs, setJobs] = useState<JobItem[]>([])
  const [runs, setRuns] = useState<RunItem[]>([])
  const [confirmations, setConfirmations] = useState<ConfirmationItem[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedJob, setSelectedJob] = useState<JobItem | null>(null)

  useEffect(() => {
    if (isOpen) {
      loadData()
    }
  }, [isOpen])

  const loadData = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/jobs')
      const json = await res.json()
      setJobs(json.data?.jobs || [])
      setRuns(json.data?.runs || [])
      setConfirmations(json.data?.confirmations || [])
    } catch {
      setJobs([])
      setRuns([])
      setConfirmations([])
    } finally {
      setLoading(false)
    }
  }

  // 发起 AI 访谈
  const handleLaunchInterview = (prompt: string) => {
    if (onStartInterview) {
      onStartInterview(prompt)
      onClose()
    } else {
      alert('请在对话输入框中发送：\n\n' + prompt)
    }
  }

  // 批准确认卡
  const handleApprove = async (id: string) => {
    try {
      const res = await fetch(`/api/confirmations/${id}/approve`, { method: 'POST' })
      const json = await res.json()
      if (json.success) {
        loadData()
      } else {
        alert('操作失败: ' + (json.error || '未知错误'))
      }
    } catch (err: any) {
      alert('操作失败: ' + err.message)
    }
  }

  // 拒绝确认卡
  const handleDecline = async (id: string) => {
    const reason = window.prompt('请输入拒绝原因（大模型会阅读并调整策略）：', '风险过高或暂不需要')
    if (reason === null) return

    try {
      await fetch(`/api/confirmations/${id}/decline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      })
      loadData()
    } catch (err: any) {
      alert('操作失败: ' + err.message)
    }
  }

  // 立即执行定时任务
  const handleRunNow = async (jobId: string) => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/run`, { method: 'POST' })
      const json = await res.json()
      if (json.success) {
        alert('已成功触发立即执行！')
        loadData()
      } else {
        alert('执行失败: ' + json.error)
      }
    } catch (err: any) {
      alert('操作异常: ' + err.message)
    }
  }

  // 暂停定时任务
  const handlePauseJob = async (jobId: string) => {
    try {
      await fetch(`/api/jobs/${jobId}/pause`, { method: 'POST' })
      loadData()
    } catch (err: any) {
      alert('暂停失败: ' + err.message)
    }
  }

  // 恢复定时任务
  const handleResumeJob = async (jobId: string) => {
    try {
      await fetch(`/api/jobs/${jobId}/resume`, { method: 'POST' })
      loadData()
    } catch (err: any) {
      alert('恢复失败: ' + err.message)
    }
  }

  // 删除任务
  const handleDeleteJob = async (jobId: string) => {
    if (!window.confirm('确定要删除该任务吗？此操作不可撤销。')) return
    try {
      await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' })
      loadData()
      if (selectedJob?.id === jobId) setSelectedJob(null)
    } catch (err: any) {
      alert('删除失败: ' + err.message)
    }
  }

  // 取消正在执行的流水
  const handleStopRun = async (runId: string) => {
    if (!window.confirm('确定要取消此任务流水吗？')) return
    try {
      await fetch(`/api/jobs/runs/${runId}/stop`, { method: 'POST' })
      loadData()
    } catch (err: any) {
      alert('取消失败: ' + err.message)
    }
  }

  if (!isOpen) return null

  const pendingConfirmations = confirmations.filter((c) => c.status === 'PENDING')
  const scheduledJobs = jobs.filter((j) => j.triggerType !== 'NOW')

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface-200 border border-slate-700/80 rounded-2xl w-full max-w-4xl h-[86vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* 顶部标题与 Tab 栏 */}
        <div className="px-6 py-4 border-b border-slate-700/80 flex items-center justify-between bg-surface-200/90">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-600/10 text-indigo-400 rounded-xl">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">任务中心与人机协同审批</h2>
              <p className="text-xs text-slate-400">
                支持定时任务(AT/CRON)、智能条件巡检(CHECK)与高危操作授权卡片
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={loadData}
              title="刷新数据"
              className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab 切换栏 */}
        <div className="px-6 border-b border-slate-800 bg-slate-900/40 flex items-center gap-4 text-xs font-medium">
          <button
            onClick={() => setActiveTab('jobs')}
            className={`py-3 flex items-center gap-2 border-b-2 transition ${
              activeTab === 'jobs'
                ? 'border-indigo-500 text-indigo-400 font-semibold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ListTodo className="w-4 h-4" />
            <span>任务队列与定时巡检</span>
            <span className="px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[10px]">
              {jobs.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('confirmations')}
            className={`py-3 flex items-center gap-2 border-b-2 transition ${
              activeTab === 'confirmations'
                ? 'border-amber-500 text-amber-400 font-semibold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>人机协同确认记录</span>
            {pendingConfirmations.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px] animate-pulse">
                {pendingConfirmations.length} 待确认
              </span>
            )}
          </button>
        </div>

        {/* 主体滚动内容 */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* TAB 1: 任务管理 */}
          {activeTab === 'jobs' && (
            <div className="space-y-6">
              {/* 1. 新建定时任务引导入口 */}
              <div className="bg-gradient-to-r from-indigo-950/40 via-purple-950/30 to-slate-900/40 border border-indigo-500/30 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    <span className="text-xs font-semibold text-slate-200">
                      快速创建无人值守定时 / 周期任务 (Schedule Task)
                    </span>
                  </div>
                  <button
                    onClick={() =>
                      handleLaunchInterview(
                        '我想创建一个新的定时任务。请激活 schedule-task 技能，通过访谈帮我明确任务目标、执行条件和细节，确认后再交办。'
                      )
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white shadow-lg transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ 新建定时任务</span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  点击模板将进入 AI 访谈流程，大模型会在 1-2 轮内快速确认调度时刻、时区与判别口径，并在生成人机确认卡后自动交办：
                </p>

                {/* 常用模板 Chips */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {TEMPLATES.map((tmpl) => (
                    <button
                      key={tmpl.key}
                      onClick={() =>
                        handleLaunchInterview(
                          `我想创建一个定时任务：${tmpl.title}——${tmpl.desc}\n请激活 schedule-task 技能，按访谈流程和我逐项确认任务细节（执行条件、时间、输出要求等），确认后再交办。`
                        )
                      }
                      title={tmpl.desc}
                      className="group flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-700/80 bg-slate-900/60 hover:bg-indigo-600/20 hover:border-indigo-500/50 text-xs text-slate-300 hover:text-indigo-300 transition"
                    >
                      <span>{tmpl.title}</span>
                      <ChevronRight className="w-3 h-3 text-slate-500 group-hover:text-indigo-400 transition" />
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. 定时与条件巡检任务 (AT / CRON / CHECK) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                  <Clock className="w-4 h-4 text-indigo-400" />
                  <span>定时与条件巡检任务 ({scheduledJobs.length})</span>
                </div>

                {scheduledJobs.length === 0 ? (
                  <div className="py-8 text-center text-slate-500 text-xs bg-slate-900/30 rounded-xl border border-slate-800/80">
                    暂无定时任务，可点击上方「+ 新建定时任务」或选择预置模板
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {scheduledJobs.map((job) => (
                      <div
                        key={job.id}
                        className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-3 hover:border-slate-700 transition"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                                  job.triggerType === 'CHECK'
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    : job.triggerType === 'CRON'
                                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                                      : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                                }`}
                              >
                                {job.triggerType}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                  job.status === 'ACTIVE'
                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                    : job.status === 'PAUSED'
                                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                                }`}
                              >
                                {job.status === 'ACTIVE'
                                  ? '运行中'
                                  : job.status === 'PAUSED'
                                    ? '已暂停'
                                    : '已结束'}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-400 border border-slate-700">
                                {job.tier}
                              </span>
                              <h3 className="text-sm font-semibold text-slate-100">{job.title}</h3>
                            </div>

                            {/* 调度信息 */}
                            <div className="flex items-center gap-4 text-[11px] text-slate-400 pt-1">
                              {job.cron && (
                                <span className="flex items-center gap-1 font-mono text-indigo-300">
                                  <Calendar className="w-3 h-3" />
                                  <span>Cron: {job.cron}</span>
                                </span>
                              )}
                              {job.runAt && (
                                <span className="flex items-center gap-1 font-mono text-blue-300">
                                  <Clock className="w-3 h-3" />
                                  <span>时刻: {new Date(job.runAt).toLocaleString()}</span>
                                </span>
                              )}
                              {job.timezone && <span>时区: {job.timezone}</span>}
                            </div>
                          </div>

                          {/* 操作按钮组 */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleRunNow(job.id)}
                              title="立即执行一次"
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1 transition"
                            >
                              <Play className="w-3 h-3 text-emerald-400" />
                              <span>立即执行</span>
                            </button>

                            {job.status === 'ACTIVE' ? (
                              <button
                                onClick={() => handlePauseJob(job.id)}
                                title="暂停任务"
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-amber-300 flex items-center gap-1 transition"
                              >
                                <Pause className="w-3 h-3" />
                                <span>暂停</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleResumeJob(job.id)}
                                title="恢复任务"
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-emerald-300 flex items-center gap-1 transition"
                              >
                                <Play className="w-3 h-3" />
                                <span>恢复</span>
                              </button>
                            )}

                            <button
                              onClick={() => handleDeleteJob(job.id)}
                              title="删除任务"
                              className="p-1 rounded bg-slate-800 hover:bg-red-900/30 text-slate-400 hover:text-red-400 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* 指令与 CheckQuery */}
                        <div className="bg-slate-950/50 rounded-lg p-2.5 text-xs text-slate-300 font-mono space-y-2 border border-slate-800/80">
                          <p className="line-clamp-2 text-slate-400">{job.instructions}</p>
                          {job.checkQuery && (
                            <div className="pt-1 border-t border-slate-800/60 flex items-center gap-2 text-[11px] text-amber-300/80">
                              <Database className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">SQL探测: {job.checkQuery}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. 立即执行的任务流水 (NOW & Manual) */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                  <ListTodo className="w-4 h-4 text-slate-400" />
                  <span>即时任务与历史流水 ({runs.length})</span>
                </div>

                {runs.length === 0 ? (
                  <div className="py-6 text-center text-slate-500 text-xs bg-slate-900/30 rounded-xl border border-slate-800/80">
                    暂无任务执行流水
                  </div>
                ) : (
                  <div className="space-y-2">
                    {runs.slice(0, 10).map((run) => (
                      <div
                        key={run.id}
                        className="bg-slate-900/40 border border-slate-800/80 rounded-xl p-3 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                              run.status === 'RUNNING'
                                ? 'bg-indigo-500/20 text-indigo-300 animate-pulse'
                                : run.status === 'COMPLETED'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : run.status === 'FAILED'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {run.status}
                          </span>
                          <span className="text-slate-300 font-mono">Run #{run.id}</span>
                          <span className="text-slate-500 text-[11px]">
                            {run.startedAt ? new Date(run.startedAt).toLocaleTimeString() : '排队中'}
                          </span>
                          {run.summary && (
                            <span className="text-slate-400 truncate max-w-md">{run.summary}</span>
                          )}
                        </div>

                        {run.status === 'RUNNING' && (
                          <button
                            onClick={() => handleStopRun(run.id)}
                            className="px-2 py-1 rounded bg-rose-950/30 text-rose-400 hover:bg-rose-900/50 text-[11px] transition"
                          >
                            取消运行
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: 人机协同确认记录 */}
          {activeTab === 'confirmations' && (
            <div className="space-y-6">
              {/* 待确认的高危/定时授权卡片 */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                  <AlertTriangle className="w-4 h-4" />
                  <span>待你确认的授权卡片 ({pendingConfirmations.length})</span>
                </div>

                {pendingConfirmations.length === 0 ? (
                  <div className="py-12 text-center text-slate-500 text-xs bg-slate-900/30 rounded-xl border border-slate-800/80 space-y-1">
                    <p>当前没有待审批的操作</p>
                    <p className="text-[11px] text-slate-600">
                      当 AI 安排定时任务或涉及高危写操作时，会先发起卡片请你授权
                    </p>
                  </div>
                ) : (
                  pendingConfirmations.map((conf) => (
                    <div
                      key={conf.id}
                      className="bg-amber-950/20 border border-amber-500/40 rounded-xl p-4 space-y-3 shadow-lg"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            待确认
                          </span>
                          <h3 className="text-sm font-semibold text-slate-100">{conf.title}</h3>
                        </div>
                        <span className="text-[11px] text-amber-400/80">
                          {new Date(conf.createdAt).toLocaleTimeString()} 发起
                        </span>
                      </div>

                      <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed bg-slate-900/70 p-3 rounded-lg border border-slate-800">
                        {conf.description}
                      </p>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          onClick={() => handleDecline(conf.id)}
                          className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs text-slate-300 transition"
                        >
                          拒绝
                        </button>
                        <button
                          onClick={() => handleApprove(conf.id)}
                          className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white shadow transition"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>批准并授权启动</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* 历史确认与拒绝记录 */}
              <div className="space-y-3 pt-4 border-t border-slate-800">
                <span className="text-xs font-semibold text-slate-400">历史确认记录</span>
                {confirmations.filter((c) => c.status !== 'PENDING').length === 0 ? (
                  <p className="text-xs text-slate-600">暂无历史确认记录</p>
                ) : (
                  <div className="space-y-2">
                    {confirmations
                      .filter((c) => c.status !== 'PENDING')
                      .map((conf) => (
                        <div
                          key={conf.id}
                          className="bg-slate-900/40 border border-slate-800/80 rounded-xl p-3 flex items-center justify-between text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  conf.status === 'APPROVED'
                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                    : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                }`}
                              >
                                {conf.status === 'APPROVED' ? '已允许' : '已拒绝'}
                              </span>
                              <span className="font-medium text-slate-200">{conf.title}</span>
                            </div>
                            {conf.declineReason && (
                              <p className="text-[11px] text-rose-400/80">
                                拒绝原因: {conf.declineReason}
                              </p>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {conf.decidedAt
                              ? new Date(conf.decidedAt).toLocaleString()
                              : new Date(conf.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
