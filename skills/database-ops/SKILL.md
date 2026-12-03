---
name: database-ops
description: 查询和分析 PinguAI 系统底座的真实 PostgreSQL 数据库（12 张核心表：模型网关、会话、任务流水、产物与 Token 用量）。
---

# PinguAI 核心数据库操作与统计技能 (Database Ops)

本技能指导 Agent 如何对 PinguAI 当前连接的 PostgreSQL 数据库进行只读查询与健康诊断。
执行查询时，必须调用 `safe_sql_query` 工具。

## 核心可用数据表与字段速查

### 1. 模型配置网关表 (`ai_model`)
- 记录系统接入的所有大语言模型。
- 关键字段：
  - `id`: 雪花主键
  - `code`: 模型唯一标识（如 `gemini-3-flash`, `deepseek-chat`）
  - `label`: 显示名称
  - `provider`: 提供商枚举 (`OPENAI`, `GOOGLE`, `ANTHROPIC`)
  - `model_id`: 真实上游模型 ID
  - `enabled`: 是否启用 (1=启用, 0=停用)
  - `tier`: 算力档位 (`FLASH`, `PRO`, `ULTRA`)
  - `supports_thinking`: 是否支持深度思考 (1/0)

### 2. 会话记录表 (`pingu_session`)
- 记录用户的多段上下文会话。
- 关键字段：
  - `id`: 雪花主键
  - `user_id`: 用户标识
  - `thread_id`: 对话线程 ID
  - `title`: 会话标题
  - `source`: 会话来源 (`DEFAULT`, `SEGMENT`)
  - `created_at`: 创建时间

### 3. 双 Agent 任务与流水表 (`agent_job` & `agent_job_run`)
- 记录后台异步 Worker 任务与执行历史。
- 关键字段：
  - `agent_job.title`: 任务标题
  - `agent_job.status`: 任务状态 (`ACTIVE`, `PAUSED`, `COMPLETED`)
  - `agent_job.tier`: 执行档位 (`PRO`, `ULTRA`)
  - `agent_job_run.status`: 单次运行状态 (`RUNNING`, `COMPLETED`, `FAILED`)
  - `agent_job_run.result_state`: 产出状态 (`DONE`, `PARTIAL`, `NEEDS_DECISION`)
  - `agent_job_run.summary`: 汇报总结

### 4. 产物与版本表 (`copilot_artifact` & `copilot_artifact_version`)
- 记录生成的 HTML 看板、交互式报表及历史版本。

## 查询范例
- 查询启用的模型：
  ```sql
  SELECT code, label, provider, model_id, tier, enabled FROM ai_model WHERE enabled = 1 ORDER BY sort_order;
  ```
- 统计历史会话数：
  ```sql
  SELECT COUNT(*) AS total_sessions FROM pingu_session;
  ```
- 查看最近 5 个任务状态：
  ```sql
  SELECT id, title, tier, status, created_at FROM agent_job ORDER BY created_at DESC LIMIT 5;
  ```
