import { desc, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { db } from '../db/client.js'
import { agentConfirmation, agentJob, agentJobRun } from '../db/schema.js'
import { genSnowflakeId } from '../infra/snowflake.js'

export async function registerJobRoutes(fastify: FastifyInstance): Promise<void> {
  // 1. 列出当前用户的任务历史、运行流水与确认记录
  fastify.get('/api/jobs', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const jobs = await db()
      .select()
      .from(agentJob)
      .where(eq(agentJob.userId, userId))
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

  // 3. 批准确认卡 (Approve) 并激活关联定时任务
  fastify.post('/api/confirmations/:id/approve', async (req, reply) => {
    const { id } = req.params as { id: string }
    const confId = BigInt(id)

    const [conf] = await db()
      .select()
      .from(agentConfirmation)
      .where(eq(agentConfirmation.id, confId))
      .limit(1)

    if (!conf) {
      return reply.code(404).send({ success: false, error: '确认记录不存在' })
    }

    await db()
      .update(agentConfirmation)
      .set({
        status: 'APPROVED',
        decidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(agentConfirmation.id, confId))

    if (conf.jobId) {
      await db()
        .update(agentJob)
        .set({
          status: 'ACTIVE',
          updatedAt: new Date(),
        })
        .where(eq(agentJob.id, conf.jobId))
    }

    return { success: true, message: '已批准该项操作，定时任务已正式激活生效' }
  })

  // 4. 拒绝确认卡 (Decline)
  fastify.post('/api/confirmations/:id/decline', async (req, reply) => {
    const { id } = req.params as { id: string }
    const body = (req.body ?? {}) as any
    const confId = BigInt(id)
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '用户手动拒绝'

    const [conf] = await db()
      .select()
      .from(agentConfirmation)
      .where(eq(agentConfirmation.id, confId))
      .limit(1)

    await db()
      .update(agentConfirmation)
      .set({
        status: 'DECLINED',
        declineReason: reason,
        decidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(agentConfirmation.id, confId))

    if (conf?.jobId) {
      await db()
        .update(agentJob)
        .set({
          status: 'ENDED',
          updatedAt: new Date(),
        })
        .where(eq(agentJob.id, conf.jobId))
    }

    return { success: true, message: '已拒绝该项操作', reason }
  })

  // 5. 立即执行一次定时任务 (Run Now)
  fastify.post('/api/jobs/:id/run', async (req, reply) => {
    const { id } = req.params as { id: string }
    const jobId = BigInt(id)
    const userId = (req as any).userId || 'default_user'

    const [job] = await db()
      .select()
      .from(agentJob)
      .where(eq(agentJob.id, jobId))
      .limit(1)

    if (!job) {
      return reply.code(404).send({ success: false, error: '任务不存在' })
    }

    const runId = genSnowflakeId()
    await db().insert(agentJobRun).values({
      id: runId,
      userId,
      jobId,
      trigger: 'MANUAL',
      status: 'RUNNING',
      startedAt: new Date(),
      createdUser: userId,
      updatedUser: userId,
    })

    return { success: true, message: '已触发立即执行', runId: runId.toString() }
  })

  // 6. 暂停定时任务 (Pause Job)
  fastify.post('/api/jobs/:id/pause', async (req, reply) => {
    const { id } = req.params as { id: string }
    const jobId = BigInt(id)

    await db()
      .update(agentJob)
      .set({
        status: 'PAUSED',
        updatedAt: new Date(),
      })
      .where(eq(agentJob.id, jobId))

    return { success: true, message: '任务已暂停' }
  })

  // 7. 恢复定时任务 (Resume Job)
  fastify.post('/api/jobs/:id/resume', async (req, reply) => {
    const { id } = req.params as { id: string }
    const jobId = BigInt(id)

    await db()
      .update(agentJob)
      .set({
        status: 'ACTIVE',
        updatedAt: new Date(),
      })
      .where(eq(agentJob.id, jobId))

    return { success: true, message: '任务已恢复运行' }
  })

  // 8. 停止正在运行的任务流水 (Stop Run)
  fastify.post('/api/jobs/runs/:id/stop', async (req, reply) => {
    const { id } = req.params as { id: string }
    const runId = BigInt(id)

    await db()
      .update(agentJobRun)
      .set({
        status: 'CANCELLED',
        endedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(agentJobRun.id, runId))

    return { success: true, message: '任务流水已取消' }
  })

  // 9. 删除任务 (Delete Job)
  fastify.delete('/api/jobs/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const jobId = BigInt(id)

    await db()
      .update(agentJob)
      .set({
        status: 'ENDED',
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(agentJob.id, jobId))

    return { success: true, message: '任务已删除' }
  })
}
