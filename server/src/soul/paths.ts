import path from 'node:path'
import { config } from '../config.js'
import { safeUserId } from '../infra/safe-path.js'

export const SOUL_DIR = 'soul'
export const SOUL_FILES = { soul: 'SOUL.md', user: 'USER.md', memory: 'MEMORY.md' } as const
export type SoulTarget = keyof typeof SOUL_FILES
export const SOUL_TARGETS = Object.keys(SOUL_FILES) as SoulTarget[]
export const SOUL_LIMITS: Record<SoulTarget, number> = { soul: 4000, user: 2000, memory: 4000 }
/** 只能通过专门接口修改的目录：AI 的文件工具和沙箱脚本不能写 */
export const PROTECTED_DIRS = ['soul', 'skills'] as const

export function userWorkspaceDir(userId: string): string {
  return path.resolve(config.WORKSPACE_BASE, 'users', safeUserId(userId))
}

export function userSoulDir(userId: string): string {
  return path.resolve(userWorkspaceDir(userId), SOUL_DIR)
}

export function soulFilePath(userId: string, target: SoulTarget): string {
  return path.resolve(userSoulDir(userId), SOUL_FILES[target])
}

/** 相对路径是否落在受保护目录里（只看第一段；越界路径由 resolveInRoot 另行拒绝） */
export function isProtectedRelPath(raw: string): boolean {
  const first = raw.replace(/\\/g, '/').split('/').find((s) => s !== '' && s !== '.')
  return first !== undefined && (PROTECTED_DIRS as readonly string[]).includes(first.toLowerCase())
}
