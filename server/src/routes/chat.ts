import { streamText } from 'ai'
import type { FastifyInstance } from 'fastify'
import { nanoid } from 'nanoid'
import {
  finishThreadRun,
  publishChunk,
  subscribeFeed,
  type FeedEvent,
} from '../conversation/feed.js'
import { appendThreadMessage, getThreadHistory } from '../conversation/history.js'
import { currentSegment, updateSessionTitle } from '../conversation/sessions.js'
import { buildModel, loadTierModel } from '../mastra/model-resolver.js'
import { thinkingOptionsFor } from '../mastra/thinking.js'
import { buildSkillsPrompt } from '../skills/loader.js'
import { buildSoulPrompt } from '../soul/service.js'
import { getFullToolsWithMcp } from '../tools/index.js'

/** 正在生成的回复：停止按钮靠它真正中断模型调用，而不只是通知前端 */
const activeRuns = new Map<string, { runId: string; controller: AbortController }>()

export async function registerChatRoutes(fastify: FastifyInstance): Promise<void> {
  // 1. 投递消息并触发 AI 流式生成（挂载完整工具集）
  fastify.post('/api/chat/messages', async (req, reply) => {
    const body = (req.body ?? {}) as any
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    let threadId = typeof body.threadId === 'string' ? body.threadId.trim() : ''
    const userId = (req as any).userId || 'default_user'

    if (!text) {
      return reply.code(400).send({ error: '消息内容不能为空' })
    }

    if (!threadId) {
      const activeSeg = await currentSegment(userId)
      threadId = activeSeg.threadId
    }

    const runId = `run_${nanoid(12)}`

    const attachments = Array.isArray(body.attachments) ? body.attachments : []
    let userPromptText = text
    if (attachments.length > 0) {
      const attachInfo = attachments
        .map((a: any) => `- 文件名: ${a.name} (工作区相对路径: ${a.path}, 大小: ${Math.round(a.size / 1024)}KB)`)
        .join('\n')
      userPromptText = `${text}\n\n[用户随本条消息附带了以下文件/图片附件，你可以使用 workspace_files 读取或分析]:\n${attachInfo}`
    }

    await appendThreadMessage(userId, threadId, 'user', userPromptText)

    const controller = new AbortController()
    activeRuns.set(threadId, { runId, controller })

    ;(async () => {
      try {
        const modelRow = await loadTierModel('FLASH')
        const model = buildModel(modelRow)
        const soulPrompt = buildSoulPrompt(userId)
        const skillsPrompt = buildSkillsPrompt(userId)

        const systemPrompt = `你是一个具备完整工程实操能力的自主全栈 AI 架构师与助理（PinguAI）。
你的核心能力与行动原则：
1. 【工作区文件操作】：你可以调用 workspace_files 查看、读取或编写工作区（Drive）内的代码与文件。
2. 【沙箱运行代码】：需要数据分析、算法计算、测试验证时，编写脚本后调用 run_script 在安全沙箱中执行，并根据 stdout/stderr 结果进行分析或自愈。
3. 【任务调度与委派】：对于重度长周期任务，调用 job_create 派发给后台 Worker 异步处理。
4. 【长期记忆管理】：发现用户偏好或关键信息时调用 memory_tool 沉淀至 MEMORY.md。
5. 【沉浸产物生成】：需要为用户呈现数据看板、复杂交互表单时调用 interactive_artifact 生成。
6. 【专业技能扩展】：当面临特定专业任务（如数据分析、SQL统计、代码审查）时，可调用 skill_read 获取该技能的规范指南与字段参考。
7. 【安全业务执行】：需要调用受控 CLI 时调用 safe_cli，具备参数校验与输出防爆截断保护。

${skillsPrompt}

${soulPrompt}`

        updateSessionTitle(threadId, text.slice(0, 25)).catch(() => {})

        // 获取当前用户挂载的完整工具集（含本地工具与外部动态 MCP 工具）
        const tools = await getFullToolsWithMcp({ userId, threadId })
        const messages = await getThreadHistory(threadId)

        const result = streamText({
          model,
          system: systemPrompt,
          messages,
          tools,
          maxSteps: 8,
          abortSignal: controller.signal,
          providerOptions: thinkingOptionsFor(modelRow) as any,
          onError: ({ error }) => {
            console.error('[Chat Error]:', error)
            publishChunk(threadId, runId, {
              type: 'error',
              error: error instanceof Error ? error.message : String(error),
            })
            finishThreadRun(threadId, runId, 'failed')
          },
        })

        let fullAssistantText = ''

        for await (const part of result.fullStream) {
          if (part.type === 'text-delta') {
            fullAssistantText += part.textDelta
            publishChunk(threadId, runId, {
              type: 'text-delta',
              textDelta: part.textDelta,
            })
          } else if (part.type === 'reasoning') {
            publishChunk(threadId, runId, {
              type: 'reasoning-delta',
              reasoningDelta: part.textDelta,
            })
          } else if (part.type === 'tool-call') {
            publishChunk(threadId, runId, {
              type: 'tool-call',
              toolName: part.toolName,
              args: part.args,
            })
          } else if (part.type === 'tool-result') {
            publishChunk(threadId, runId, {
              type: 'tool-result',
              toolName: part.toolName,
              result: part.result,
            })
          } else if (part.type === 'error') {
            publishChunk(threadId, runId, {
              type: 'error',
              error: part.error instanceof Error ? part.error.message : String(part.error),
            })
          }
        }

        if (controller.signal.aborted) {
          if (fullAssistantText.trim()) await appendThreadMessage(userId, threadId, 'assistant', fullAssistantText)
          finishThreadRun(threadId, runId, 'aborted')
          return
        }
        if (fullAssistantText.trim()) {
          await appendThreadMessage(userId, threadId, 'assistant', fullAssistantText)
        }

        finishThreadRun(threadId, runId, 'success')
      } catch (err: any) {
        if (controller.signal.aborted) {
          finishThreadRun(threadId, runId, 'aborted')
          return
        }
        console.error(`[Chat Stream Error] threadId=${threadId}:`, err)
        publishChunk(threadId, runId, {
          type: 'error',
          error: err.message || String(err),
        })
        finishThreadRun(threadId, runId, 'failed')
      } finally {
        if (activeRuns.get(threadId)?.runId === runId) activeRuns.delete(threadId)
      }
    })()

    return { status: 'STARTED', threadId, runId }
  })

  // 2. SSE 订阅流
  fastify.get('/api/chat/stream', async (req, reply) => {
    const query = req.query as { threadId?: string }
    const threadId = query.threadId || ''

    if (!threadId) {
      return reply.code(400).send({ error: 'threadId 必填' })
    }

    reply.raw.setHeader('Content-Type', 'text/event-stream')
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform')
    reply.raw.setHeader('Connection', 'keep-alive')
    reply.raw.setHeader('X-Accel-Buffering', 'no')
    reply.raw.flushHeaders()

    const heartbeatTimer = setInterval(() => {
      try {
        reply.raw.write(': heartbeat\n\n')
      } catch {
        clearInterval(heartbeatTimer)
      }
    }, 15000)

    const unsubscribe = subscribeFeed(threadId, (event: FeedEvent) => {
      try {
        reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)
      } catch {
        unsubscribe()
        clearInterval(heartbeatTimer)
      }
    })

    req.raw.on('close', () => {
      unsubscribe()
      clearInterval(heartbeatTimer)
    })
  })

  // 3. 停止当前生成
  fastify.post('/api/chat/stop', async (req, reply) => {
    const body = (req.body ?? {}) as any
    const threadId = body.threadId
    if (typeof threadId === 'string' && threadId) {
      const active = activeRuns.get(threadId)
      if (active) {
        active.controller.abort()
        finishThreadRun(threadId, active.runId, 'aborted')
      }
    }
    return { success: true }
  })
}
