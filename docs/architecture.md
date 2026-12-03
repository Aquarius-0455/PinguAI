# 实现细节

本文按当前代码的实际行为描述 PinguAI 的内部机制，并标出尚未完成的部分。

## 1. Agent 循环

核心在 `server/src/routes/chat.ts`：

1. `POST /api/chat/messages` 收到用户消息，写入内存中的会话历史，立即返回 `runId`。
2. 后台异步执行：按 `FLASH` 档位取模型，拼接 System Prompt（能力说明 + 技能索引 + Soul 记忆），挂载全部工具。
3. 调用 Vercel AI SDK 的 `streamText({ model, system, messages, tools, maxSteps: 8 })`。模型每一步可以输出文本、思考内容或工具调用；工具执行后结果回到模型，继续下一步，最多 8 步。
4. 遍历 `fullStream`，把 `text-delta`、`reasoning`、`tool-call`、`tool-result`、`error` 转成 chunk，发布到 ThreadFeed。
5. 前端通过 `GET /api/chat/stream`（SSE）订阅同一个 ThreadFeed 并渲染。

这是一个标准的 ReAct 式循环，没有自写的规划器、状态机或反思步骤。

## 2. 模型网关

`server/src/mastra/model-resolver.ts`：

- 模型配置存放在 `ai_model` 表（provider、modelId、baseUrl、apiKey、tier、enabled），查询结果缓存 60 秒。
- 档位为 `FLASH` / `PRO` / `ULTRA`。请求某档位时先找同档，没有就向相邻档位降级，仍没有就取第一个已启用的模型。
- `buildModel` 按 provider 创建 SDK 实例：
  - `OPENAI`：`createOpenAI`，兼容所有 OpenAI 协议的服务，填写对应 `baseUrl` 即可。
  - `ANTHROPIC`：`createAnthropic`。
  - `GOOGLE`：`createGoogleGenerativeAI`。
- API Key 只存数据库，接口返回时脱敏。

`server/src/mastra/thinking.ts` 实现了把 `FAST / STANDARD / ADVANCED / DEEP` 四档换算为各厂商推理参数的逻辑，**目前没有被调用**。

## 3. 工具调用

工具统一在 `server/src/tools/index.ts` 注册，使用 `tool({ description, parameters, execute })`，参数用 zod 校验。每个工具闭包都持有 `{ userId, threadId }`。

| 工具 | 作用 | 要点 |
| :--- | :--- | :--- |
| `workspace_files` | 列出、读取、写入、删除工作区文件 | 解析后路径必须在用户目录内 |
| `run_script` | 沙箱执行 `.py` / `.js` / `.ts` | 超时控制，捕获 stdout / stderr |
| `memory_tool` | 读取、追加、更新 Soul 记忆 | 写入受字符上限约束 |
| `job_create` | 创建后台任务 | 定时类任务会生成人机确认卡 |
| `job_report` | 提交任务报告 | 更新运行记录状态 |
| `interactive_artifact` | 保存 HTML 产物 | 写入产物表与版本表 |
| `skill_read` | 读取技能全文与参考资料 | 渐进式披露 |
| `safe_cli` | 受控执行命令行程序 | 参数数组、无 shell 拼接、输出截断 |
| `safe_sql_query` | 只读 SQL 查询 | 仅 SELECT / WITH，拦截写关键字与多语句，自动 `LIMIT 100` |

外部 MCP 工具由 `server/src/mcp/client.ts` 提供：每次对话读取 `server/config/mcp-servers.json` 中启用的服务，调用其 `tools/list`，包装为 `mcp_<服务id>_<工具名>`。工具列表每次都重新拉取，没有缓存。

### 沙箱

`server/src/code-runner/sandbox.ts`：Windows / 开发环境使用受控本地子进程（限制工作目录、超时、输出）；Linux 生产环境可使用 `bwrap`（Bubblewrap）做命名空间隔离。

## 4. 上下文管理

- 会话历史保存在进程内存的 `Map<threadId, CoreMessage[]>`，最多保留最近 60 条，服务重启后丢失。
- 历史里只记录用户文本与最终的助手文本，**工具调用与工具结果不会进入下一轮上下文**。
- 附件不会内联，只在用户消息末尾附上文件名与工作区路径，由模型用 `workspace_files` 自行读取。
- 会话按"分段"管理（`conversation/sessions.ts`），`/new` 开启新分段。
- `/compact` 前端已有入口，后端没有对应接口；`copilot_compaction` 表已建但未使用。

