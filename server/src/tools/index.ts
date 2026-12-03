import { tool } from 'ai'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { runInSandbox, runtimeOf } from '../code-runner/sandbox.js'
import { eq } from 'drizzle-orm'
import { executeSafeCli } from '../cli-pad/runner.js'
import { db } from '../db/client.js'
import { runReadOnlyQuery, checkReadOnlySql } from '../db/readonly.js'
import { Cron } from 'croner'
import { kickJobRunner } from '../jobs/kick.js'
import { bumpWriteCount, insertRun, saveReport } from '../jobs/repository.js'
import { agentConfirmation, agentJob, agentJobRun, copilotArtifact, copilotArtifactVersion } from '../db/schema.js'
import { genSnowflakeId } from '../infra/snowflake.js'
import { resolveInRoot } from '../infra/safe-path.js'
import { loadExternalMcpTools } from '../mcp/client.js'
import { loadSkillDetail } from '../skills/loader.js'
import { userWorkspaceDir, isProtectedRelPath, type SoulTarget } from '../soul/paths.js'
import { readSoul, updateSoulFromAgent } from '../soul/service.js'

export interface ToolContext {
  userId: string
  threadId: string
  /** 后台任务执行时由执行器绑定：job_report 只能写这一次执行 */
  runId?: bigint
  /** 后台任务是否允许写入；对话里不设，不限制 */
  canWrite?: boolean
}

/**
 * 🛠️ PinguAI 统一工具链注册中心
 * 
 * 维护方式：
 * 1. 【新增工具】：直接在下方对象中增加一个新的 key，调用 tool({ description, parameters, execute }) 即可。
 * 2. 【修改工具】：调整对应工具的 description（指导 LLM 什么时候调用）或 parameters（入参校验）。
 * 3. 【停用工具】：注释掉对应 key 即可。
 */
export function getRegisteredTools(ctx: ToolContext) {
  const { job_report: _jobReport, ...conversationTools } = buildAllTools(ctx)
  return conversationTools
}

/**
 * 后台 Worker 的工具集：只放执行任务需要的几个，不含记忆写入、再派任务和产物。
 * 只读任务看不到会改东西的工具；任务指定了 allowedTools 时只留清单里的。
 */
export function getWorkerTools(ctx: { userId: string; threadId: string; runId: bigint; canWrite: boolean; allowedTools: string[] | null }) {
  const all = buildAllTools({ userId: ctx.userId, threadId: ctx.threadId, runId: ctx.runId, canWrite: ctx.canWrite }) as Record<string, unknown>
  let names = ['workspace_files', 'safe_sql_query', 'skill_read']
  if (ctx.canWrite) names = [...names, 'run_script', 'safe_cli']
  if (ctx.allowedTools?.length) names = names.filter((n) => ctx.allowedTools!.includes(n))
  const picked: Record<string, unknown> = { job_report: all.job_report }
  for (const name of names) picked[name] = all[name]
  return picked
}

