import type { FastifyInstance } from 'fastify'
import {
  SOUL_TARGETS,
  type SoulTarget,
} from '../soul/paths.js'
import { readSoul, withSoulLock, writeSoul } from '../soul/service.js'

export async function registerSoulRoutes(fastify: FastifyInstance): Promise<void> {
  // 获取记忆内容
  fastify.get('/api/soul/:target', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const { target } = req.params as { target: string }
    if (!SOUL_TARGETS.includes(target as SoulTarget)) {
      return reply.code(400).send({ error: 'target 只能是 soul, user, 或 memory' })
    }

    const content = readSoul(userId, target as SoulTarget)
    return { data: { target, content } }
  })

  // 保存记忆内容
  fastify.put('/api/soul/:target', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const { target } = req.params as { target: string }
    const body = (req.body ?? {}) as any
    const content = body.content ?? ''

    if (!SOUL_TARGETS.includes(target as SoulTarget)) {
      return reply.code(400).send({ error: 'target 只能是 soul, user, 或 memory' })
    }

    try {
      await withSoulLock(userId, () => writeSoul(userId, target as SoulTarget, content))
      return { success: true }
    } catch (err: any) {
      return reply.code(400).send({ error: err.message || String(err) })
    }
  })
}
