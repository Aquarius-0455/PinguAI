import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 固定优先加载 server/.env，避免服务从仓库根目录或其他工作目录启动时读不到配置。
function loadEnvFiles(): void {
  if (typeof process.loadEnvFile !== 'function') {
    throw new Error('加载 .env 需要 Node.js 20.12 或更高版本')
  }

  const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const candidates = [
    path.resolve(serverDir, '.env'),
    path.resolve(process.cwd(), '.env'),
  ]
  const loaded = new Set<string>()

  for (const file of candidates) {
    if (loaded.has(file) || !fs.existsSync(file)) continue
    try {
      process.loadEnvFile(file)
      loaded.add(file)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      throw new Error(`无法加载环境配置文件 ${file}: ${message}`)
    }
  }
}

loadEnvFiles()

export const config = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number.parseInt(process.env.PORT || '3001', 10),
  // 默认只监听本机：接口没有登录，要对外开放请配置 API_TOKEN 或放在带认证的反向代理后面
  HOST: process.env.HOST || '127.0.0.1',
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:3000',
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://pingu:pingupassword@localhost:5432/pinguai',
  WORKSPACE_BASE: path.resolve(process.cwd(), process.env.WORKSPACE_BASE || '../workspace'),
  // 访问令牌。配置后所有接口都要带 Authorization: Bearer <API_TOKEN>；/mcp 必须配置才会启用
  API_TOKEN: process.env.API_TOKEN || '',
  // safe_sql_query 与条件巡检使用的只读数据库连接串（建议配置，见 server/sql/readonly-role.sql）
  SQL_READONLY_DATABASE_URL: process.env.SQL_READONLY_DATABASE_URL || '',
  // safe_cli 允许执行的程序名，逗号分隔。默认为空，即该工具不可用
  SAFE_CLI_ALLOWED_BINS: (process.env.SAFE_CLI_ALLOWED_BINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  CODE_RUNNER_MODE: (process.env.CODE_RUNNER_MODE || (process.platform === 'win32' ? 'none' : 'bwrap')) as 'none' | 'bwrap',
  CODE_PYTHON: process.env.CODE_PYTHON || 'python',
}
