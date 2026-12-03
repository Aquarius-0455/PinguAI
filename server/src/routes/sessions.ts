import type { FastifyInstance } from 'fastify'
import { generateText } from 'ai'
import { getThreadHistory, replaceWithSummary } from '../conversation/history.js'
import { isThreadRunning } from '../conversation/feed.js'
import { buildModel, loadTierModel } from '../mastra/model-resolver.js'
import {
  currentSegment,
  createNewSegment,
  listUserSessions,
  getSessionByThread,
} from '../conversation/sessions.js'
import type { PinguSessionRow } from '../db/schema.js'

export function toSessionDto(row: PinguSessionRow) {
  return {
    ...row,
    id: row.id.toString(),
  }
}

export async function registerSessionRoutes(fastify: FastifyInstance): Promise<void> {
  // 获取所有会话列表
  fastify.get('/api/sessions', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const list = await listUserSessions(userId)
    return { data: list.map(toSessionDto) }
  })

  // 获取当前最新会话分段
  fastify.get('/api/sessions/current', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const current = await currentSegment(userId)
    return { data: toSessionDto(current) }
  })

  // 开辟新会话分段 (/new)
  fastify.post('/api/sessions/new', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const title = body.title || '新对话'
    const seg = await createNewSegment(userId, title)
    return { data: toSessionDto(seg) }
  })

  // 压缩当前这一段：把已有对话换成一条摘要，之后模型只看摘要和新消息
  fastify.post('/api/conversation/compact', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const threadId = typeof body.threadId === 'string' && body.threadId ? body.threadId : (await currentSegment(userId)).threadId
    const focus = typeof body.focus === 'string' ? body.focus.trim().slice(0, 500) : ''

    if (!(await getSessionByThread(userId, threadId))) return reply.code(404).send({ error: '会话不存在' })
    if (isThreadRunning(threadId)) return reply.code(409).send({ error: '正在回复中，请先停止或等它结束再压缩' })

    const history = await getThreadHistory(threadId)
    if (history.length < 4) return { success: true, compacted: false, message: '对话还很短，不需要压缩' }

    // 只取最近约 6 万字喂给摘要模型，每条消息最多 4000 字
    let transcript = ''
    for (const m of [...history].reverse()) {
      const text = (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).slice(0, 4000)
      const line = `${m.role === 'user' ? '用户' : '助手'}：${text}\n\n`
      if (transcript.length + line.length > 60_000) break
      transcript = line + transcript
    }

    const started = Date.now()
    try {
      const { text } = await generateText({
        model: buildModel(await loadTierModel('FLASH')),
        system:
          '你负责把一段对话压缩成摘要，供之后继续这段对话时使用。保留：用户的目标与偏好、已经做出的决定、关键事实与数据、做过的操作及结果、还没完成的事项。去掉寒暄和重复内容。用中文，分条列出，不超过 1500 字。',
        prompt: `${focus ? `压缩时请特别保留这方面的信息：${focus}\n\n` : ''}对话如下：\n\n${transcript}`,
        abortSignal: AbortSignal.timeout(60_000),
      })
      const summary = text.trim()
      if (!summary) return reply.code(502).send({ error: '摘要模型没有返回内容，历史未改动' })
      await replaceWithSummary(userId, threadId, summary, { focus, durationMs: Date.now() - started })
      return { success: true, compacted: true }
    } catch (err: any) {
      return reply.code(502).send({ error: `压缩失败，历史未改动：${err?.message ?? String(err)}` })
    }
  })

  // 查询单个会话信息
  fastify.get('/api/sessions/:threadId', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const { threadId } = req.params as { threadId: string }
    const session = await getSessionByThread(userId, threadId)
    if (!session) {
      return reply.code(404).send({ error: '会话不存在' })
    }
    return { data: toSessionDto(session) }
  })
}
