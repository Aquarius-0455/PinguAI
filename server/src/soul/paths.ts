import path from 'node:path'
import { config } from '../config.js'

export const SOUL_DIR = 'soul'
export const SOUL_FILES = { soul: 'SOUL.md', user: 'USER.md', memory: 'MEMORY.md' } as const
export type SoulTarget = keyof typeof SOUL_FILES
export const SOUL_TARGETS = Object.keys(SOUL_FILES) as SoulTarget[]
export const SOUL_LIMITS: Record<SoulTarget, number> = { soul: 4000, user: 2000, memory: 4000 }
export const PROTECTED_DIRS = ['soul', 'skills'] as const

export function userWorkspaceDir(userId: string): string {
  return path.resolve(config.WORKSPACE_BASE, 'users', userId)
}

export function userSoulDir(userId: string): string {
  return path.resolve(userWorkspaceDir(userId), SOUL_DIR)
}

export function soulFilePath(userId: string, target: SoulTarget): string {
  return path.resolve(userSoulDir(userId), SOUL_FILES[target])
}
