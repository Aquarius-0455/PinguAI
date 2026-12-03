import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config.js'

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

export async function runInSandbox(input: SandboxRunInput): Promise<SandboxRunResult> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const scriptFullPath = path.resolve(input.root, input.relative)

  if (!fs.existsSync(scriptFullPath)) {
    throw new Error(`Script file not found: ${input.relative}`)
  }

  const isWindows = process.platform === 'win32'
  const mode = config.CODE_RUNNER_MODE

  if (mode === 'bwrap' && !isWindows) {
    // Linux bwrap 强隔离沙箱调用
    return runBwrap(input, scriptFullPath, timeoutMs)
  }

  // Windows / 开发环境使用 Node/Python 直接受控执行
  return runDirect(input, scriptFullPath, timeoutMs)
}

function runDirect(
  input: SandboxRunInput,
  scriptFullPath: string,
  timeoutMs: number,
): Promise<SandboxRunResult> {
  return new Promise((resolve) => {
    let command: string
    let cmdArgs: string[]

    if (input.runtime === 'python') {
      command = config.CODE_PYTHON
      cmdArgs = [scriptFullPath, ...input.args]
    } else {
      command = process.execPath
      cmdArgs = [scriptFullPath, ...input.args]
    }

    let stdoutBytes = 0
    let stderrBytes = 0
    let stdoutBuf = ''
    let stderrBuf = ''
    let truncated = false
    let timedOut = false
    let aborted = false

    const proc = spawn(command, cmdArgs, {
      cwd: input.root,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
      },
      signal: input.signal,
    })

    const timer = setTimeout(() => {
      timedOut = true
      proc.kill('SIGTERM')
      setTimeout(() => {
        if (!proc.killed) proc.kill('SIGKILL')
      }, 3000)
    }, timeoutMs)

    proc.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes < MAX_CAPTURE_BYTES) {
        const remaining = MAX_CAPTURE_BYTES - stdoutBytes
        const slice = chunk.subarray(0, remaining)
        stdoutBuf += slice.toString('utf-8')
        stdoutBytes += slice.length
        if (chunk.length > remaining) truncated = true
      } else {
        truncated = true
      }
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes < MAX_CAPTURE_BYTES) {
        const remaining = MAX_CAPTURE_BYTES - stderrBytes
        const slice = chunk.subarray(0, remaining)
        stderrBuf += slice.toString('utf-8')
        stderrBytes += slice.length
        if (chunk.length > remaining) truncated = true
      } else {
        truncated = true
      }
    })

    proc.on('error', (err: Error) => {
      clearTimeout(timer)
      if (input.signal?.aborted) aborted = true
      resolve({
        exitCode: 1,
        stdout: stdoutBuf,
        stderr: `${stderrBuf}\nProcess spawn error: ${err.message}`,
        timedOut,
        aborted,
        outputTruncated: truncated,
      })
    })

    proc.on('close', (code) => {
      clearTimeout(timer)
      if (input.signal?.aborted) aborted = true
      resolve({
        exitCode: code,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        timedOut,
        aborted,
        outputTruncated: truncated,
      })
    })
  })
}

function runBwrap(
  input: SandboxRunInput,
  scriptFullPath: string,
  timeoutMs: number,
): Promise<SandboxRunResult> {
  return new Promise((resolve) => {
    // 构造 Linux bubblewrap 参数
    const bwrapArgs = [
      '--unshare-all',
      '--die-with-parent',
      '--ro-bind', '/usr', '/usr',
      '--ro-bind-try', '/bin', '/bin',
      '--ro-bind-try', '/lib', '/lib',
      '--ro-bind-try', '/lib64', '/lib64',
      '--bind', input.root, '/work',
      '--tmpfs', '/tmp',
      '--chdir', '/work',
    ]

    if (input.runtime === 'python') {
      bwrapArgs.push(config.CODE_PYTHON, `/work/${input.relative}`, ...input.args)
    } else {
      bwrapArgs.push(process.execPath, `/work/${input.relative}`, ...input.args)
    }

    let stdoutBuf = ''
    let stderrBuf = ''
    let timedOut = false

    const proc = spawn('bwrap', bwrapArgs, { signal: input.signal })
    const timer = setTimeout(() => {
      timedOut = true
      proc.kill('SIGKILL')
    }, timeoutMs)

    proc.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString()
    })
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString()
    })

    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        exitCode: code,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        timedOut,
        aborted: input.signal?.aborted ?? false,
        outputTruncated: false,
      })
    })
  })
}
