import { and, eq, isNull, lt, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { agentConfirmation, agentJob, agentJobEvent, agentJobRun, type AgentJobRow, type AgentJobRunRow } from '../db/schema.js'
import { genSnowflakeId } from '../infra/snowflake.js'

export type RunTrigger = 'NOW' | 'AT' | 'CRON' | 'CHECK' | 'MANUAL'
export type RunStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'EXPIRED'

/**
 * 不变量都靠条件 UPDATE 保证，不靠进程内状态：
 * - 终态只写一次（finishRun 只改还在排队或运行的行）
 * - 只有持有租约的执行器能收尾、续约
 * - 汇报只认第一次（saveReport 只在运行中、还没汇报、没被要求停止时写入）
 */

export async function insertRun(
  job: Pick<AgentJobRow, 'id' | 'userId'>,
  trigger: RunTrigger,
  request: string | null = null,
  checkResult: string | null = null,
): Promise<bigint> {
  const id = genSnowflakeId()
  await db().insert(agentJobRun).values({
    id,
    userId: job.userId,
    jobId: job.id,
    trigger,
    status: 'QUEUED',
    request,
    checkResult,
    createdUser: job.userId,
    updatedUser: job.userId,
  })
  await appendEvent(id, 'QUEUED', trigger)
  return id
}

export async function appendEvent(runId: bigint, type: string, detail: string | null = null): Promise<void> {
  await db().insert(agentJobEvent).values({ id: genSnowflakeId(), runId, type, detail: detail?.slice(0, 4000) ?? null })
}

/** 这个任务最近一次执行是否还没结束 */
export async function hasActiveRun(jobId: bigint): Promise<boolean> {
  const rows = await db()
    .select({ id: agentJobRun.id })
    .from(agentJobRun)
    .where(and(eq(agentJobRun.jobId, jobId), sql`${agentJobRun.status} IN ('QUEUED','RUNNING')`))
    .limit(1)
  return rows.length > 0
}

/**
 * 领取一个排队中的执行：FOR UPDATE SKIP LOCKED，同一用户同时运行的不超过 perUserLimit。
 * 领到后写入租约，之后要定期续约。
 */
export async function claimNextRun(owner: string, perUserLimit: number, leaseMs: number): Promise<AgentJobRunRow | null> {
  const { rows } = await db().execute<{ id: string }>(sql`
    UPDATE agent_job_run r
       SET status = 'RUNNING', lease_owner = ${owner}, lease_until = now() + make_interval(secs => ${leaseMs / 1000}),
           started_at = now(), updated_at = now()
     WHERE r.id = (
       SELECT q.id FROM agent_job_run q
        WHERE q.status = 'QUEUED' AND q.deleted_at IS NULL
          AND (SELECT count(*) FROM agent_job_run x WHERE x.user_id = q.user_id AND x.status = 'RUNNING') < ${perUserLimit}
        ORDER BY q.created_at, q.id
        LIMIT 1
        FOR UPDATE SKIP LOCKED)
    RETURNING r.id
  `)
  const id = rows[0]?.id
  if (!id) return null
  const [row] = await db().select().from(agentJobRun).where(eq(agentJobRun.id, BigInt(id)))
  return row ?? null
}

/** 续约。返回是否被要求停止；租约已不归自己（被判中断）返回 null */
export async function renewLease(runId: bigint, owner: string, leaseMs: number, steps: number): Promise<{ cancelRequested: boolean } | null> {
  const [row] = await db()
    .update(agentJobRun)
    .set({ leaseUntil: sql`now() + make_interval(secs => ${leaseMs / 1000})`, steps, updatedAt: new Date() })
    .where(and(eq(agentJobRun.id, runId), eq(agentJobRun.status, 'RUNNING'), eq(agentJobRun.leaseOwner, owner)))
    .returning({ cancelRequestedAt: agentJobRun.cancelRequestedAt })
  return row ? { cancelRequested: row.cancelRequestedAt !== null } : null
}

export interface RunReport {
  resultState: 'DONE' | 'PARTIAL' | 'NEEDS_DECISION' | 'NOTHING' | 'FAILED'
  summary: string
  files: Array<{ path: string; name: string; size: number }>
  question?: string
}

/** Worker 交差：只认第一次，运行已结束或已被要求停止则不写 */
export async function saveReport(runId: bigint, report: RunReport): Promise<boolean> {
  const [row] = await db()
    .update(agentJobRun)
    .set({
      resultState: report.resultState,
      summary: report.summary,
      files: report.files,
      question: report.question ?? null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(agentJobRun.id, runId),
        eq(agentJobRun.status, 'RUNNING'),
        isNull(agentJobRun.resultState),
        isNull(agentJobRun.cancelRequestedAt),
      ),
    )
    .returning({ id: agentJobRun.id })
  return Boolean(row)
}

export async function bumpWriteCount(runId: bigint): Promise<void> {
  await db()
    .update(agentJobRun)
    .set({ writeCount: sql`${agentJobRun.writeCount} + 1`, updatedAt: new Date() })
    .where(eq(agentJobRun.id, runId))
}

/**
 * 写终态，只写一次。owner 给了就要求租约仍归它。授权类字段随终态清空。
 * 返回写成功的行；已经是终态返回 null。
 */
export async function finishRun(
  runId: bigint,
  owner: string | null,
  patch: { status: Exclude<RunStatus, 'QUEUED' | 'RUNNING'>; summary?: string | null; error?: string | null; steps?: number; inputTokens?: number; outputTokens?: number },
): Promise<AgentJobRunRow | null> {
  const [row] = await db()
    .update(agentJobRun)
    .set({ ...patch, leaseOwner: null, leaseUntil: null, endedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(agentJobRun.id, runId),
        sql`${agentJobRun.status} IN ('QUEUED','RUNNING')`,
        owner ? eq(agentJobRun.leaseOwner, owner) : undefined,
      ),
    )
    .returning()
  if (row) await appendEvent(runId, patch.status, patch.error ?? null)
  return row ?? null
}

/** 租约过期仍在运行的执行：持有它的进程已经不在了（重启、崩溃） */
export async function listStaleRuns(): Promise<AgentJobRunRow[]> {
  return db()
    .select()
    .from(agentJobRun)
    .where(and(eq(agentJobRun.status, 'RUNNING'), lt(agentJobRun.leaseUntil, sql`now()`)))
    .limit(50)
}

/** 排队太久还没开始的执行 */
export async function listOverdueQueuedRuns(olderThanMs: number): Promise<AgentJobRunRow[]> {
  return db()
    .select()
    .from(agentJobRun)
    .where(and(eq(agentJobRun.status, 'QUEUED'), lt(agentJobRun.createdAt, sql`now() - make_interval(secs => ${olderThanMs / 1000})`)))
    .limit(50)
}

export async function getJob(jobId: bigint): Promise<AgentJobRow | null> {
  const [row] = await db().select().from(agentJob).where(and(eq(agentJob.id, jobId), isNull(agentJob.deletedAt))).limit(1)
  return row ?? null
}

export async function getRun(runId: bigint): Promise<AgentJobRunRow | null> {
  const [row] = await db().select().from(agentJobRun).where(eq(agentJobRun.id, runId)).limit(1)
  return row ?? null
}

export async function updateJob(jobId: bigint, patch: Partial<AgentJobRow>): Promise<void> {
  await db().update(agentJob).set({ ...patch, updatedAt: new Date() }).where(eq(agentJob.id, jobId))
}

/**
 * 要求停止：还在排队的直接记为已停止；在跑的记下要求，由执行器中止。
 * 返回停止前的状态，不是自己的或已结束返回 null。
 */
export async function requestRunCancel(userId: string, runId: bigint): Promise<'QUEUED' | 'RUNNING' | null> {
  const run = await getRun(runId)
  if (!run || run.userId !== userId) return null
  if (run.status === 'QUEUED') return (await finishRun(runId, null, { status: 'CANCELLED' })) ? 'QUEUED' : null
  if (run.status !== 'RUNNING') return null
  const [row] = await db()
    .update(agentJobRun)
    .set({ cancelRequestedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(agentJobRun.id, runId), eq(agentJobRun.status, 'RUNNING'), isNull(agentJobRun.cancelRequestedAt)))
    .returning({ id: agentJobRun.id })
  return row || run.cancelRequestedAt ? 'RUNNING' : null
}

/** 到期的待确认卡记为已过期，对应还没生效的任务一并结束 */
export async function expireConfirmations(): Promise<number> {
  const rows = await db()
    .update(agentConfirmation)
    .set({ status: 'EXPIRED', updatedAt: new Date() })
    .where(and(eq(agentConfirmation.status, 'PENDING'), lt(agentConfirmation.expiresAt, sql`now()`)))
    .returning({ jobId: agentConfirmation.jobId })
  for (const row of rows) {
    if (row.jobId) {
      await db()
        .update(agentJob)
        .set({ status: 'ENDED', updatedAt: new Date() })
        .where(and(eq(agentJob.id, row.jobId), eq(agentJob.status, 'PAUSED')))
    }
  }
  return rows.length
}
