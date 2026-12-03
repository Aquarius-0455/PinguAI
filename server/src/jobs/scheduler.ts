import { Cron } from 'croner'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { runReadOnlyQuery } from '../db/readonly.js'
import { agentJob, type AgentJobRow } from '../db/schema.js'
import { backoffMs } from './runner.js'
import { kickJobRunner } from './kick.js'
import { hasActiveRun, insertRun, updateJob } from './repository.js'

let schedulerTimer: NodeJS.Timeout | null = null
let polling = false

/**
 * 启动任务时钟：周期性扫描 ACTIVE 的 AT、CRON 与 CHECK 任务，到点就往队列里放一次执行，
 * 真正的执行由 runner 领取。
 *
 * - 停机期间错过的触发：重启后第一次扫描就会补上一次（多次合并成一次）
 * - 上一次执行还没结束就不再叠一次
 * - 失败后按 runner 的退避规则暂停触发
 */
export function startJobScheduler(intervalMs: number = 30_000): void {
  if (schedulerTimer) return
  console.log('[Scheduler] 定时任务调度器已启动，轮询周期: %d ms', intervalMs)
  schedulerTimer = setInterval(() => {
    void pollScheduledJobs().catch((err: unknown) => console.error('[Scheduler] 轮询异常:', err instanceof Error ? err.message : err))
  }, intervalMs)
  void pollScheduledJobs().catch((err: unknown) => console.error('[Scheduler] 首次轮询异常:', err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message).slice(0, 200) : err))
}

export function stopJobScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
}

/** 下一次触发时间；cron 或时区不合法返回 null */
export function nextFireTime(job: Pick<AgentJobRow, 'cron' | 'timezone' | 'lastFiredAt' | 'createdAt'>): Date | null {
  if (!job.cron) return null
  try {
    return new Cron(job.cron, { timezone: job.timezone ?? undefined }).nextRun(job.lastFiredAt ?? job.createdAt)
  } catch {
    return null
  }
}

/** 占住这次触发：只有把 last_fired_at 从旧值改成现在的那一次调用能继续，防止重复触发 */
async function claimFire(job: AgentJobRow, now: Date): Promise<boolean> {
  const rows = await db()
    .update(agentJob)
    .set({ lastFiredAt: now, updatedAt: now })
    .where(
      and(
        eq(agentJob.id, job.id),
        eq(agentJob.status, 'ACTIVE'),
        job.lastFiredAt ? eq(agentJob.lastFiredAt, job.lastFiredAt) : isNull(agentJob.lastFiredAt),
      ),
    )
    .returning({ id: agentJob.id })
  return rows.length > 0
}

async function recordCheckFailure(job: AgentJobRow, message: string): Promise<void> {
  const failures = job.consecutiveFailures + 1
  await updateJob(job.id, {
    lastCheckResult: `检查出错：${message}`.slice(0, 250),
    consecutiveFailures: failures,
    backoffUntil: new Date(Date.now() + backoffMs(failures)),
  })
}

async function fireOnce(job: AgentJobRow, now: Date): Promise<void> {
  if (job.triggerType === 'AT') {
    if (!job.runAt || job.runAt > now) return
    // 已经触发过（上次触发后、标记结束前进程退出了）：只补上结束标记，不再触发
    if (job.lastFiredAt) {
      await updateJob(job.id, { status: 'ENDED' })
      return
    }
    if (!(await claimFire(job, now))) return
    await insertRun(job, 'AT')
    await updateJob(job.id, { status: 'ENDED' })
    kickJobRunner()
    return
  }

  if (job.triggerType !== 'CRON' && job.triggerType !== 'CHECK') return
  const next = nextFireTime(job)
  if (!next || next > now) return
  if (!(await claimFire(job, now))) return

  if (await hasActiveRun(job.id)) {
    await updateJob(job.id, { lastCheckResult: '上一次还没结束，本次合并' })
    return
  }

  if (job.triggerType === 'CRON') {
    await insertRun(job, 'CRON')
    kickJobRunner()
    return
  }

  // 条件任务：先跑检查，查到才拉起 AI。查询在只读事务里执行
  const checkMatch = /\[CheckQuery\]:\s*(.+)$/m.exec(job.instructions)
  const checkQuery = checkMatch ? checkMatch[1].trim() : null
  if (!checkQuery) {
    await recordCheckFailure(job, '任务里没有检查查询')
    return
  }
  const checked = await runReadOnlyQuery(checkQuery)
  if (!checked.ok) {
    // 检查出错不能当成「没有新内容」：记为失败并按失败退避
    await recordCheckFailure(job, checked.error)
    return
  }
  const rows = checked.rows
  let hit = rows.length > 0
  if (rows.length === 1) {
    const values = Object.values(rows[0])
    if (values.length === 1 && (values[0] === null || Number(values[0]) === 0)) hit = false
  }
  if (!hit) {
    await updateJob(job.id, { lastCheckResult: '没有查到需要处理的数据', consecutiveFailures: 0, backoffUntil: null })
    return
  }
  const sample = JSON.stringify(rows.slice(0, 10), (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
  await updateJob(job.id, { lastCheckResult: `查到 ${rows.length} 行` })
  await insertRun(job, 'CHECK', null, sample)
  kickJobRunner()
}

async function pollScheduledJobs(): Promise<void> {
  if (polling) return
  polling = true
  try {
    const jobs = await db()
      .select()
      .from(agentJob)
      .where(
        and(
          eq(agentJob.status, 'ACTIVE'),
          isNull(agentJob.deletedAt),
          inArray(agentJob.triggerType, ['AT', 'CRON', 'CHECK']),
          sql`(${agentJob.backoffUntil} IS NULL OR ${agentJob.backoffUntil} <= now())`,
        ),
      )
    const now = new Date()
    for (const job of jobs) {
      try {
        await fireOnce(job, now)
      } catch (err) {
        console.error('[Scheduler] 任务 #%s 触发异常:', job.id, err instanceof Error ? err.message : err)
      }
    }
  } finally {
    polling = false
  }
}
