import type { FastifyInstance } from 'fastify'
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
