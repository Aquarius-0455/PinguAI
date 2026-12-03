import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { db } from '../db/client.js'
import { agentConfirmation, agentJob, agentJobRun } from '../db/schema.js'
import { kickJobRunner } from '../jobs/kick.js'
import { getJob, hasActiveRun, insertRun, requestRunCancel } from '../jobs/repository.js'
import { abortLocalRun } from '../jobs/runner.js'

/** 路径里的编号：不是纯数字就当不存在，不让非法输入变成 500 */
function parseId(value: string): bigint | null {
  return /^\d{1,19}$/.test(value) ? BigInt(value) : null
}

function notFound(reply: FastifyReply, message = '不存在') {
  return reply.code(404).send({ success: false, error: message })
}

/** 这个任务是不是还有没处理的确认卡：没批准之前不能被恢复或手动运行 */
async function hasPendingConfirmation(jobId: bigint): Promise<boolean> {
  const rows = await db()
    .select({ id: agentConfirmation.id })
    .from(agentConfirmation)
    .where(and(eq(agentConfirmation.jobId, jobId), eq(agentConfirmation.status, 'PENDING'), sql`${agentConfirmation.expiresAt} > now()`))
    .limit(1)
  return rows.length > 0
}

export async function registerJobRoutes(fastify: FastifyInstance): Promise<void> {
  // 1. 列出当前用户的任务历史、运行流水与确认记录
  fastify.get('/api/jobs', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const jobs = await db()
      .select()
      .from(agentJob)
      .where(and(eq(agentJob.userId, userId), isNull(agentJob.deletedAt)))
      .orderBy(desc(agentJob.createdAt))
      .limit(50)

    const runs = await db()
      .select()
      .from(agentJobRun)
      .where(eq(agentJobRun.userId, userId))
      .orderBy(desc(agentJobRun.createdAt))
      .limit(50)

    const confirmations = await db()
      .select()
      .from(agentConfirmation)
      .where(eq(agentConfirmation.userId, userId))
      .orderBy(desc(agentConfirmation.createdAt))
      .limit(50)

    return {
      data: {
        jobs: jobs.map((j) => ({
          ...j,
          id: j.id.toString(),
          runAt: j.runAt ? j.runAt.toISOString() : null,
          createdAt: j.createdAt.toISOString(),
        })),
        runs: runs.map((r) => ({
          ...r,
          id: r.id.toString(),
          jobId: r.jobId.toString(),
          startedAt: r.startedAt ? r.startedAt.toISOString() : null,
          endedAt: r.endedAt ? r.endedAt.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        })),
        confirmations: confirmations.map((c) => ({
          ...c,
          id: c.id.toString(),
          jobId: c.jobId ? c.jobId.toString() : null,
          expiresAt: c.expiresAt.toISOString(),
          createdAt: c.createdAt.toISOString(),
          decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
        })),
      },
    }
  })

  // 2. 列出人机协同确认记录
  fastify.get('/api/confirmations', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const list = await db()
      .select()
      .from(agentConfirmation)
      .where(eq(agentConfirmation.userId, userId))
      .orderBy(desc(agentConfirmation.createdAt))
      .limit(50)

    return {
      success: true,
      data: list.map((c) => ({
        ...c,
        id: c.id.toString(),
        jobId: c.jobId ? c.jobId.toString() : null,
      })),
    }
  })

  // 3. 批准确认卡：只处理自己的、还没处理也没过期的；批准后任务生效，立即执行的任务进队列
  fastify.post('/api/confirmations/:id/approve', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const confId = parseId((req.params as { id: string }).id)
    if (confId === null) return notFound(reply, '确认记录不存在')

    const approved = await db().transaction(async (tx) => {
      const [conf] = await tx
        .update(agentConfirmation)
        .set({ status: 'APPROVED', decidedAt: new Date(), updatedAt: new Date(), updatedUser: userId })
        .where(
          and(
            eq(agentConfirmation.id, confId),
            eq(agentConfirmation.userId, userId),
            eq(agentConfirmation.status, 'PENDING'),
            sql`${agentConfirmation.expiresAt} > now()`,
          ),
        )
        .returning()
      if (!conf) return null
      if (!conf.jobId) return { conf, job: null }
      const [job] = await tx
        .update(agentJob)
        .set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(and(eq(agentJob.id, conf.jobId), eq(agentJob.userId, userId), isNull(agentJob.deletedAt)))
        .returning()
      return { conf, job: job ?? null }
    })

    if (!approved) {
      const [existing] = await db()
        .select({ id: agentConfirmation.id })
        .from(agentConfirmation)
        .where(and(eq(agentConfirmation.id, confId), eq(agentConfirmation.userId, userId)))
        .limit(1)
      return existing
        ? reply.code(409).send({ success: false, error: '这张确认卡已经处理过或已过期' })
        : notFound(reply, '确认记录不存在')
    }

    // 立即执行的任务没有时钟，批准后直接排队
    if (approved.job?.triggerType === 'NOW') {
      await insertRun(approved.job, 'NOW', approved.job.instructions)
      kickJobRunner()
    }
    return { success: true, message: '已批准该项操作，任务已正式生效' }
  })

  // 4. 拒绝确认卡：同样只处理自己的、还没处理的
  fastify.post('/api/confirmations/:id/decline', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const confId = parseId((req.params as { id: string }).id)
    if (confId === null) return notFound(reply, '确认记录不存在')
    const reason = (typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : '用户手动拒绝').slice(0, 500)

    const [conf] = await db()
      .update(agentConfirmation)
      .set({ status: 'DECLINED', declineReason: reason, decidedAt: new Date(), updatedAt: new Date(), updatedUser: userId })
      .where(and(eq(agentConfirmation.id, confId), eq(agentConfirmation.userId, userId), eq(agentConfirmation.status, 'PENDING')))
      .returning()
    if (!conf) return reply.code(409).send({ success: false, error: '确认记录不存在或已经处理过' })

    if (conf.jobId) {
      await db()
        .update(agentJob)
        .set({ status: 'ENDED', updatedAt: new Date() })
        .where(and(eq(agentJob.id, conf.jobId), eq(agentJob.userId, userId)))
    }
    return { success: true, message: '已拒绝该项操作', reason }
  })

  // 5. 立即执行一次：进队列，由执行器领取
  fastify.post('/api/jobs/:id/run', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const jobId = parseId((req.params as { id: string }).id)
    const job = jobId === null ? null : await getJob(jobId)
    if (!job || job.userId !== userId) return notFound(reply, '任务不存在')
    if (await hasPendingConfirmation(job.id)) return reply.code(409).send({ success: false, error: '这个任务还没有批准，不能运行' })
    if (await hasActiveRun(job.id)) return reply.code(409).send({ success: false, error: '上一次执行还没结束' })

    const runId = await insertRun(job, 'MANUAL', job.instructions)
    kickJobRunner()
    return { success: true, message: '已触发立即执行', runId: runId.toString() }
  })

  // 6. 暂停任务
  fastify.post('/api/jobs/:id/pause', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const jobId = parseId((req.params as { id: string }).id)
    if (jobId === null) return notFound(reply, '任务不存在')
    const rows = await db()
      .update(agentJob)
      .set({ status: 'PAUSED', updatedAt: new Date() })
      .where(and(eq(agentJob.id, jobId), eq(agentJob.userId, userId), eq(agentJob.status, 'ACTIVE'), isNull(agentJob.deletedAt)))
      .returning({ id: agentJob.id })
    if (rows.length === 0) return notFound(reply, '任务不存在或不在运行中')
    return { success: true, message: '任务已暂停' }
  })

  // 7. 恢复任务：还没批准的、已结束的不能恢复
  fastify.post('/api/jobs/:id/resume', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const jobId = parseId((req.params as { id: string }).id)
    if (jobId === null) return notFound(reply, '任务不存在')
    if (await hasPendingConfirmation(jobId)) return reply.code(409).send({ success: false, error: '这个任务还没有批准，不能恢复' })
    const rows = await db()
      .update(agentJob)
      .set({ status: 'ACTIVE', consecutiveFailures: 0, backoffUntil: null, updatedAt: new Date() })
      .where(and(eq(agentJob.id, jobId), eq(agentJob.userId, userId), eq(agentJob.status, 'PAUSED'), isNull(agentJob.deletedAt)))
      .returning({ id: agentJob.id })
    if (rows.length === 0) return notFound(reply, '任务不存在或不是暂停状态')
    return { success: true, message: '任务已恢复运行' }
  })

  // 8. 停止一次执行：排队中的直接取消，运行中的通知执行器中止
  fastify.post('/api/jobs/runs/:id/stop', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const runId = parseId((req.params as { id: string }).id)
    const state = runId === null ? null : await requestRunCancel(userId, runId)
    if (!state || runId === null) return notFound(reply, '执行记录不存在或已经结束')
    if (state === 'RUNNING') abortLocalRun(runId)
    return { success: true, message: state === 'QUEUED' ? '已取消排队中的执行' : '已通知执行器停止' }
  })

  // 9. 删除任务
  fastify.delete('/api/jobs/:id', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const jobId = parseId((req.params as { id: string }).id)
    if (jobId === null) return notFound(reply, '任务不存在')
    const rows = await db()
      .update(agentJob)
      .set({ status: 'ENDED', deletedAt: new Date(), deletedUser: userId, updatedAt: new Date() })
      .where(and(eq(agentJob.id, jobId), eq(agentJob.userId, userId), isNull(agentJob.deletedAt)))
      .returning({ id: agentJob.id })
    if (rows.length === 0) return notFound(reply, '任务不存在')
    return { success: true, message: '任务已删除' }
  })
}
