import path from 'node:path'

// 自动加载 .env 文件
try {
  process.loadEnvFile()
} catch {}

export const config = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number.parseInt(process.env.PORT || '3001', 10),
  HOST: process.env.HOST || '0.0.0.0',
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:3000',
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://pingu:pingupassword@localhost:5432/pinguai',
  WORKSPACE_BASE: path.resolve(process.cwd(), process.env.WORKSPACE_BASE || '../workspace'),
  JWT_SECRET: process.env.JWT_SECRET || 'pingu-ai-default-secret-key-2026',
  CODE_RUNNER_MODE: (process.env.CODE_RUNNER_MODE || (process.platform === 'win32' ? 'none' : 'bwrap')) as 'none' | 'bwrap',
  CODE_PYTHON: process.env.CODE_PYTHON || 'python',
}