### ThreadFeed

`server/src/conversation/feed.ts` 为每个线程保存一个运行轮次的 chunk 缓冲（上限 20,000），新订阅者会先收到补发内容，所以刷新页面或多标签页都能接上正在进行的输出。缓冲在内存中，轮次结束后清空。

## 5. 记忆机制

`server/src/soul/service.ts`：每个用户有三份 Markdown，位于用户工作区目录：

| 文件 | 内容 |
| :--- | :--- |
| `SOUL.md` | Agent 的身份与行为准则 |
| `USER.md` | 用户画像与偏好 |
| `MEMORY.md` | 对话中沉淀的长期事实 |

每次对话开始时，三份文件**全文**拼入 System Prompt。写入有两种途径：模型调用 `memory_tool`，或用户在前端 Soul 弹窗中手动编辑。目前没有自动总结、去重、遗忘或按相关性筛选，记忆变长会持续占用上下文。

## 6. Skills

`server/src/skills/loader.ts`：

- 内置技能放在仓库 `skills/<名称>/SKILL.md`，用户技能放在 `workspace/users/{userId}/skills/<名称>/SKILL.md`，同名时内置优先。
- `SKILL.md` 顶部需要 YAML Frontmatter（`name`、`description`）。
- System Prompt 中只注入"名称 + 描述"索引；模型需要时调用 `skill_read` 获取正文和 `references/*.md|txt`。

这是靠模型自行判断的按需加载，不是向量检索。

## 7. MCP

- **作为客户端**：见第 3 节，读取 `mcp-servers.json`，经 HTTP JSON-RPC 调用 `tools/list` 与 `tools/call`。
- **作为服务端**：`server/src/routes/mcp.ts` 提供 `POST /mcp`，把内置工具暴露给 Claude Desktop、Cursor 等客户端。

## 8. 任务系统与多智能体

设计目标是 PM Agent 把长任务委派给后台 Worker：

1. PM 调用 `job_create`，写入 `agent_job`。
2. 定时类任务同时写入 `agent_confirmation`，等用户在"任务与确认流水"里批准后，状态才变为 `ACTIVE`。
3. `server/src/jobs/scheduler.ts` 每 30 秒扫描 `ACTIVE` 任务：`AT` 到点触发，`CHECK` 先执行只读探测 SQL，查到数据才触发。
4. Worker 完成后调用 `job_report` 回写结果。

**当前缺口**：调度器与 `job_create`（NOW 模式）、`/api/jobs/:id/run` 只会往 `agent_job_run` 插入一条状态为 `RUNNING` 的记录，没有任何代码读取这些记录并启动 Worker；`mastra/agents/` 下的 Agent 文件是空壳；`CRON` 分支为空。因此现状是"单 Agent + 任务记录与审批流程"，Worker 多智能体协同尚未实现。

## 9. RAG

尚未实现。`docker-compose.yml` 使用了带 pgvector 的 PostgreSQL 镜像，但 Schema 中没有向量列与索引，也没有 embedding、切分和检索代码。现有的"检索式"能力只有 Skills 的按需加载与 `safe_sql_query`。

## 10. 数据库

Schema 在 `server/src/db/schema.ts`，建表语句在 `server/src/db/init.ts`，包含会话与分段、模型目录、任务与运行记录、确认记录、产物与版本、压缩记录等表。使用 `pnpm --dir server db:push` 同步。

## 11. 已知缺口与后续方向

| 项目 | 现状 | 方向 |
| :--- | :--- | :--- |
| 对话持久化 | 仅内存 | 消息写入数据库，重启可恢复 |
| 工具结果入历史 | 不入 | 保留 tool-call / tool-result 消息 |
| 上下文压缩 | 无接口 | 实现 `/api/conversation/compact`，使用 `copilot_compaction` |
| Worker 执行 | 空壳 | 实现任务消费循环，并复用 `streamText` 与 `job_report` |
| CRON | 空分支 | 接入 cron 解析库 |
| RAG | 无 | 增加向量表、embedding 与检索工具 |
| 思考档位 | 未接入 | 在 `streamText` 中传入 `providerOptions` |
| 产物恢复 | 刷新丢失 | 前端按线程读取产物表 |
| 产物预览安全 | `allow-scripts` + `allow-same-origin` | 去掉 `allow-same-origin` |
| 外部 MCP | 每次拉取 | 增加缓存与超时 |
