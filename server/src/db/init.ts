import { Pool } from 'pg'
import { config } from '../config.js'

const INIT_SQL = `
-- 1. 模型目录
CREATE TABLE IF NOT EXISTS ai_model (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  code VARCHAR(64) NOT NULL,
  label VARCHAR(128) NOT NULL,
  provider VARCHAR(16) NOT NULL,
  model_id VARCHAR(128) NOT NULL,
  base_url VARCHAR(256),
  api_key VARCHAR(256) NOT NULL,
  context_window INTEGER,
  supports_thinking SMALLINT NOT NULL DEFAULT 0,
  enabled SMALLINT NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  input_price_per_mtok NUMERIC(10, 4),
  output_price_per_mtok NUMERIC(10, 4),
  tier VARCHAR(16),
  default_thinking_level VARCHAR(16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_model_code_uq ON ai_model (code);

-- 2. 会话及分段
CREATE TABLE IF NOT EXISTS pingu_session (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  resource_id VARCHAR(256) NOT NULL,
  title VARCHAR(256),
  source VARCHAR(32) NOT NULL DEFAULT 'SEGMENT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE UNIQUE INDEX IF NOT EXISTS pingu_session_thread_id_uq ON pingu_session (thread_id);
CREATE INDEX IF NOT EXISTS pingu_session_owner_idx ON pingu_session (user_id, deleted_at);

-- 3. 长期记忆复盘
CREATE TABLE IF NOT EXISTS pingu_memory_review (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  turns_since_review INTEGER NOT NULL DEFAULT 0,
  last_turn_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  review_claimed_until TIMESTAMPTZ,
  last_review_at TIMESTAMPTZ,
  last_review_error VARCHAR(512),
  pending_notice VARCHAR(512),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE UNIQUE INDEX IF NOT EXISTS pingu_memory_review_thread_uq ON pingu_memory_review (thread_id);

-- 4. 任务定义
CREATE TABLE IF NOT EXISTS agent_job (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  title VARCHAR(128) NOT NULL,
  source VARCHAR(16) NOT NULL,
  origin_thread_id VARCHAR(128),
  instructions TEXT NOT NULL DEFAULT '',
  tier VARCHAR(16) NOT NULL DEFAULT 'PRO',
  thinking_level VARCHAR(16),
  can_write SMALLINT NOT NULL DEFAULT 1,
  allowed_tools JSONB,
  trigger_type VARCHAR(16) NOT NULL DEFAULT 'NOW',
  run_at TIMESTAMPTZ,
  cron VARCHAR(64),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE INDEX IF NOT EXISTS agent_job_owner_idx ON agent_job (user_id, deleted_at);

-- 5. 任务运行实例
CREATE TABLE IF NOT EXISTS agent_job_run (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  job_id BIGINT NOT NULL,
  trigger VARCHAR(16) NOT NULL DEFAULT 'NOW',
  request TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
  result_state VARCHAR(16),
  summary TEXT,
  items JSONB,
  files JSONB,
  question TEXT,
  error VARCHAR(512),
  steps INTEGER NOT NULL DEFAULT 0,
  write_count INTEGER NOT NULL DEFAULT 0,
  last_progress VARCHAR(256),
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  worker_thread_id VARCHAR(128),
  delivered_thread_id VARCHAR(128),
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE INDEX IF NOT EXISTS agent_job_run_job_idx ON agent_job_run (job_id, created_at);
CREATE INDEX IF NOT EXISTS agent_job_run_owner_idx ON agent_job_run (user_id, created_at);

-- 6. 事件流水
CREATE TABLE IF NOT EXISTS agent_job_event (
  id BIGINT PRIMARY KEY,
  run_id BIGINT NOT NULL,
  type VARCHAR(24) NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_job_event_run_idx ON agent_job_event (run_id, created_at);

-- 7. 确认卡
CREATE TABLE IF NOT EXISTS agent_confirmation (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  title VARCHAR(128) NOT NULL,
  description TEXT NOT NULL,
  job_spec JSONB NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  expires_at TIMESTAMPTZ NOT NULL,
  decline_reason VARCHAR(512),
  decided_at TIMESTAMPTZ,
  job_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);

-- 8. 产物与版本
CREATE TABLE IF NOT EXISTS copilot_artifact (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  title VARCHAR(160) NOT NULL,
  current_version INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE TABLE IF NOT EXISTS copilot_artifact_version (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  artifact_id BIGINT NOT NULL REFERENCES copilot_artifact(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  title VARCHAR(160) NOT NULL,
  html TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_user VARCHAR(64) NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_user VARCHAR(64) NOT NULL DEFAULT 'system',
  deleted_at TIMESTAMPTZ,
  deleted_user VARCHAR(64)
);
CREATE UNIQUE INDEX IF NOT EXISTS copilot_artifact_version_uq ON copilot_artifact_version (artifact_id, version);

-- 9. 用量
CREATE TABLE IF NOT EXISTS copilot_turn_usage (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  run_id VARCHAR(64),
  tier VARCHAR(16) NOT NULL,
  model_id VARCHAR(128),
  steps INTEGER NOT NULL DEFAULT 0,
  last_input_tokens INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cached_input_tokens INTEGER,
  reasoning_tokens INTEGER,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. 压缩记录
CREATE TABLE IF NOT EXISTS copilot_compaction (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  trigger VARCHAR(16) NOT NULL,
  focus VARCHAR(500),
  input_tokens_before INTEGER,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. 用户设置
CREATE TABLE IF NOT EXISTS copilot_user_setting (
  user_id VARCHAR(64) PRIMARY KEY,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. 对话历史（持久化，/compact 会把旧消息标记为已压缩并写入摘要）
CREATE TABLE IF NOT EXISTS pingu_message (
  id BIGINT PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL DEFAULT 'default_user',
  thread_id VARCHAR(128) NOT NULL,
  role VARCHAR(16) NOT NULL,
  content TEXT NOT NULL,
  compacted SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pingu_message_thread_idx ON pingu_message (thread_id, compacted, id);

-- 13. 任务调度与执行器所需的列（旧库升级用，新库上面的建表语句里没有这些列）
ALTER TABLE agent_job ADD COLUMN IF NOT EXISTS timezone VARCHAR(64);
ALTER TABLE agent_job ADD COLUMN IF NOT EXISTS last_fired_at TIMESTAMPTZ;
ALTER TABLE agent_job ADD COLUMN IF NOT EXISTS last_check_result VARCHAR(256);
ALTER TABLE agent_job ADD COLUMN IF NOT EXISTS consecutive_failures INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_job ADD COLUMN IF NOT EXISTS backoff_until TIMESTAMPTZ;
ALTER TABLE agent_job_run ADD COLUMN IF NOT EXISTS lease_owner VARCHAR(128);
ALTER TABLE agent_job_run ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ;
ALTER TABLE agent_job_run ADD COLUMN IF NOT EXISTS cancel_requested_at TIMESTAMPTZ;
ALTER TABLE agent_job_run ADD COLUMN IF NOT EXISTS check_result TEXT;
CREATE INDEX IF NOT EXISTS agent_job_run_queue_idx ON agent_job_run (status, created_at);
`

export async function runInitDb(): Promise<void> {
  const pool = new Pool({ connectionString: config.DATABASE_URL })
  try {
    console.log('[DB Init] Connecting to database:', config.DATABASE_URL.replace(/:[^:@]+@/, ':****@'))
    await pool.query(INIT_SQL)
    console.log('[DB Init] 12 tables and indexes initialized successfully!')
  } catch (err: any) {
    console.error('[DB Init Error]:', err.message)
    throw err
  } finally {
    await pool.end()
  }
}

if (process.argv[1] && process.argv[1].endsWith('init.ts')) {
  runInitDb()
}
