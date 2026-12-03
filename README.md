<div align="center">

<img src="client/public/favicon.svg" width="96" alt="PinguAI logo" />

# PinguAI

**基于 Vercel AI SDK 的全栈 AI Agent 工作台：工具调用、后台 Worker、定时任务、长期记忆、Skills 与 MCP**

[快速开始](#快速开始) · [架构](#架构与调用链) · [特性](#特性与完成度) · [配置](#配置) · [扩展](#扩展) · [实现细节](docs/architecture.md)

</div>

<p align="center">
  <img src="docs/images/screenshot.png" width="900" alt="PinguAI 主界面" />
</p>

---

## 简介

PinguAI 是一个独立运行的 AI Agent 引擎与 Web 工作台。后端用 Fastify + Vercel AI SDK 实现"模型推理 → 工具调用 → 继续推理"的循环，数据保存在 PostgreSQL，前端是 React 对话界面。模型通过统一网关接入，支持 OpenAI、Claude、Gemini，以及所有兼容 OpenAI 协议的服务（DeepSeek、通义千问、Kimi、Ollama、OneAPI 等）。

## 架构与调用链

```mermaid
flowchart TB
  subgraph UI["1 · 交互层 — React 19 + Vite"]
    Chat["ChatView / Composer<br/>文字、命令、附件"]
    Drive["DriveModal<br/>文件上传与管理"]
    Tasks["TaskModal<br/>任务、流水与确认卡"]
  end

  subgraph API["2 · 接口层 — Fastify"]
    ChatAPI["/api/chat/messages"]
    Feed["ThreadFeed + /api/chat/stream<br/>SSE 流式输出"]
    DriveAPI["/api/drive/*"]
    JobAPI["/api/jobs/*<br/>/api/confirmations/*"]
  end

  subgraph Agent["3 · Agent 编排层"]
    Context["会话历史 + Soul + Skills"]
    Gateway["模型网关<br/>FLASH / PRO / ULTRA"]
    Loop["Vercel AI SDK Agent Loop<br/>推理 → 工具 → 继续推理"]
  end

  subgraph Tools["4 · 工具层"]
    Files["workspace_files"]
    Runtime["run_script / safe_cli"]
    Query["safe_sql_query"]
    Memory["memory_tool"]
    Skills["skill_read"]
    Artifact["interactive_artifact"]
    JobCreate["job_create"]
  end

  subgraph Async["5 · 异步任务层"]
    Scheduler["Scheduler<br/>AT / CRON / CHECK"]
    Runner["队列 + 租约 + Worker<br/>超时、取消、退避"]
    WorkerTools["Worker 受限工具集"]
  end

  subgraph Infra["6 · 基础设施与外部服务"]
    DB[("PostgreSQL<br/>会话、消息、模型、任务、产物")]
    FS[("用户工作区<br/>文件、Soul、脚本、报告")]
    Models["OpenAI / Claude / Gemini<br/>及兼容服务"]
    MCP["外部 MCP 服务"]
  end

  Chat -->|"文字 + 附件路径"| ChatAPI
  Drive -->|"先上传文件"| DriveAPI
  DriveAPI --> FS
  ChatAPI --> Context
  Context --> Loop
  Gateway --> Loop
  Loop -->|"模型请求"| Models
  Loop -->|"对话工具调用"| Files & Runtime & Query & Memory & Skills & Artifact & JobCreate
  Loop <-->|"tools/list · tools/call"| MCP
  Files & Runtime & Memory --> FS
  FS -->|"Soul / Skills"| Context
  Query --> DB
  Artifact --> DB
  Context <--> DB
  Gateway <--> DB
  Loop --> Feed
  Feed -->|"文本、思考、工具事件"| Chat

  JobCreate -->|"NOW 入队 / 定时任务待确认"| DB
  Tasks <-->|"批准、暂停、恢复、查看结果"| JobAPI
  JobAPI -->|"批准后 ACTIVE"| DB
  DB -->|"到点任务"| Scheduler
  Scheduler -->|"写入 QUEUED"| DB
  DB -->|"租约领取"| Runner
  Runner --> WorkerTools
  WorkerTools --> Files & Runtime & Query & Skills
  Runner -->|"模型请求"| Gateway
  Runner -->|"job_report + 终态"| DB
  DB -->|"状态与报告"| JobAPI
```

- **文件输入**：先上传到 Drive，对话消息只带工作区相对路径；Agent 需要内容时再调用 `workspace_files` 读取。
- **对话输出**：模型文本、思考与工具事件通过 SSE 返回；用户和助手的最终文字写入 PostgreSQL。
- **定时任务**：`job_create` 先创建暂停任务和确认卡，批准后才进入调度队列，Worker 执行结果在任务中心查看。

完整的对话、文件与定时任务时序见 [实现细节](docs/architecture.md)。

## 特性与完成度

下表按代码实际状态列出，方便判断哪些可以直接用，哪些还在规划中。

| 能力 | 状态 | 说明 |
| :--- | :--- | :--- |
| Agent 对话循环 | 可用 | `streamText` + 最多 8 步工具调用，SSE 流式输出 |
| 内置工具（9 个） | 可用 | 文件、脚本沙箱、记忆、任务、产物、技能、CLI、只读 SQL |
| 多模型网关 | 可用 | 数据库配置，FLASH / PRO / ULTRA 三档，缺档位时自动降级 |
| Soul 长期记忆 | 可用 | `SOUL.md` / `USER.md` / `MEMORY.md`，每轮全文注入 System Prompt |
| Skills 技能 | 可用 | `SKILL.md` 渐进式披露，按需用 `skill_read` 读取 |
| MCP | 可用 | 既可消费外部 MCP 工具，也暴露 `/mcp` 端点 |
| 个人文件工作区 | 可用 | 多级目录、上传下载、在线编辑，与 Agent 共享读写 |
| 交互式产物 | 部分可用 | 可生成并预览 HTML；刷新页面后卡片不会从数据库恢复 |
| 断线重连 | 部分可用 | 进行中的回复可从内存缓冲补发；轮次结束或服务重启后不能补发 |
| 对话历史 | 可用 | 用户与助手文字保存在 PostgreSQL（`pingu_message`），供后续模型上下文使用，每次取最近 200 条未压缩消息；工具调用过程不入历史，前端刷新后暂不重新渲染历史消息 |
| 上下文压缩 `/compact` | 可用 | 用快速档模型把当前这一段压成一条摘要，旧消息标记为已压缩、不删除。只支持手动，没有自动压缩 |
| RAG / 向量检索 | 未实现 | 数据库镜像带 pgvector，但尚无向量表与检索逻辑 |
| Worker 多智能体 | 可用 | `job_create` 排队后由执行器领取（`FOR UPDATE SKIP LOCKED`，租约 60 秒，同时最多 3 个），Worker 用 PRO / ULTRA 档模型执行，必须调用 `job_report` 交差。服务重启后被打断的任务不会自动重跑。结果暂时只在任务面板里，不会自动汇报回对话 |
| 定时任务（AT / CRON / CHECK） | 可用 | 到点放进队列；停机期间错过的触发合并成一次；上一次没结束就不叠着跑；失败后按 15 分钟起翻倍退避。CHECK 的查询在只读事务里执行 |
| 思考档位换算 | 可用 | 对话和 Worker 按模型的 `supportsThinking` 与默认档位带上思考参数。参数按当前 SDK 版本（ai 4.x）取值，**没有对真实厂商接口联调过** |

> 依赖中仍保留 `@mastra/*`，当前运行链路未使用；对话与 Worker 都直接使用 Vercel AI SDK。

> 从旧版本升级时，需要补齐任务租约、调度字段和对话历史表：`pnpm --dir server exec tsx src/db/init.ts`。该脚本可重复执行；执行前请备份数据库。

## 技术栈

| 层 | 技术 |
| :--- | :--- |
| 前端 | React 19、Vite、Tailwind CSS、lucide-react |
| 后端 | Fastify 5、Vercel AI SDK、Drizzle ORM、zod |
| 数据库 | PostgreSQL 16（镜像含 pgvector） |
| 运行 | Node.js、pnpm、Docker（仅用于数据库） |

## 快速开始

**环境要求**：Node.js 20.12+、pnpm 10、Docker。

```bash
# 1. 启动数据库
docker compose up -d postgres

# 2. 准备环境变量
cp .env.example server/.env        # PowerShell: Copy-Item .env.example server/.env

# 3. 安装依赖（根目录、server、client 各一次）
pnpm install
pnpm --dir server install
pnpm --dir client install

# 4. 创建数据表
pnpm --dir server db:push

# 5. 同时启动前后端
pnpm dev
```

| 服务 | 地址 |
| :--- | :--- |
| 前端工作台 | http://localhost:3000 |
| 后端 API | http://localhost:3001 |
| 健康检查 | http://localhost:3001/health |

> 根目录 `dev` 脚本内部调用 `npm run --prefix`，需要本机同时装有 npm。也可以分别运行 `pnpm --dir server dev` 与 `pnpm --dir client dev`。

> **端口必须一致**：前端 `/api` 默认代理到 `http://localhost:3001`（见 `client/vite.config.ts`）。如果通过 `PORT` 修改后端端口，也要同步修改代理目标并重启前端。页面请求出现 500、新建任务无反应时，先访问 `http://localhost:3001/health` 检查后端，再检查代理端口。

首次打开后，点击右侧工具栏的 **模型配置网关**，添加至少一个模型和 API Key，即可开始对话。

## 配置

环境变量写在 `server/.env`，模板见 [`.env.example`](.env.example)。

| 变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `PORT` | 后端端口 | `3001` |
| `HOST` | 后端监听地址。默认只监听本机；要对外开放请先看下面的「安全说明」 | `127.0.0.1` |
| `CORS_ORIGIN` | 允许的前端来源，多个用逗号分隔 | `http://localhost:3000` |
| `DATABASE_URL` | PostgreSQL 连接串 | `postgresql://pingu:pingupassword@localhost:5432/pinguai` |
| `WORKSPACE_BASE` | 用户文件与沙箱根目录 | `./workspace` |
| `API_TOKEN` | 访问令牌。配置后所有接口都要带 `Authorization: Bearer <API_TOKEN>`；`/mcp` 必须配置才会启用 | 空 |
| `SQL_READONLY_DATABASE_URL` | `safe_sql_query` 与条件巡检使用的只读数据库连接串，建议配置（见 `server/sql/readonly-role.sql`） | 空（复用主连接） |
| `SAFE_CLI_ALLOWED_BINS` | `safe_cli` 允许执行的程序名，逗号分隔 | 空（该工具不可用） |
| `CODE_RUNNER_MODE` | 脚本运行模式：`bwrap` 或 `none`；Windows 始终使用 `none` | Linux：`bwrap`；Windows：`none` |
| `CODE_PYTHON` | Python 可执行文件 | `python` |

模型的 API Key 在 Web 界面里添加，保存在数据库中，接口读取时只返回"是否已配置"。

> `docker-compose.yml` 里的数据库账号密码仅供本地开发，公网部署前请替换。

### 安全说明

- **没有登录系统。** 当前是单用户部署，所有请求都以 `default_user` 身份执行，用户标识不再取自请求里的令牌。默认只监听 `127.0.0.1`。
- **要对外开放**：配置 `API_TOKEN`，或放在带认证的反向代理后面。自带的网页客户端不会发送令牌，开启 `API_TOKEN` 后需要由反向代理补上 `Authorization` 请求头。
- **代码沙箱**：Linux 上默认用 bwrap（无网络，`soul/`、`skills/` 只读）。Windows 和 `CODE_RUNNER_MODE=none` 只是直接起子进程，**没有隔离**，脚本能访问本机文件和网络，只适合本地开发。两种模式下脚本都拿不到服务进程的环境变量。
- **`safe_sql_query`**：在只读事务里执行，带超时和行数上限。没有配置 `SQL_READONLY_DATABASE_URL` 时，只能做到拦截 `api_key` 列、并从结果里抹掉模型 API Key 原文，不能完全防住刻意绕过的写法。
- **长期记忆**：AI 写入前会做注入扫描；文件工具禁止修改 `soul/` 与 `skills/`，bwrap 模式下这两个目录还会以只读方式挂载。`CODE_RUNNER_MODE=none` 没有隔离，不能阻止脚本修改它们。

## 使用

- **左侧栏**：新建对话与历史会话。
- **中间对话区**：输入 `/` 选择命令或技能，输入 `@` 引用技能与工作区文件，支持粘贴和上传图片、文件。
- **右侧工具栏**：任务与确认流水、用户文件工作区、Soul 灵魂记忆、模型配置网关。
- **右侧抽屉**：Agent 生成交互式产物时，点击消息中的卡片打开预览。

常用命令：`/new`、`/stop`、`/tasks`、`/memory`、`/drive`、`/help`。`/compact` 把当前这一段压成一条摘要。

### 定时任务与后台 Worker

1. 在「任务中心」点击 **新建定时任务**，或选择模板。该入口会发起一段 AI 访谈，不是直接提交表单，因此需要先配置可用模型。
2. AI 调用 `job_create` 后，任务先保存为 `PAUSED`，同时生成一张 30 分钟有效的确认卡；在「人机协同确认记录」中批准后才会变为 `ACTIVE`。
3. 调度器每 30 秒扫描一次任务，到点后写入执行队列，由后台 Worker 领取并执行。任务面板支持立即执行、暂停、恢复、停止本次执行和删除。

| 类型 | 用途 | 必填配置 |
| :--- | :--- | :--- |
| `NOW` | 立即执行一次 | 任务说明 |
| `AT` | 在指定未来时刻执行一次 | `runAt`，ISO 8601 且带时区 |
| `CRON` | 周期执行 | 5 段式 `cron` 与 `timezone` |
| `CHECK` | 先执行只读 SQL，命中后才启动 Worker | `cron`、`timezone`、`checkQuery` |

当前边界：

- Worker 只提供 `workspace_files`、`safe_sql_query`、`skill_read`，以及可写任务中的 `run_script`、`safe_cli`；**不能调用外部 MCP、`memory_tool` 或再次派生任务**。
- 停机期间错过的多次触发会合并为一次；被重启打断的执行会标记失败，不会自动重跑。
- 执行结果目前只在任务面板展示，不会自动发回原对话。

## 验证

```bash
pnpm --dir server typecheck
pnpm --dir client build
```

## 项目结构

```
PinguAI/
├── client/                 # 前端（React + Vite）
│   └── src/components/     # Sidebar、ChatView、Composer、RightRail、各类弹窗
├── server/                 # 后端（Fastify + Vercel AI SDK + Drizzle）
│   ├── config/             # mcp-servers.json
│   ├── sql/                # 数据库只读角色初始化脚本
│   └── src/
│       ├── routes/         # chat、sessions、drive、models、skills、soul、mcp、jobs
│       ├── tools/          # 工具注册入口（index.ts）
│       ├── mastra/         # 模型解析（model-resolver.ts）与思考档位（thinking.ts）
│       ├── code-runner/    # 代码沙箱
│       ├── cli-pad/        # 受控 CLI 执行
│       ├── soul/           # 长期记忆服务
│       ├── skills/         # 技能加载
│       ├── conversation/   # 会话分段、PostgreSQL 历史与 ThreadFeed
│       ├── mcp/            # MCP 客户端
│       ├── jobs/           # 调度器、执行器、队列与租约
│       ├── infra/          # 鉴权、安全路径、原子写入等基础设施
│       └── db/             # Schema、连接、初始化与只读查询
├── skills/                 # 内置技能（每个技能一个目录，含 SKILL.md）
├── docs/                   # 实现细节文档
├── docker-compose.yml
└── .env.example
```

## 扩展

### 新增工具

在 [`server/src/tools/index.ts`](server/src/tools/index.ts) 的 `buildAllTools` 返回对象里增加一项，前端会自动展示调用状态：

```ts
weather_lookup: tool({
  description: '查询指定城市的实时天气。',
  parameters: z.object({ city: z.string().describe('城市名称') }),
  execute: async ({ city }) => {
    return { success: true, city, temperature: '22°C' }
  },
}),
```

### 新增技能

在 `skills/<技能名>/SKILL.md` 放置带 YAML 头的文件，服务端自动扫描并把名称和描述注入 System Prompt，模型需要时再读取全文：

```markdown
---
name: database-query
description: 执行安全只读 SQL 查询与聚合统计。
---

# 规范
1. 只允许 SELECT 语句……
```

用户自定义技能放在 `workspace/users/{userId}/skills/{技能名}/SKILL.md`。

### 接入外部 MCP 服务

在 [`server/config/mcp-servers.json`](server/config/mcp-servers.json) 添加服务地址，每次对话会拉取其工具。PinguAI 自身也提供 MCP 端点，可被 Claude Desktop、Cursor 等使用。该端点会暴露文件、脚本执行等工具，所以必须先在 `server/.env` 配置 `API_TOKEN`，并在客户端带上令牌：

```bash
claude mcp add --transport http pinguai http://localhost:3001/mcp --header "Authorization: Bearer <API_TOKEN>"
```

仓库根目录的 `real-mcp-server.js` 是一个示例 MCP 服务（天气、汇率、GitHub 搜索），默认监听 `4000` 端口，与 `mcp-servers.json` 里的示例配置对应。

## 文档

- [实现细节](docs/architecture.md)：Agent 循环、工具、上下文、记忆、模型网关、任务系统，以及已知缺口。

## 致谢与来源

<!-- 如本项目参考或改编自其他开源项目，请在此注明名称、链接与许可证。 -->

## 许可证

本项目基于 [MIT License](LICENSE) 开源，允许使用、修改和再分发，但需保留原始版权与许可声明。
