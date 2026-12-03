import { createHash, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { config } from '../config.js'

/** 当前是单用户部署：所有请求都落在这个用户下，用户标识不再取自客户端传来的令牌 */
export const DEFAULT_USER = 'default_user'

function tokenMatches(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

function bearerOf(header: string | undefined): string | null {
  if (!header?.startsWith('Bearer ')) return null
  return header.slice(7).trim() || null
}

/**
 * 访问控制：
 * - /health 不鉴权。
 * - /mcp 会把文件、脚本执行等工具暴露给外部客户端，必须配置 API_TOKEN 才启用，并且每次请求都要带。
 * - 其余接口：配置了 API_TOKEN 就要求带 `Authorization: Bearer <API_TOKEN>`；没配置时不鉴权，
 *   此时服务默认只监听本机（HOST=127.0.0.1），要对外开放请在前面放带认证的反向代理，或配置 API_TOKEN。
 *   自带的网页客户端不会发送令牌，开启 API_TOKEN 后需要由反向代理补上这个请求头。
 */
export function registerAuth(fastify: FastifyInstance): void {
  fastify.addHook('onRequest', async (req, reply) => {
    ;(req as any).userId = DEFAULT_USER
    if (req.method === 'OPTIONS') return
    const url = req.url.split('?')[0]
    if (url === '/health') return

    const expected = config.API_TOKEN
    const isMcp = url === '/mcp' || url.startsWith('/mcp/')
    if (!expected) {
      if (isMcp) return reply.code(503).send({ error: 'MCP 端点已禁用：请先在 server/.env 配置 API_TOKEN' })
      return
    }
    const provided = bearerOf(req.headers.authorization)
    if (!provided || !tokenMatches(provided, expected)) return reply.code(401).send({ error: '未授权' })
  })
}
