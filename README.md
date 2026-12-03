<div align="center">

<img src="client/public/favicon.svg" width="96" alt="PinguAI logo" />

# PinguAI

**基于 Vercel AI SDK 的全栈 AI Agent 工作台：工具调用、沙箱执行、长期记忆、Skills 与 MCP**

[快速开始](#快速开始) · [特性](#特性与完成度) · [配置](#配置) · [扩展](#扩展) · [实现细节](docs/architecture.md)

</div>

<p align="center">
  <img src="docs/images/screenshot.png" width="900" alt="PinguAI 主界面" />
</p>

---

## 简介

PinguAI 是一个独立运行的 AI Agent 引擎与 Web 工作台。后端用 Fastify + Vercel AI SDK 实现"模型推理 → 工具调用 → 继续推理"的循环，数据保存在 PostgreSQL，前端是 React 对话界面。模型通过统一网关接入，支持 OpenAI、Claude、Gemini，以及所有兼容 OpenAI 协议的服务（DeepSeek、通义千问、Kimi、Ollama、OneAPI 等）。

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
| 断线重连 | 部分可用 | 内存环形缓冲补发，服务重启后丢失 |
| 对话历史 | 部分可用 | 仅保存在进程内存，最近 60 条，重启丢失 |
| 上下文压缩 `/compact` | 未实现 | 前端已有入口，后端接口尚未实现 |
| RAG / 向量检索 | 未实现 | 数据库镜像带 pgvector，但尚无向量表与检索逻辑 |
| Worker 多智能体 | 未实现 | `job_create` 只写入任务记录与确认卡，尚无 Worker 去执行 |
| 定时任务（CRON） | 未实现 | AT 与 CHECK 仅写入运行记录，CRON 分支为空 |
| 思考档位换算 | 未接入 | `mastra/thinking.ts` 已编写，尚未被调用 |

> 依赖中包含 `@mastra/*`，目前代码里还没有使用，属于后续接入 Worker 与记忆能力时的预留。

## 技术栈

| 层 | 技术 |
| :--- | :--- |
| 前端 | React 19、Vite、Tailwind CSS、lucide-react |
| 后端 | Fastify 5、Vercel AI SDK、Drizzle ORM、zod |
| 数据库 | PostgreSQL 16（镜像含 pgvector） |
| 运行 | Node.js、pnpm、Docker（仅用于数据库） |

## 快速开始

**环境要求**：Node.js 20+、pnpm 10、Docker。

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

首次打开后，点击右侧工具栏的 **模型配置网关**，添加至少一个模型和 API Key，即可开始对话。

## 配置

环境变量写在 `server/.env`，模板见 [`.env.example`](.env.example)。

| 变量 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `PORT` | 后端端口 | `3001` |
| `CORS_ORIGIN` | 允许的前端来源 | `http://localhost:3000` |
| `DATABASE_URL` | PostgreSQL 连接串 | `postgresql://pingu:pingupassword@localhost:5432/pinguai` |
| `WORKSPACE_BASE` | 用户文件与沙箱根目录 | `./workspace` |
| `JWT_SECRET` | 签名密钥 | 示例值，**部署前必须修改** |

模型的 API Key 在 Web 界面里添加，保存在数据库中，接口读取时只返回"是否已配置"。

> `docker-compose.yml` 里的数据库账号密码仅供本地开发，公网部署前请替换。

## 使用

- **左侧栏**：新建对话与历史会话。
- **中间对话区**：输入 `/` 选择命令或技能，输入 `@` 引用技能与工作区文件，支持粘贴和上传图片、文件。
- **右侧工具栏**：任务与确认流水、用户文件工作区、Soul 灵魂记忆、模型配置网关。
- **右侧抽屉**：Agent 生成交互式产物时，点击消息中的卡片打开预览。

常用命令：`/new`、`/stop`、`/tasks`、`/memory`、`/drive`、`/help`。`/compact` 暂未实现。

## 项目结构

```
PinguAI/
├── client/                 # 前端（React + Vite）
│   └── src/components/     # Sidebar、ChatView、Composer、RightRail、各类弹窗
├── server/                 # 后端（Fastify + Vercel AI SDK + Drizzle）
│   ├── config/             # mcp-servers.json
│   └── src/
│       ├── routes/         # chat、sessions、drive、models、skills、soul、mcp、jobs
│       ├── tools/          # 工具注册入口（index.ts）
│       ├── mastra/         # 模型解析（model-resolver.ts）与思考档位（thinking.ts）
│       ├── code-runner/    # 代码沙箱
│       ├── cli-pad/        # 受控 CLI 执行
│       ├── soul/           # 长期记忆服务
│       ├── skills/         # 技能加载
│       ├── conversation/   # 会话分段与 ThreadFeed
│       ├── mcp/            # MCP 客户端
│       ├── jobs/           # 任务调度器
│       └── db/             # Schema 与连接
├── skills/                 # 内置技能（每个技能一个目录，含 SKILL.md）
├── docs/                   # 实现细节文档
├── docker-compose.yml
└── .env.example
```

## 扩展

### 新增工具

在 [`server/src/tools/index.ts`](server/src/tools/index.ts) 的 `getRegisteredTools` 返回对象里增加一项，前端会自动展示调用状态：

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

在 [`server/config/mcp-servers.json`](server/config/mcp-servers.json) 添加服务地址，每次对话会拉取其工具。PinguAI 自身也提供 MCP 端点，可被 Claude Desktop、Cursor 等使用：

```bash
claude mcp add --transport http pinguai http://localhost:3001/mcp
```

仓库根目录的 `real-mcp-server.js` 是一个示例 MCP 服务（天气、汇率、GitHub 搜索），默认监听 `4000` 端口，与 `mcp-servers.json` 里的示例配置对应。

## 文档

- [实现细节](docs/architecture.md)：Agent 循环、工具、上下文、记忆、模型网关、任务系统，以及已知缺口。

## 致谢与来源

<!-- 如本项目参考或改编自其他开源项目，请在此注明名称、链接与许可证。 -->

## 许可证

待定，请在发布前补充 `LICENSE` 文件并在此处说明。
