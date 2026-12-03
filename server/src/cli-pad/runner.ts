import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { minimalEnv } from '../code-runner/env.js'
import { config } from '../config.js'

const execFileAsync = promisify(execFile)

/** 单次输出最大字符上限（约合 4K tokens），防击穿大模型上下文 */
export const DEFAULT_MAX_OUTPUT_CHARS = 16_000
/** 默认命令执行超时时间 */
export const DEFAULT_CLI_TIMEOUT_MS = 35_000

export interface SafeCliOptions {
  bin: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
  timeoutMs?: number
  maxOutputChars?: number
}

export interface SafeCliResult {
  ok: boolean
  exitCode: number
  stdout: string
  stderr: string
  truncated: boolean
  durationMs: number
  error?: string
}

/**
 * 退出码转述字典（将底层非零退出码翻译为大模型易于自纠的自然语言提示）
 */
const EXIT_CODE_HINTS: Record<number, string> = {
  1: '通用执行错误：请检查子命令参数拼写或业务逻辑约束',
  2: '语法/参数错误：请使用 --help 查看该命令的正确选项格式',
  3: '鉴权未通过：访问凭证或权限不足',
  124: '执行超时：命令运行超过了指定的最大等待时间',
  126: '无法执行：文件权限不足或不可执行',
  127: '命令未找到：请确认可执行文件路径或名称是否正确',
}

/**
 * 执行受控的安全 CLI 垫层
 */
export async function executeSafeCli(options: SafeCliOptions): Promise<SafeCliResult> {
  const {
    bin,
    args,
    cwd = process.cwd(),
    env = {},
    timeoutMs = DEFAULT_CLI_TIMEOUT_MS,
    maxOutputChars = DEFAULT_MAX_OUTPUT_CHARS,
  } = options

  const startTime = Date.now()

  // 只允许配置里列出的程序名（SAFE_CLI_ALLOWED_BINS），且不能带路径：默认一个都不放行
  const allowed = config.SAFE_CLI_ALLOWED_BINS
  if (/[\\/]/.test(bin) || !allowed.includes(bin)) {
    return {
      ok: false,
      exitCode: 126,
      stdout: '',
      stderr: '',
      truncated: false,
      durationMs: 0,
      error: allowed.length
        ? `不允许执行 "${bin}"，当前允许的程序：${allowed.join(', ')}`
        : 'safe_cli 未启用：请在 server/.env 的 SAFE_CLI_ALLOWED_BINS 里列出允许执行的程序名',
    }
  }

  // 构造干净的环境变量：不透传服务进程里的数据库连接串、API Key 等机密
  const sanitizedEnv = minimalEnv(cwd, env)

  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      env: sanitizedEnv,
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024, // 10MB 缓冲区
      windowsHide: true,
    })

    const durationMs = Date.now() - startTime
    let finalOut = stdout || ''
    let isTruncated = false

    if (finalOut.length > maxOutputChars) {
      finalOut = `${finalOut.slice(0, maxOutputChars)}\n\n[⚠️ 输出超过 ${maxOutputChars} 字符已自动截断，请使用 --limit 或过滤条件缩小返回结果]`
      isTruncated = true
    }

    return {
      ok: true,
      exitCode: 0,
      stdout: finalOut,
      stderr: stderr || '',
      truncated: isTruncated,
      durationMs,
    }
  } catch (err: any) {
    const durationMs = Date.now() - startTime
    const exitCode = typeof err.code === 'number' ? err.code : 1
    const rawOut = (err.stdout || '') + (err.stderr || '')
    const hint = EXIT_CODE_HINTS[exitCode] || `进程异常退出 (Code ${exitCode})`

    return {
      ok: false,
      exitCode,
      stdout: err.stdout || '',
      stderr: err.stderr || err.message,
      truncated: false,
      durationMs,
      error: `${hint}: ${err.message}\n${rawOut.slice(0, 2000)}`,
    }
  }
}