function buildAllTools(ctx: ToolContext) {
  const { userId, threadId } = ctx

  return {
    // -------------------------------------------------------------
    // 工具 1：工作区文件操作 (读/写/查/删)
    // -------------------------------------------------------------
    workspace_files: tool({
      description: '浏览、读取或写入当前用户专属工作区（Drive）内的代码或数据文件。',
      parameters: z.object({
        action: z.enum(['list', 'read', 'write', 'delete']).describe('操作类型'),
        path: z.string().describe('相对工作区根目录的路径，例如 scripts/main.py 或 data.csv'),
        content: z.string().optional().describe('当 action 为 write 时要写入的文件内容'),
      }),
      execute: async ({ action, path: relPath, content }) => {
        const root = userWorkspaceDir(userId)
        fs.mkdirSync(root, { recursive: true })
        // 删除时不跟进符号链接，只删链接本身
        const target = resolveInRoot(root, relPath, { followLink: action !== 'delete' })
        if (!target) return { success: false, error: '非法路径越界' }
        if ((action === 'write' || action === 'delete') && isProtectedRelPath(relPath))
          return { success: false, error: 'soul/ 与 skills/ 目录不能用文件工具修改：长期记忆请用 memory_tool' }
        if (action === 'delete' && target === root) return { success: false, error: '不能删除工作区根目录' }
        if ((action === 'write' || action === 'delete') && ctx.canWrite === false)
          return { success: false, error: '这个任务是只读的，不能写入或删除文件' }

        if (action === 'list') {
          const dir = fs.existsSync(target) ? target : root
          const items = fs.readdirSync(dir, { withFileTypes: true }).map((d) => ({
            name: d.name,
            isDirectory: d.isDirectory(),
          }))
          return { success: true, items }
        }
        if (action === 'read') {
          if (!fs.existsSync(target)) return { success: false, error: '文件不存在' }
          return { success: true, content: fs.readFileSync(target, 'utf-8') }
        }
        if (action === 'write') {
          const parent = path.dirname(target)
          if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true })
          fs.writeFileSync(target, content || '', 'utf-8')
          if (ctx.runId) await bumpWriteCount(ctx.runId)
          return { success: true, message: `已成功保存文件: ${relPath}` }
        }
        if (action === 'delete') {
          if (fs.existsSync(target)) {
            fs.rmSync(target, { recursive: true, force: true })
            if (ctx.runId) await bumpWriteCount(ctx.runId)
            return { success: true, message: `已删除: ${relPath}` }
          }
          return { success: false, error: '文件不存在' }
        }
        return { success: false, error: '未知操作' }
      },
    }),

    // -------------------------------------------------------------
    // 工具 2：沙箱代码执行器 (Python / Node.js)
    // -------------------------------------------------------------
    run_script: tool({
      description: '在受控隔离沙箱中执行工作区内的 Python 或 Node.js 脚本，捕获运行输出 (stdout/stderr)。',
      parameters: z.object({
        file: z.string().describe('脚本相对路径，如 scripts/analyze.py 或 test.js'),
        args: z.array(z.string()).default([]).describe('命令行参数列表'),
        timeoutSeconds: z.number().default(60).describe('超时时间(秒)'),
      }),
      execute: async ({ file, args, timeoutSeconds }) => {
        if (ctx.runId) await bumpWriteCount(ctx.runId)
        const root = userWorkspaceDir(userId)
        const runtime = runtimeOf(file)
        if (!runtime) return { success: false, error: '仅支持运行 .py 或 .js/.ts 脚本' }
        try {
          const res = await runInSandbox({
            root,
            runtime,
            relative: file,
            args,
            timeoutMs: timeoutSeconds * 1000,
          })
          return {
            success: res.exitCode === 0,
            exitCode: res.exitCode,
            stdout: res.stdout,
            stderr: res.stderr,
            timedOut: res.timedOut,
          }
        } catch (e: any) {
          return { success: false, error: e.message }
        }
      },
    }),

    // -------------------------------------------------------------
    // 工具 3：长期记忆管理 (Soul / User / Memory)
    // -------------------------------------------------------------
    memory_tool: tool({
      description: '读取或沉淀长期记忆（SOUL/USER/MEMORY）。当了解了用户的重要偏好或项目事实时调用。',
      parameters: z.object({
        action: z.enum(['read', 'append', 'update']).describe('操作动作'),
        target: z.enum(['soul', 'user', 'memory']).describe('目标文件'),
        content: z.string().describe('记忆内容 (Markdown 格式)'),
      }),
      execute: async ({ action, target, content }) => {
        try {
          if (action === 'read') {
            return { success: true, content: readSoul(userId, target as SoulTarget) }
          }
          if (action === 'append') {
            await updateSoulFromAgent(userId, target as SoulTarget, (current) => `${current.trim()}\n\n- ${content.trim()}\n`)
            return { success: true, message: `已追加新记忆到 ${target}.md` }
          }
          if (action === 'update') {
            await updateSoulFromAgent(userId, target as SoulTarget, () => content)
            return { success: true, message: `已更新 ${target}.md` }
          }
          return { success: false, error: '未知操作' }
        } catch (e: any) {
          return { success: false, error: e.message }
        }
      },
    }),

    // -------------------------------------------------------------
    // 工具 4：Dual-Agent 异步与定时任务委派 (Worker Job & Scheduler)
    // -------------------------------------------------------------
    job_create: tool({
      description: '当用户需求属于耗时计算、复杂批量任务，或需要创建一次性定时(AT)、周期定时(CRON)、条件巡检(CHECK)任务时调用。支持自动生成人机确认卡。',
      parameters: z.object({
        title: z.string().describe('任务标题，简练明确'),
        instructions: z.string().describe('指派给 Worker 的自闭环执行指令'),
        triggerType: z.enum(['NOW', 'AT', 'CRON', 'CHECK']).default('NOW').describe('触发类型：NOW 立即执行；AT 指定未来时间一次；CRON 周期定时；CHECK 条件巡检（先跑 SQL，查到异常数据才拉起 AI）'),
        runAt: z.string().optional().describe('AT 触发时刻（ISO 8601 带时区，如 2026-11-25T09:00:00+08:00）'),
        cron: z.string().optional().describe('CRON 或 CHECK 周期表达式（5 段式，如 0 9 * * 1-5）'),
        timezone: z.string().default('Asia/Shanghai').describe('执行时区，默认 Asia/Shanghai'),
        checkQuery: z.string().optional().describe('CHECK 模式下的只读探测 SQL'),
        tier: z.enum(['PRO', 'ULTRA']).default('PRO').describe('模型算力档位'),
        confirm: z.boolean().default(false).describe('是否生成人机协同确认卡（定时任务强烈建议 true，待用户授权批准后才启动生效）'),
        confirmDescription: z.string().optional().describe('确认卡中给用户展示的核实描述与授权说明'),
      }),
      execute: async ({
        title,
        instructions,
        triggerType,
        runAt,
        cron,
        timezone,
        checkQuery,
        tier,
        confirm,
        confirmDescription,
      }) => {
        const jobId = genSnowflakeId()
        const isScheduled = triggerType !== 'NOW'
        const requireConfirm = confirm || isScheduled

        // 入参校验：不合法就让模型改，不要建出永远触发不了的任务
        if (triggerType === 'AT') {
          const at = runAt ? Date.parse(runAt) : Number.NaN
          if (!Number.isFinite(at) || at <= Date.now()) return { success: false, error: 'AT 任务需要一个未来的 runAt（ISO 8601，带时区）' }
        }
        if (triggerType === 'CRON' || triggerType === 'CHECK') {
          try {
            new Intl.DateTimeFormat('en', { timeZone: timezone })
            new Cron(cron ?? '', { timezone })
          } catch (e: any) {
            return { success: false, error: `cron 或时区不合法：${e?.message ?? e}` }
          }
        }
        if (triggerType === 'CHECK') {
          const checked = checkReadOnlySql(checkQuery ?? '')
          if (!checked.ok) return { success: false, error: `checkQuery 不可用：${checked.error}` }
        }

        await db().insert(agentJob).values({
          id: jobId,
          userId,
          title,
          source: 'CHAT',
          originThreadId: threadId,
          instructions: checkQuery ? `${instructions}\n\n[CheckQuery]: ${checkQuery}` : instructions,
          tier,
          triggerType,
          runAt: runAt ? new Date(runAt) : null,
          cron: cron ?? null,
          timezone: timezone ?? null,
          status: requireConfirm ? 'PAUSED' : 'ACTIVE',
          createdUser: userId,
          updatedUser: userId,
        })

        if (requireConfirm) {
          const confId = genSnowflakeId()
          const expiresAt = new Date(Date.now() + 30 * 60 * 1000) // 30 分钟过期
          const desc =
            confirmDescription ||
            `该任务将在后台按 [${triggerType}] 规律运行（${cron ? `Cron: ${cron}` : ''}${runAt ? `时刻: ${runAt}` : ''}）。\n指令内容：${instructions.slice(0, 200)}...`

          await db().insert(agentConfirmation).values({
            id: confId,
            userId,
            threadId,
            title: `授权启动任务：${title}`,
            description: desc,
            jobSpec: {
              jobId: jobId.toString(),
              title,
              triggerType,
              cron,
              runAt,
              timezone,
              checkQuery,
              instructions,
              tier,
            },
            status: 'PENDING',
            expiresAt,
            jobId,
            createdUser: userId,
            updatedUser: userId,
          })

          return {
            success: true,
            jobId: jobId.toString(),
            confirmationId: confId.toString(),
            requiresConfirmation: true,
            message: `定时任务已创建为待确认状态 (Job #${jobId})。已生成人机确认卡片，请用户在右侧「任务-确认记录」面板或卡片中点击【允许】完成授权后正式生效。`,
          }
        }

        // 立即执行模式：放进队列，由执行器领取
        const rId = await insertRun({ id: jobId, userId }, 'NOW', instructions)
        kickJobRunner()

        return {
          success: true,
          jobId: jobId.toString(),
          runId: rId.toString(),
          message: `任务已创建并派发给 Worker Agent 正在执行 (Job #${jobId})`,
        }
      },
    }),

    // -------------------------------------------------------------
    // 工具 5：生成交互式看板/可视化产物
    // -------------------------------------------------------------
    interactive_artifact: tool({
      description: '生成沉浸式交互产物（如数据图表、HTML 表单、可视化看板）。',
      parameters: z.object({
        title: z.string().describe('产物标题'),
        html: z.string().describe('可渲染的 HTML / SVG / JS 组件片段'),
      }),
      execute: async ({ title, html }) => {
        const artifactId = genSnowflakeId()
        const versionId = genSnowflakeId()
        await db().insert(copilotArtifact).values({
          id: artifactId,
          userId,
          threadId,
          title,
          currentVersion: 1,
          createdUser: userId,
          updatedUser: userId,
        })
        await db().insert(copilotArtifactVersion).values({
          id: versionId,
          userId,
          artifactId,
          version: 1,
          title,
          html,
          data: {},
          createdUser: userId,
          updatedUser: userId,
        })
        return {
          success: true,
          artifactId: artifactId.toString(),
          message: `产物已生成: ${title} (Artifact #${artifactId})`,
        }
      },
    }),

    // -------------------------------------------------------------
    // 工具 6：异步任务成果汇报与归档 (Job Report)
    // -------------------------------------------------------------
    job_report: tool({
      description: '提交后台异步任务或流水线的最终执行报告与成果文件列表。',
      parameters: z.object({
        resultState: z.enum(['DONE', 'PARTIAL', 'NEEDS_DECISION', 'NOTHING', 'FAILED']).describe('最终完成状态'),
        summary: z.string().describe('执行总结汇报（供 PM 和用户查阅）'),
        files: z.array(z.object({
          path: z.string(),
          name: z.string(),
          size: z.number().default(0),
        })).default([]).describe('产出的文件清单'),
        question: z.string().optional().describe('如果需要用户进一步决策，在此提问'),
      }),
      execute: async ({ resultState, summary, files, question }) => {
        // 执行编号由系统绑定，不由模型传入：模型改不了别的任务的结果
        if (!ctx.runId) return { success: false, error: 'job_report 只能在后台任务执行时调用' }
        const saved = await saveReport(ctx.runId, { resultState, summary, files, question })
        if (!saved) return { success: false, error: '已经交过差了，或这次执行已被要求停止' }
        return { success: true, message: `报告已提交，状态 ${resultState}` }
      },
    }),

    // -------------------------------------------------------------
    // 工具 7：按需调阅专业技能规范 (Skill Reader - 渐进式披露)
    // -------------------------------------------------------------
    skill_read: tool({
      description: '调阅某个专业技能（Skill）的完整规范正文与参考字典手册（如数据库表结构、代码规范等）。',
      parameters: z.object({
        name: z.string().describe('技能唯一标识名称，如 database-query 或 code-review'),
      }),
      execute: async ({ name }) => {
        const detail = loadSkillDetail(userId, name)
        if (!detail) {
          return { success: false, error: `未找到名为 "${name}" 的技能，请核对可用技能列表。` }
        }
        return {
          success: true,
          name: detail.name,
          description: detail.description,
          source: detail.source,
          content: detail.content,
          references: detail.references,
        }
      },
    }),

    // -------------------------------------------------------------
    // 工具 8：受控安全 CLI 执行垫 (Safe CLI Runner)
    // -------------------------------------------------------------
    safe_cli: tool({
      description: '通过安全隔离垫执行受控的系统或业务 CLI 命令（支持参数校验、超时控制、自动输出截断防爆上下文）。',
      parameters: z.object({
        bin: z.string().describe('可执行命令或程序名，例如 git, node, python 或业务专用 cli'),
        args: z.array(z.string()).default([]).describe('命令行参数数组（无 shell 拼接，杜绝注入）'),
        timeoutSeconds: z.number().default(30).describe('超时时间(秒)'),
      }),
      execute: async ({ bin, args, timeoutSeconds }) => {
        if (ctx.runId) await bumpWriteCount(ctx.runId)
        const root = userWorkspaceDir(userId)
        const res = await executeSafeCli({
          bin,
          args,
          cwd: root,
          timeoutMs: timeoutSeconds * 1000,
        })
        return {
          success: res.ok,
          exitCode: res.exitCode,
          stdout: res.stdout,
          stderr: res.stderr,
          truncated: res.truncated,
          durationMs: res.durationMs,
          error: res.error,
        }
      },
    }),

    // -------------------------------------------------------------
    // 工具 9：真实 PostgreSQL 只读安全查询 (Safe SQL Query)
    // -------------------------------------------------------------
    safe_sql_query: tool({
      description: '对当前 PostgreSQL 数据库执行只读 SQL 查询（受严格安全防线保护，仅限 SELECT，自动截断最大 100 行）。',
      parameters: z.object({
        sql: z.string().describe('只读 SQL 语句，例如 "SELECT code, label, provider FROM ai_model WHERE enabled = 1"'),
      }),
      execute: async ({ sql }) => {
        const startTime = Date.now()
        // 只读事务 + 超时 + 行数上限；模型 API Key 不会出现在结果里（见 db/readonly.ts）
        const result = await runReadOnlyQuery(sql)
        const durationMs = Date.now() - startTime
        if (!result.ok) return { success: false, durationMs, error: result.error }

        // 序列化 BigInt 为字符串以安全传输
        const rows = result.rows.map((row) => {
          const sanitized: Record<string, any> = {}
          for (const [k, v] of Object.entries(row)) {
            sanitized[k] = typeof v === 'bigint' ? v.toString() : v
          }
          return sanitized
        })

        return {
          success: true,
          rowCount: result.rowCount,
          returnedRows: rows.length,
          durationMs,
          rows,
        }
      },
    }),
  }
}

/**
 * 异步获取挂载了外部 MCP 工具的完整工具集合
 */
export async function getFullToolsWithMcp(ctx: ToolContext) {
  const baseTools = getRegisteredTools(ctx)
  try {
    const mcpTools = await loadExternalMcpTools()
    return {
      ...baseTools,
      ...mcpTools,
    }
  } catch {
    return baseTools
  }
}
