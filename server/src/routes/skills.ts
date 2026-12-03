import type { FastifyInstance } from 'fastify'
import { listAvailableSkills, loadSkillDetail } from '../skills/loader.js'

export async function registerSkillRoutes(fastify: FastifyInstance): Promise<void> {
  // 1. 获取所有可用技能列表 (供前端 @ 提及或设置页展示)
  fastify.get('/api/skills', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const skills = listAvailableSkills(userId)
    return {
      success: true,
      data: skills,
    }
  })

  // 2. 获取单个技能详细内容
  fastify.get('/api/skills/:name', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const { name } = req.params as { name: string }
    const detail = loadSkillDetail(userId, name)
    if (!detail) {
      return reply.code(404).send({ success: false, error: '技能不存在' })
    }
    return {
      success: true,
      data: detail,
    }
  })
}
