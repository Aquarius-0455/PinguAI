import fs from 'node:fs'
import path from 'node:path'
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
  const file = soulFilePath(userId, target)
  fs.writeFileSync(file, content, 'utf-8')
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
