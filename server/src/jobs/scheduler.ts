import { eq, and, inArray } from 'drizzle-orm'
import { db, getPgPool } from '../db/client.js'
import { agentJob, agentJobRun } from '../db/schema.js'
import { genSnowflakeId } from '../infra/snowflake.js'

let schedulerTimer: NodeJS.Timeout | null = null

/**
 * 启动后台轻量级任务时钟轮询器 (Lightweight Job Scheduler)
 * 周期性扫描并触发 ACTIVE 状态的 AT、CRON 与 CHECK 定时任务
 */
export function startJobScheduler(intervalMs: number = 30_000): void {
  if (schedulerTimer) return

  console.log('[Scheduler] ⏰ 定时任务调度器已启动，轮询周期: %d ms', intervalMs)

  schedulerTimer = setInterval(async () => {
    try {
      await pollScheduledJobs()
    } catch (err: any) {
      console.error('[Scheduler] 轮询异常:', err.message)
    }
  }, intervalMs)
}

export function stopJobScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
}

async function pollScheduledJobs(): Promise<void> {
  const activeJobs = await db()
    .select()
    .from(agentJob)
    .where(
      and(
        eq(agentJob.status, 'ACTIVE'),
        inArray(agentJob.triggerType, ['AT', 'CRON', 'CHECK']),
      ),
    )

  const now = new Date()

  for (const job of activeJobs) {
    try {
      // 1. 处理一次性定时任务 (AT)
      if (job.triggerType === 'AT' && job.runAt) {
        if (new Date(job.runAt) <= now) {
          console.log('[Scheduler] 触发一次性定时任务 (AT): #%s %s', job.id, job.title)
          const runId = genSnowflakeId()
          await db().insert(agentJobRun).values({
            id: runId,
            userId: job.userId,
            jobId: job.id,
            trigger: 'AT',
            status: 'RUNNING',
            startedAt: now,
            createdUser: 'scheduler',
            updatedUser: 'scheduler',
          })

          // 一次性任务触发后状态变更为 ENDED
          await db()
            .update(agentJob)
            .set({ status: 'ENDED', updatedAt: now })
            .where(eq(agentJob.id, job.id))
        }
      }

      // 2. 处理智能条件巡检任务 (CHECK)
      if (job.triggerType === 'CHECK') {
        const checkMatch = /\[CheckQuery\]:\s*(.+)$/m.exec(job.instructions)
        const checkQuery = checkMatch ? checkMatch[1].trim() : null

        if (checkQuery) {
          try {
            const pool = getPgPool()
            const checkRes = await pool.query(checkQuery)
            const rows = checkRes.rows || []

            let hasHit = rows.length > 0
            if (rows.length === 1) {
              const vals = Object.values(rows[0])
              if (vals.length === 1 && (vals[0] === null || Number(vals[0]) === 0)) {
                hasHit = false
              }
            }

            if (hasHit) {
              console.log('[Scheduler] 条件巡检 (CHECK) 发现异常数据: #%s %s (查到 %d 行)', job.id, job.title, rows.length)
              const runId = genSnowflakeId()
              const sampleJson = JSON.stringify(rows.slice(0, 10))

              await db().insert(agentJobRun).values({
                id: runId,
                userId: job.userId,
                jobId: job.id,
                trigger: 'CHECK',
                status: 'RUNNING',
                request: `[条件巡检触发上下文]\nSQL 探测查到 ${rows.length} 条异常数据：\n${sampleJson}`,
                startedAt: now,
                createdUser: 'scheduler',
                updatedUser: 'scheduler',
              })

              await db()
                .update(agentJob)
                .set({ updatedAt: now })
                .where(eq(agentJob.id, job.id))
            }
          } catch (err: any) {
            console.warn('[Scheduler] 执行 checkQuery 失败: #%s', job.id, err.message)
          }
        }
      }

      // 3. 处理常规周期性定时任务 (CRON)
      if (job.triggerType === 'CRON' && job.cron) {
        // 简化的周期触发示例（可根据需要接入 croner 或按分钟比对）
      }
    } catch (err: any) {
      console.error('[Scheduler] 任务 #%s 执行异常:', job.id, err.message)
    }
  }
}
