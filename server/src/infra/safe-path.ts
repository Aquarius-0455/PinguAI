import fs from 'node:fs'
import path from 'node:path'

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** 用户标识会拼进目录名：只允许字母、数字、下划线、连字符，其余一律拒绝（防 ../ 穿越） */
export function safeUserId(userId: string): string {
  if (typeof userId !== 'string' || !ID_PATTERN.test(userId)) throw new Error('非法用户标识')
  return userId
}

/** 会话编号等要拼进路径的片段：不合法就用 fallback */
export function safeSegment(value: unknown, fallback: string): string {
  return typeof value === 'string' && ID_PATTERN.test(value) ? value : fallback
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

/**
 * 把用户或模型给的相对路径解析成 root 内的绝对路径；越界返回 null。
 * 1. 词法检查：拒绝 NUL 和 `..` 段，反斜杠按 `/` 处理，开头的 `/` 视为根目录。
 * 2. 真实路径检查：目标（不存在时取最近的已存在祖先）的 realpath 必须仍在 root 的 realpath 内，
 *    所以指向根目录外的符号链接过不了关。
 * followLink 为 false 时只检查父目录（删除、移动源：允许操作符号链接本身，不跟进去）。
 *
 * 检查和后续读写之间仍有极小的时间差，单用户场景下接受；多用户部署要改成按句柄校验。
 */
export function resolveInRoot(root: string, raw: unknown, opts: { followLink?: boolean } = {}): string | null {
  if (typeof raw !== 'string' || raw.includes('\0')) return null
  const segments = raw.replace(/\\/g, '/').split('/').filter((s) => s !== '' && s !== '.')
  if (segments.some((s) => s === '..')) return null
  const abs = path.join(root, ...segments)

  let realRoot: string
  try {
    realRoot = fs.realpathSync.native(root)
  } catch {
    return null
  }
  let probe = opts.followLink === false && abs !== root ? path.dirname(abs) : abs
  for (;;) {
    try {
      return isInside(realRoot, fs.realpathSync.native(probe)) ? abs : null
    } catch {
      const parent = path.dirname(probe)
      if (parent === probe) return null
      probe = parent
    }
  }
}
