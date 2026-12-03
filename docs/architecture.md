# 架构与实现细节

本文按当前代码描述 PinguAI 的分层结构、主要调用链和安全边界。分层总览图见 [README · 架构与调用链](../README.md#架构与调用链)。

## 1. 分层职责

| 层 | 主要代码 | 职责 |
| :--- | :--- | :--- |
| 交互层 | `client/src/components/` | 对话、附件、Drive、任务审批、模型与记忆配置 |
| 接口层 | `server/src/routes/` | 校验 HTTP 请求、绑定用户、读写业务数据、提供 SSE |
| Agent 编排层 | `routes/chat.ts`、`mastra/`、`conversation/`、`soul/`、`skills/` | 构造上下文、选择模型、执行 Agent Loop、持久化最终文字 |
| 工具层 | `tools/`、`code-runner/`、`cli-pad/`、`db/readonly.ts`、`mcp/` | 文件、脚本、SQL、CLI、记忆、技能、产物和外部 MCP |
| 异步任务层 | `jobs/scheduler.ts`、`jobs/runner.ts`、`jobs/repository.ts` | 审批、定时触发、队列、租约、Worker 执行与终态记账 |
| 基础设施层 | `db/`、`infra/`、工作区、外部模型服务 | PostgreSQL、文件存储、鉴权、安全路径、进程与密钥隔离 |

所有接口都经过 `infra/auth.ts`。当前是单用户模式，业务身份固定为 `default_user`；配置 `API_TOKEN` 后，请求必须带 Bearer Token，`/mcp` 只有配置令牌才会启用。

## 2. 对话与文件调用链

```mermaid
sequenceDiagram
  autonumber
  actor U as 用户
  participant C as Composer / ChatView
  participant D as Drive API
  participant A as Chat API
  participant H as PostgreSQL 会话历史
  participant G as Agent Loop
  participant M as 模型服务
  participant T as 内置工具 / 外部 MCP
  participant F as ThreadFeed / SSE

  opt 有附件
    U->>C: 选择或粘贴文件
    C->>D: POST /api/drive/upload
    D->>D: 校验用户工作区内的目标路径
    D-->>C: 返回文件名、相对路径与大小
  end

  U->>C: 发送文字或斜杠命令
  C->>A: POST /api/chat/messages<br/>threadId + text + attachments
  A->>H: 写入用户消息
  A-->>C: 返回 STARTED 与 runId
  Note over A,G: 后续生成在后台异步执行
  A->>H: 读取最近 200 条未压缩消息
  A->>G: System Prompt + 历史 + 工具<br/>Soul + Skills 索引 + FLASH 模型

  loop 最多 8 步
    G->>M: 模型请求
    M-->>G: 文本、思考或工具调用
    opt 模型调用工具
      G->>T: 执行工具
      T-->>G: 返回结构化结果
    end
    G-->>F: 发布 text / reasoning / tool 事件
    F-->>C: SSE 增量渲染
  end

  A->>H: 保存助手最终文字
  A-->>F: finish，线程回到 idle
```

### 关键行为

- `POST /api/chat/messages` 先保存用户消息并立即返回 `runId`，模型生成在后台异步执行。
- System Prompt 由能力说明、Skills 索引和三份 Soul Markdown 组成。Skills 正文只有模型调用 `skill_read` 时才加载。
- 附件不直接内联给模型。服务端只把文件名、大小和工作区相对路径附到用户消息里，模型再通过 `workspace_files` 读取。
- `streamText` 最多执行 8 步。工具结果会回到当前 Agent Loop，但不会写入下一轮对话的持久化历史。
- ThreadFeed 只保存**正在进行的轮次**，用于刷新页面或多标签页补发；轮次结束后清空，服务重启也会丢失。
- `pingu_message` 保存用户和助手的最终文字，供后续模型上下文使用。前端目前不会在刷新后重新渲染这些历史消息。
- `/stop` 通过 `AbortController` 中断当前模型调用；`/compact` 用 FLASH 模型生成摘要，把旧消息标记为已压缩而不是删除。

## 3. 工具与数据去向

| 工具 | 对话 Agent | 后台 Worker | 数据去向与限制 |
| :--- | :---: | :---: | :--- |
| `workspace_files` | 是 | 是 | 用户工作区；Worker 的写入次数计入本次执行 |
| `run_script` | 是 | 可写任务 | Python / Node 脚本；超时、输出截断、进程树终止 |
| `safe_sql_query` | 是 | 是 | 只读事务、5 秒超时、最多 100 行 |
| `safe_cli` | 是 | 可写任务 | 仅允许 `SAFE_CLI_ALLOWED_BINS` 中的程序名，无 shell 拼接 |
| `skill_read` | 是 | 是 | 内置或用户 Skills 正文与参考文件 |
| `memory_tool` | 是 | 否 | Soul Markdown；字符上限、写入锁、注入扫描、原子写入 |
| `interactive_artifact` | 是 | 否 | `copilot_artifact` 与版本表 |
| `job_create` | 是 | 否 | `agent_job` 与 `agent_confirmation`；Worker 不能继续派生任务 |
| `job_report` | 否 | 是 | 只能写入系统绑定的当前 `runId`，且只接受第一次有效汇报 |
| 外部 MCP 工具 | 是 | 否 | `server/config/mcp-servers.json` 中配置的服务 |

对话通过 `getFullToolsWithMcp` 挂载内置工具和外部 MCP。Worker 使用单独的受限工具集，避免无人值守任务修改长期记忆、创建产物或继续派生任务。

## 4. 定时任务与 Worker 调用链

```mermaid
sequenceDiagram
  autonumber
  actor U as 用户
  participant A as 对话 Agent
  participant J as job_create
  participant API as Jobs / Confirmations API
  participant DB as PostgreSQL
  participant S as Scheduler
  participant R as Runner
  participant W as Worker Agent
  participant UI as TaskModal

  U->>A: 描述立即、一次、周期或条件任务
  A->>J: title + instructions + trigger 配置
  J->>J: 校验未来时刻、Cron、时区或只读 SQL

  alt NOW 且不要求确认
    J->>DB: agent_job = ACTIVE<br/>agent_job_run = QUEUED
  else 定时任务或 confirm = true
    J->>DB: agent_job = PAUSED<br/>confirmation = PENDING，30 分钟有效
    J-->>U: 返回待确认任务与确认卡
    U->>API: 批准确认卡
    API->>DB: 同一事务内 APPROVED + ACTIVE
    opt NOW 任务获批
      API->>DB: 同时写入 agent_job_run = QUEUED
    end
  end

  loop 每 30 秒；服务启动时也扫描一次
    S->>DB: 查询 ACTIVE 的 AT / CRON / CHECK
    S->>DB: 条件更新 last_fired_at，抢占本次触发
    alt AT / CRON 到点
      S->>DB: 写入 agent_job_run = QUEUED
    else CHECK 到点
      S->>DB: 在只读事务中执行 checkQuery
      S->>DB: 命中时写入 QUEUED 与查询样本
    end
  end

  R->>DB: FOR UPDATE SKIP LOCKED 领取 QUEUED<br/>写入 60 秒租约
  R->>W: PRO / ULTRA 模型 + 任务说明 + 受限工具
  loop 执行期间
    R->>DB: 每 10 秒续约并检查取消请求
    W->>W: 最多 30 步，整体超时 30 分钟
  end
  W->>DB: job_report 写入结果、摘要与文件
  R->>DB: 写 COMPLETED / FAILED / CANCELLED<br/>记录步数、Token、事件与退避
  UI->>API: 查询任务、流水和确认记录
  API-->>UI: 展示执行状态与结果
```

### 调度与执行不变量

- 定时任务即使传入 `confirm: false` 也必须经过确认。确认卡过期后，尚未生效的任务会结束。
- Scheduler 通过 `last_fired_at` 条件更新抢占触发，避免多个扫描进程重复放队列；停机错过的多次触发合并成一次。
- 同一任务上一次执行仍在 `QUEUED` 或 `RUNNING` 时，不再叠加新的周期执行。
- Runner 每 2 秒扫描队列，也支持创建任务后主动唤醒。领取使用 `FOR UPDATE SKIP LOCKED`，本进程和单用户并发上限都是 3。
- 终态只写一次；续约和正常收尾要求租约仍属于当前执行器。服务重启打断的执行不会自动重跑，以免重复写入。
- 周期任务失败后按 15 分钟起指数退避，最多 4 小时；排队超过 1 小时仍未开始的执行会过期。
- 执行结果目前只进入任务面板，不会自动发回原对话。

## 5. 模型网关与思考参数

`server/src/mastra/model-resolver.ts` 从 `ai_model` 读取启用的模型，缓存 60 秒：

- 档位为 `FLASH` / `PRO` / `ULTRA`。请求档位不存在时按回退顺序选择，仍无匹配则取第一个启用模型。
- `OPENAI` 使用 `createOpenAI`，也用于 DeepSeek、Kimi、Ollama、OneAPI 等兼容服务。
- `ANTHROPIC` 使用 `createAnthropic`，`GOOGLE` 使用 `createGoogleGenerativeAI`。
- 对话默认请求 `FLASH`，Worker 请求任务指定的 `PRO` 或 `ULTRA`。
- API Key 保存在数据库；模型查询接口只返回是否已配置，不返回原文。

`mastra/thinking.ts` 根据模型是否支持思考以及默认档位生成 `providerOptions`。目录名保留为 `mastra`，但当前运行链路直接使用 Vercel AI SDK，没有调用 `@mastra/*` 框架。

## 6. 上下文与长期记忆

### 会话上下文

- 会话分段保存在 `pingu_session`，文字消息保存在 `pingu_message`。
- 每轮最多读取最近 200 条未压缩消息，历史只包含用户与助手文字，不包含工具调用过程。
- 附件只保存路径信息；`/new` 创建新分段，`/compact` 在事务内将旧消息标记为已压缩并写入摘要。
- 摘要生成失败时历史不变；正在回复的线程不能压缩。

### Soul 记忆

| 文件 | 内容 | 字符上限 |
| :--- | :--- | ---: |
| `SOUL.md` | Agent 身份与行为准则 | 4000 |
| `USER.md` | 用户画像与偏好 | 2000 |
| `MEMORY.md` | 长期事实与偏好 | 4000 |

三份文件每轮全文注入 System Prompt。AI 修改时在同一用户的写入锁内完成“读取 → 生成新内容 → 注入扫描 → 原子写入”。目前没有自动总结、去重、遗忘或相关性检索。

## 7. 安全边界

- **接口访问**：默认监听 `127.0.0.1`。没有完整登录系统；对外开放时应配置 `API_TOKEN` 或使用带认证的反向代理。
- **路径**：工作区、Drive 与 Soul 使用根目录约束、用户名校验和符号链接检查，阻止路径越界。
- **受保护目录**：文件工具不能修改 `soul/` 与 `skills/`；bwrap 模式还将它们只读挂载。
- **脚本**：Linux 默认可用 bwrap 做命名空间与网络隔离。Windows 或 `CODE_RUNNER_MODE=none` 只是本地子进程，**没有文件系统或网络隔离**。
- **进程环境**：脚本和 CLI 使用最小环境变量，不透传数据库连接串或模型 API Key。
- **SQL**：文本预检、只读事务、超时和行数限制共同防护。生产环境建议配置 `SQL_READONLY_DATABASE_URL`，并用 `server/sql/readonly-role.sql` 撤销模型密钥列权限。
- **MCP 服务端**：`/mcp` 会暴露文件与执行工具，未配置 `API_TOKEN` 时默认禁用。

## 8. 当前缺口

| 项目 | 当前状态 |
| :--- | :--- |
| 历史消息界面恢复 | 数据库有记录，但前端刷新后不会重新渲染历史消息 |
| 工具调用历史 | 只在当前 Agent Loop 内使用，不进入后续对话历史 |
| SSE 持久化 | 只补发正在进行的轮次，轮次结束或服务重启后不可恢复 |
| Worker 能力 | 不支持外部 MCP、长期记忆写入、产物或继续派生任务 |
| Worker 结果回话 | 只在任务面板展示，不自动发送回原对话 |
| 中断恢复 | 重启打断的执行标记失败，不自动续跑 |
| 产物恢复 | 数据已入库，但刷新后产物卡片不会自动恢复 |
| RAG / 向量检索 | 未实现；没有向量表、embedding、切分或检索工具 |
| 多用户权限 | 未实现；当前是固定 `default_user` 的单用户模式 |
