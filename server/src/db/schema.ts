import { sql } from 'drizzle-orm'
import {
  bigint,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

// 基础通用审计字段
const baseColumns = {
  id: bigint('id', { mode: 'bigint' }).primaryKey(),
  userId: varchar('user_id', { length: 64 }).notNull().default('default_user'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .default(sql`now()`),
  createdUser: varchar('created_user', { length: 64 }).notNull().default('system'),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .default(sql`now()`),
  updatedUser: varchar('updated_user', { length: 64 }).notNull().default('system'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedUser: varchar('deleted_user', { length: 64 }),
} as const

/**
 * 平台模型注册表
 */
export const aiModel = pgTable(
  'ai_model',
  {
    ...baseColumns,
    code: varchar('code', { length: 64 }).notNull(),
    label: varchar('label', { length: 128 }).notNull(),
    provider: varchar('provider', { length: 16 }).notNull(), // OPENAI, ANTHROPIC, GOOGLE
    modelId: varchar('model_id', { length: 128 }).notNull(),
    baseUrl: varchar('base_url', { length: 256 }),
    apiKey: varchar('api_key', { length: 256 }).notNull(),
    contextWindow: integer('context_window'),
    supportsThinking: smallint('supports_thinking').notNull().default(0),
    enabled: smallint('enabled').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    inputPricePerMtok: numeric('input_price_per_mtok', { precision: 10, scale: 4 }),
    outputPricePerMtok: numeric('output_price_per_mtok', { precision: 10, scale: 4 }),
    tier: varchar('tier', { length: 16 }), // FLASH, PRO, ULTRA
    defaultThinkingLevel: varchar('default_thinking_level', { length: 16 }), // FAST, STANDARD, ADVANCED, DEEP
  },
  (t) => [
    uniqueIndex('ai_model_code_uq').on(t.code),
    uniqueIndex('ai_model_tier_uq')
      .on(t.tier)
      .where(sql`${t.tier} IS NOT NULL AND ${t.enabled} = 1 AND ${t.deletedAt} IS NULL`),
  ],
)

/**
 * 会话及分段表
 */
export const pinguSession = pgTable(
  'pingu_session',
  {
    ...baseColumns,
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    resourceId: varchar('resource_id', { length: 256 }).notNull(),
    title: varchar('title', { length: 256 }),
    source: varchar('source', { length: 32 }).notNull().default('SEGMENT'), // SEGMENT, DIRECT
  },
  (t) => [
    uniqueIndex('pingu_session_thread_id_uq').on(t.threadId),
    index('pingu_session_owner_idx').on(t.userId, t.deletedAt),
  ],
)

/**
 * 长期记忆复盘进度表
 */
export const pinguMemoryReview = pgTable(
  'pingu_memory_review',
  {
    ...baseColumns,
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    turnsSinceReview: integer('turns_since_review').notNull().default(0),
    lastTurnAt: timestamp('last_turn_at', { withTimezone: true }).notNull().default(sql`now()`),
    reviewClaimedUntil: timestamp('review_claimed_until', { withTimezone: true }),
    lastReviewAt: timestamp('last_review_at', { withTimezone: true }),
    lastReviewError: varchar('last_review_error', { length: 512 }),
    pendingNotice: varchar('pending_notice', { length: 512 }),
  },
  (t) => [
    uniqueIndex('pingu_memory_review_thread_uq').on(t.threadId),
    index('pingu_memory_review_idle_idx').on(t.lastTurnAt).where(sql`${t.turnsSinceReview} > 0`),
  ],
)

/**
 * Worker 任务定义表
 */
export const agentJob = pgTable(
  'agent_job',
  {
    ...baseColumns,
    title: varchar('title', { length: 128 }).notNull(),
    source: varchar('source', { length: 16 }).notNull(), // CHAT, CONFIRMATION
    originThreadId: varchar('origin_thread_id', { length: 128 }),
    instructions: text('instructions').notNull().default(''),
    tier: varchar('tier', { length: 16 }).notNull().default('PRO'), // PRO, ULTRA
    thinkingLevel: varchar('thinking_level', { length: 16 }),
    canWrite: smallint('can_write').notNull().default(1),
    allowedTools: jsonb('allowed_tools').$type<string[]>(),
    triggerType: varchar('trigger_type', { length: 16 }).notNull().default('NOW'), // NOW, AT, CRON, CHECK
    runAt: timestamp('run_at', { withTimezone: true }),
    cron: varchar('cron', { length: 64 }),
    status: varchar('status', { length: 16 }).notNull().default('ACTIVE'), // ACTIVE, PAUSED, ENDED
    timezone: varchar('timezone', { length: 64 }),
    lastFiredAt: timestamp('last_fired_at', { withTimezone: true }),
    lastCheckResult: varchar('last_check_result', { length: 256 }),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    backoffUntil: timestamp('backoff_until', { withTimezone: true }),
  },
  (t) => [index('agent_job_owner_idx').on(t.userId, t.deletedAt)],
)

/**
 * Worker 任务执行实例表
 */
export const agentJobRun = pgTable(
  'agent_job_run',
  {
    ...baseColumns,
    jobId: bigint('job_id', { mode: 'bigint' }).notNull(),
    trigger: varchar('trigger', { length: 16 }).notNull().default('NOW'),
    request: text('request'),
    status: varchar('status', { length: 16 }).notNull().default('QUEUED'), // QUEUED, RUNNING, COMPLETED, FAILED, CANCELLED
    resultState: varchar('result_state', { length: 16 }), // DONE, PARTIAL, NEEDS_DECISION, NOTHING, FAILED
    summary: text('summary'),
    items: jsonb('items').$type<Array<{ target: string; result: string; reason?: string }>>(),
    files: jsonb('files').$type<Array<{ path: string; name: string; size: number }>>(),
    question: text('question'),
    error: varchar('error', { length: 512 }),
    steps: integer('steps').notNull().default(0),
    writeCount: integer('write_count').notNull().default(0),
    lastProgress: varchar('last_progress', { length: 256 }),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    workerThreadId: varchar('worker_thread_id', { length: 128 }),
    deliveredThreadId: varchar('delivered_thread_id', { length: 128 }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    leaseOwner: varchar('lease_owner', { length: 128 }),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    cancelRequestedAt: timestamp('cancel_requested_at', { withTimezone: true }),
    checkResult: text('check_result'),
  },
  (t) => [
    index('agent_job_run_job_idx').on(t.jobId, t.createdAt),
    index('agent_job_run_owner_idx').on(t.userId, t.createdAt),
  ],
)

/**
 * 任务执行事件流水
 */
export const agentJobEvent = pgTable(
  'agent_job_event',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey(),
    runId: bigint('run_id', { mode: 'bigint' }).notNull(),
    type: varchar('type', { length: 24 }).notNull(),
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index('agent_job_event_run_idx').on(t.runId, t.createdAt)],
)

/**
 * 人机协同待确认卡片表
 */
export const agentConfirmation = pgTable(
  'agent_confirmation',
  {
    ...baseColumns,
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    title: varchar('title', { length: 128 }).notNull(),
    description: text('description').notNull(),
    jobSpec: jsonb('job_spec').$type<Record<string, unknown>>().notNull(),
    status: varchar('status', { length: 16 }).notNull().default('PENDING'), // PENDING, APPROVED, DECLINED, EXPIRED
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    declineReason: varchar('decline_reason', { length: 512 }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    jobId: bigint('job_id', { mode: 'bigint' }),
  },
  (t) => [
    index('agent_confirmation_owner_idx').on(t.userId, t.status, t.createdAt),
    index('agent_confirmation_thread_idx').on(t.threadId),
  ],
)

/**
 * 交互式产物与卡片表
 */
export const copilotArtifact = pgTable(
  'copilot_artifact',
  {
    ...baseColumns,
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    currentVersion: integer('current_version').notNull(),
  },
  (t) => [index('copilot_artifact_thread_idx').on(t.userId, t.threadId)],
)

export const copilotArtifactVersion = pgTable(
  'copilot_artifact_version',
  {
    ...baseColumns,
    artifactId: bigint('artifact_id', { mode: 'bigint' })
      .notNull()
      .references(() => copilotArtifact.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    html: text('html').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [uniqueIndex('copilot_artifact_version_uq').on(t.artifactId, t.version)],
)

/**
 * 单轮 Token 用量统计表
 */
export const copilotTurnUsage = pgTable(
  'copilot_turn_usage',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey(),
    userId: varchar('user_id', { length: 64 }).notNull(),
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    runId: varchar('run_id', { length: 64 }),
    tier: varchar('tier', { length: 16 }).notNull(),
    modelId: varchar('model_id', { length: 128 }),
    steps: integer('steps').notNull().default(0),
    lastInputTokens: integer('last_input_tokens'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cachedInputTokens: integer('cached_input_tokens'),
    reasoningTokens: integer('reasoning_tokens'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index('copilot_turn_usage_thread_idx').on(t.threadId, t.createdAt)],
)

/**
 * 上下文压缩记录表
 */
export const copilotCompaction = pgTable(
  'copilot_compaction',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey(),
    userId: varchar('user_id', { length: 64 }).notNull(),
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    trigger: varchar('trigger', { length: 16 }).notNull(), // MANUAL, IDLE
    focus: varchar('focus', { length: 500 }),
    inputTokensBefore: integer('input_tokens_before'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index('copilot_compaction_thread_idx').on(t.threadId, t.createdAt)],
)

/**
 * 用户个性化设置表
 */
export const copilotUserSetting = pgTable('copilot_user_setting', {
  userId: varchar('user_id', { length: 64 }).primaryKey(),
  settings: jsonb('settings')
    .$type<{ debugView?: boolean; avatarShape?: string; avatarColor?: string }>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql`now()`),
})

export const pinguMessage = pgTable(
  'pingu_message',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey(),
    userId: varchar('user_id', { length: 64 }).notNull().default('default_user'),
    threadId: varchar('thread_id', { length: 128 }).notNull(),
    role: varchar('role', { length: 16 }).notNull(), // user, assistant
    content: text('content').notNull(),
    compacted: smallint('compacted').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [index('pingu_message_thread_idx').on(t.threadId, t.compacted, t.id)],
)

export type AiModelRow = typeof aiModel.$inferSelect
export type PinguSessionRow = typeof pinguSession.$inferSelect
export type AgentJobRow = typeof agentJob.$inferSelect
export type AgentJobRunRow = typeof agentJobRun.$inferSelect
export type AgentConfirmationRow = typeof agentConfirmation.$inferSelect
export type CopilotArtifactRow = typeof copilotArtifact.$inferSelect
export type CopilotTurnUsageRow = typeof copilotTurnUsage.$inferSelect
