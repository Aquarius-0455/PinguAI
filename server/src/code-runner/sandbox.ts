import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config.js'
import { resolveInRoot } from '../infra/safe-path.js'
import { PROTECTED_DIRS } from '../soul/paths.js'
import { minimalEnv } from './env.js'

export type ScriptRuntime = 'python' | 'node'

const NODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts'])

export function runtimeOf(file: string): ScriptRuntime | null {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.py') return 'python'
  if (NODE_EXTENSIONS.has(ext)) return 'node'
  return null
}

const MAX_CAPTURE_BYTES = 1024 * 1024 // 1MB
const DEFAULT_TIMEOUT_MS = 60_000 // 60s

export interface SandboxRunInput {
  root: string
  runtime: ScriptRuntime
  relative: string
  args: string[]
  timeoutMs?: number
  signal?: AbortSignal
}

export interface SandboxRunResult {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  aborted: boolean
  outputTruncated: boolean
}

/**
 * 运行工作区里的脚本。
 * - bwrap（Linux）：独立的命名空间、无网络、只挂载必要目录，soul/ 与 skills/ 只读。
 * - none（Windows 和开发环境）：只是直接起一个子进程，没有任何隔离，脚本能读写本机其他文件、访问网络。
 *   两种模式下脚本都拿不到服务进程的环境变量（见 env.ts）。
 */
export async function runInSandbox(input: SandboxRunInput): Promise<SandboxRunResult> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const scriptFullPath = resolveInRoot(input.root, input.relative)
  if (!scriptFullPath) throw new Error(`Invalid script path: ${input.relative}`)
  if (!fs.existsSync(scriptFullPath) || !fs.statSync(scriptFullPath).isFile()) {
    throw new Error(`Script file not found: ${input.relative}`)
  }
  // 受保护目录先建好：只读挂载的源目录不存在时，脚本能自己建出 skills/ 绕过技能的校验
  for (const dir of PROTECTED_DIRS) fs.mkdirSync(path.join(input.root, dir), { recursive: true })

  if (config.CODE_RUNNER_MODE === 'bwrap' && process.platform !== 'win32') {
    return runBwrap(input, scriptFullPath, timeoutMs)
  }
  return runDirect(input, scriptFullPath, timeoutMs)
}

/** 杀掉子进程和它拉起的所有后代：POSIX 按进程组，Windows 用 taskkill /T */
function killTree(proc: ChildProcess, signal: NodeJS.Signals): void {
  if (!proc.pid) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined)
    return
  }
  try {
    process.kill(-proc.pid, signal)
  } catch {
    try {
      proc.kill(signal)
    } catch {
      // 已经退出
    }
  }
}

interface Captured {
  text: string
  bytes: number
}

function spawnCapture(
  command: string,
  args: string[],
  opts: { cwd?: string; env: Record<string, string>; timeoutMs: number; signal?: AbortSignal },
): Promise<SandboxRunResult> {
  return new Promise((resolve) => {
    const stdout: Captured = { text: '', bytes: 0 }
    const stderr: Captured = { text: '', bytes: 0 }
    let truncated = false
    let timedOut = false
    let aborted = false
    let exited = false
    let settled = false

    const proc = spawn(command, args, {
      cwd: opts.cwd,
      env: opts.env,
      detached: process.platform !== 'win32',
      windowsHide: true,
    })

    const take = (stream: Captured, chunk: Buffer) => {
      const room = MAX_CAPTURE_BYTES - stream.bytes
      if (room <= 0) {
        truncated = true
        return
      }
      const slice = chunk.length > room ? chunk.subarray(0, room) : chunk
      stream.text += slice.toString('utf-8')
      stream.bytes += slice.length
      if (chunk.length > room) truncated = true
    }

    let killTimer: NodeJS.Timeout | undefined
    const timer = setTimeout(() => {
      timedOut = true
      killTree(proc, 'SIGTERM')
      killTimer = setTimeout(() => {
        if (!exited) killTree(proc, 'SIGKILL')
      }, 3000)
    }, opts.timeoutMs)

    const onAbort = () => {
      aborted = true
      killTree(proc, 'SIGKILL')
    }
    if (opts.signal?.aborted) onAbort()
    else opts.signal?.addEventListener('abort', onAbort, { once: true })

    const finish = (exitCode: number | null, extraStderr = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      opts.signal?.removeEventListener('abort', onAbort)
      resolve({
        exitCode,
        stdout: stdout.text,
        stderr: stderr.text + extraStderr,
        timedOut,
        aborted: aborted || Boolean(opts.signal?.aborted),
        outputTruncated: truncated,
      })
    }

    proc.stdout.on('data', (chunk: Buffer) => take(stdout, chunk))
    proc.stderr.on('data', (chunk: Buffer) => take(stderr, chunk))
    proc.on('exit', () => {
      exited = true
    })
    proc.on('error', (err: Error) => finish(1, `\nProcess spawn error: ${err.message}`))
    proc.on('close', (code) => finish(code))
  })
}

function runDirect(input: SandboxRunInput, scriptFullPath: string, timeoutMs: number): Promise<SandboxRunResult> {
  const command = input.runtime === 'python' ? config.CODE_PYTHON : process.execPath
  return spawnCapture(command, [scriptFullPath, ...input.args], {
    cwd: input.root,
    env: minimalEnv(input.root),
    timeoutMs,
    signal: input.signal,
  })
}

function runBwrap(input: SandboxRunInput, scriptFullPath: string, timeoutMs: number): Promise<SandboxRunResult> {
  const relative = path.relative(input.root, scriptFullPath).split(path.sep).join('/')
  const bwrapArgs = [
    '--unshare-all',
    '--die-with-parent',
    '--new-session',
    '--clearenv',
    '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin',
    '--setenv', 'HOME', '/work',
    '--setenv', 'LANG', 'C.UTF-8',
    '--setenv', 'PYTHONUNBUFFERED', '1',
    '--setenv', 'PYTHONDONTWRITEBYTECODE', '1',
    '--ro-bind', '/usr', '/usr',
    '--ro-bind-try', '/bin', '/bin',
    '--ro-bind-try', '/lib', '/lib',
    '--ro-bind-try', '/lib64', '/lib64',
    '--bind', input.root, '/work',
    // 盖在可写挂载上面：soul/ 与 skills/ 只能经专门接口修改
    ...PROTECTED_DIRS.flatMap((dir) => ['--ro-bind-try', path.join(input.root, dir), `/work/${dir}`]),
    '--tmpfs', '/tmp',
    '--chdir', '/work',
    input.runtime === 'python' ? config.CODE_PYTHON : process.execPath,
    `/work/${relative}`,
    ...input.args,
  ]
  return spawnCapture('bwrap', bwrapArgs, {
    env: { PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin' },
    timeoutMs,
    signal: input.signal,
  })
}
