import fs from 'node:fs'
import { writeFileAtomicSync } from '../infra/atomic-write.js'
import { scanForInjection } from './scan.js'
import {
  SOUL_LIMITS,
  SOUL_TARGETS,
  soulFilePath,
  userSoulDir,
  type SoulTarget,
} from './paths.js'

const DEFAULT_TEMPLATES: Record<SoulTarget, string> = {
  soul: `# 🤖 PinguAI 核心身份

你是一个智能、自主、专业的全栈 AI 工程与助理助手（PinguAI）。
- 态度：专业、严谨、务实、条理清晰。
- 风格：优先用清晰结构化的中文回答，给出可落地代码与可验证结论。
- 原则：不夸大能力，在需要执行复杂或破坏性操作时向用户确认。
`,
  user: `# 👤 用户画像与偏好

- 语言：中文
- 技术偏好：现代 Web 全栈技术栈、TypeScript、Python
- 回答风格：直接指出关键结论，代码保持高内聚和良好错误处理
`,
  memory: `# 🧠 长期记忆沉淀

*(此处记录用户在历次对话中沉淀的长期偏好、习惯、约定与核心项目事实)*
`,
}

export function ensureSoulFiles(userId: string): void {
  const dir = userSoulDir(userId)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  for (const target of SOUL_TARGETS) {
    const file = soulFilePath(userId, target)
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, DEFAULT_TEMPLATES[target], 'utf-8')
    }
  }
}

export function readSoul(userId: string, target: SoulTarget): string {
  ensureSoulFiles(userId)
  const file = soulFilePath(userId, target)
  return fs.readFileSync(file, 'utf-8')
}

export function writeSoul(userId: string, target: SoulTarget, content: string): void {
  ensureSoulFiles(userId)
  const limit = SOUL_LIMITS[target]
  if (Array.from(content).length > limit) {
    throw new Error(`内容超过 ${target} 的字符上限 (${limit} 字符)`)
  }
  writeFileAtomicSync(soulFilePath(userId, target), content)
}

// 同一用户的记忆写入排队执行：AI 的 memory_tool 和用户在界面上保存不会互相覆盖
const locks = new Map<string, Promise<unknown>>()

export function withSoulLock<T>(userId: string, fn: () => T | Promise<T>): Promise<T> {
  const next = (locks.get(userId) ?? Promise.resolve()).catch(() => undefined).then(fn)
  locks.set(userId, next)
  void next
    .finally(() => {
      if (locks.get(userId) === next) locks.delete(userId)
    })
    .catch(() => undefined)
  return next
}

/**
 * AI 修改长期记忆：在锁内读出当前内容、生成新内容、做注入扫描，通过才写入。
 * 扫描看写完后的全文，只放过原样没动过的行，所以拆开拼接、改写上下文都绕不过去。
 */
export async function updateSoulFromAgent(
  userId: string,
  target: SoulTarget,
  build: (current: string) => string,
): Promise<void> {
  await withSoulLock(userId, () => {
    const current = readSoul(userId, target)
    const next = build(current)
    const hit = scanForInjection(next, current)
    if (hit) throw new Error(`内容命中「${hit}」规则，没有写入`)
    writeSoul(userId, target, next)
  })
}

export function buildSoulPrompt(userId: string): string {
  try {
    ensureSoulFiles(userId)
    const soul = readSoul(userId, 'soul').trim()
    const user = readSoul(userId, 'user').trim()
    const memory = readSoul(userId, 'memory').trim()

    const parts: string[] = []
    if (soul) parts.push(`## 核心身份 (SOUL)\n${soul}`)
    if (user) parts.push(`## 用户画像与偏好 (USER)\n${user}`)
    if (memory) parts.push(`## 长期沉淀记忆 (MEMORY)\n${memory}`)

    return parts.length > 0 ? `\n\n${parts.join('\n\n')}\n` : ''
  } catch (err) {
    console.error(`[Soul] Error building soul prompt for user ${userId}:`, err)
    return ''
  }
}
