import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import Fastify from 'fastify'
import { config } from './config.js'
import { checkDbConnection, getPgPool, initDbPool } from './db/client.js'
import { registerAuth } from './infra/auth.js'
import { registerChatRoutes } from './routes/chat.js'
import { registerDriveRoutes } from './routes/drive.js'
import { registerJobRoutes } from './routes/jobs.js'
import { registerMcpRoutes } from './routes/mcp.js'
import { registerModelRoutes } from './routes/models.js'
import { registerSessionRoutes } from './routes/sessions.js'
import { registerSkillRoutes } from './routes/skills.js'
import { registerSoulRoutes } from './routes/soul.js'
import { startJobScheduler, stopJobScheduler } from './jobs/scheduler.js'
import { startJobRunner } from './jobs/runner.js'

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

  // 1. 注册 CORS 跨域插件：只放行配置的前端来源，不再对任意网页开放
  await fastify.register(cors, {
    origin: config.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
    credentials: true,
  })

  // 2. 注册多部分文件上传插件
  await fastify.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB
    },
  })

  // 3. 访问控制（单用户部署：用户标识固定，不取自客户端；/mcp 必须配置 API_TOKEN 才启用）
  registerAuth(fastify)
  if (!config.API_TOKEN && !['127.0.0.1', 'localhost', '::1'].includes(config.HOST)) {
    fastify.log.warn(`服务监听在 ${config.HOST} 但没有配置 API_TOKEN：接口没有任何认证，任何能访问到它的人都能让 Agent 读写文件、执行脚本`)
  }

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
    await checkDbConnection()
    fastify.log.info('[DB] PostgreSQL pool connected successfully.')
    startJobScheduler(30_000)
    const stopRunner = startJobRunner()
    fastify.addHook('onClose', async () => {
      stopRunner()
      stopJobScheduler()
      await getPgPool().end()
    })
  } catch (err) {
    fastify.log.warn({ err }, '[DB] Could not connect to PostgreSQL on startup.')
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
