import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import Fastify from 'fastify'
import { config } from './config.js'
import { initDbPool } from './db/client.js'
import { registerChatRoutes } from './routes/chat.js'
import { registerDriveRoutes } from './routes/drive.js'
import { registerJobRoutes } from './routes/jobs.js'
import { registerMcpRoutes } from './routes/mcp.js'
import { registerModelRoutes } from './routes/models.js'
import { registerSessionRoutes } from './routes/sessions.js'
import { registerSkillRoutes } from './routes/skills.js'
import { registerSoulRoutes } from './routes/soul.js'
import { startJobScheduler } from './jobs/scheduler.js'

// 全局支持 BigInt 转换为字符串 JSON 序列化
;(BigInt.prototype as any).toJSON = function () {
  return this.toString()
}

async function bootstrap() {
  const fastify = Fastify({
    logger: {
      level: config.NODE_ENV === 'production' ? 'info' : 'debug',
    },
  })

  // 1. 注册 CORS 跨域插件
  await fastify.register(cors, {
    origin: true,
    credentials: true,
  })

  // 2. 注册多部分文件上传插件
  await fastify.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB
    },
  })

  // 3. 用户上下文中间件 (单人模式下默认 default_user)
  fastify.addHook('preHandler', async (req) => {
    const authHeader = req.headers.authorization
    let userId = 'default_user'
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7)
      if (token && token.length > 0) {
        userId = token.slice(0, 32)
      }
    }
    ;(req as any).userId = userId
  })

  // 4. 探活接口
  fastify.get('/health', async () => {
    return { status: 'ok', service: 'PinguAI Server', time: new Date().toISOString() }
  })

  // 5. 注册业务路由
  await registerModelRoutes(fastify)
  await registerChatRoutes(fastify)
  await registerSessionRoutes(fastify)
  await registerDriveRoutes(fastify)
  await registerSoulRoutes(fastify)
  await registerJobRoutes(fastify)
  await registerSkillRoutes(fastify)
  await registerMcpRoutes(fastify)

  // 6. 初始化数据库连接与定时任务调度器
  try {
    initDbPool()
    fastify.log.info('[DB] PostgreSQL pool connected successfully.')
    startJobScheduler(30_000)
  } catch {
    fastify.log.warn('[DB] Warning: Could not connect to PostgreSQL on startup.')
  }

  // 7. 启动监听
  try {
    await fastify.listen({ port: config.PORT, host: config.HOST })
    fastify.log.info(`🚀 PinguAI Server is running at http://${config.HOST}:${config.PORT}`)
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}

bootstrap()
