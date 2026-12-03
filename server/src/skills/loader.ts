import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { userWorkspaceDir } from '../soul/paths.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 内置技能目录：PinguAI/skills
export const BUILTIN_SKILLS_DIR = path.resolve(__dirname, '../../../skills')

export interface SkillMeta {
  name: string
  description: string
  source: 'builtin' | 'user'
  dir: string
}

export interface SkillDetail extends SkillMeta {
  content: string
  references: Array<{ name: string; content: string }>
}

/**
 * 解析 SKILL.md 顶部的 YAML Frontmatter (提取 name 与 description)
 */
export function parseFrontmatter(markdown: string): { name: string; description: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  if (!match) return null

  const fm = match[1]
  const nameMatch = /^name:\s*(.+)$/m.exec(fm)
  const descMatch = /^description:\s*(.+)$/m.exec(fm)

  if (!nameMatch || !nameMatch[1]) return null

  return {
    name: nameMatch[1].trim(),
    description: descMatch ? descMatch[1].trim() : '',
  }
}

/**
 * 获取指定用户的所有可用技能（内置技能 + 用户自定义技能）
 */
export function listAvailableSkills(userId: string = 'default_user'): SkillMeta[] {
  const skills: SkillMeta[] = []
  const seenNames = new Set<string>()

  // 1. 扫描内置平台技能 (PinguAI/skills/*)
  if (fs.existsSync(BUILTIN_SKILLS_DIR)) {
    const entries = fs.readdirSync(BUILTIN_SKILLS_DIR, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const skillFile = path.join(BUILTIN_SKILLS_DIR, entry.name, 'SKILL.md')
      if (fs.existsSync(skillFile)) {
        try {
          const content = fs.readFileSync(skillFile, 'utf-8')
          const meta = parseFrontmatter(content)
          if (meta) {
            skills.push({
              name: meta.name,
              description: meta.description,
              source: 'builtin',
              dir: path.join(BUILTIN_SKILLS_DIR, entry.name),
            })
            seenNames.add(meta.name)
          }
        } catch {}
      }
    }
  }

  // 2. 扫描用户自定义技能 (workspace/users/{userId}/skills/*)
  const userRoot = userWorkspaceDir(userId)
  const userSkillsDir = path.join(userRoot, 'skills')
  if (fs.existsSync(userSkillsDir)) {
    const entries = fs.readdirSync(userSkillsDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const skillFile = path.join(userSkillsDir, entry.name, 'SKILL.md')
      if (fs.existsSync(skillFile)) {
        try {
          const content = fs.readFileSync(skillFile, 'utf-8')
          const meta = parseFrontmatter(content)
          if (meta && !seenNames.has(meta.name)) {
            skills.push({
              name: meta.name,
              description: meta.description,
              source: 'user',
              dir: path.join(userSkillsDir, entry.name),
            })
            seenNames.add(meta.name)
          }
        } catch {}
      }
    }
  }

  return skills
}

/**
 * 读取某个技能的完整内容（包括 SKILL.md 正文与 references/ 参考手册）
 */
export function loadSkillDetail(userId: string, skillName: string): SkillDetail | null {
  const all = listAvailableSkills(userId)
  const target = all.find((s) => s.name === skillName)
  if (!target) return null

  const skillFile = path.join(target.dir, 'SKILL.md')
  if (!fs.existsSync(skillFile)) return null

  const content = fs.readFileSync(skillFile, 'utf-8')
  const references: Array<{ name: string; content: string }> = []

  const refDir = path.join(target.dir, 'references')
  if (fs.existsSync(refDir)) {
    const refEntries = fs.readdirSync(refDir, { withFileTypes: true })
    for (const entry of refEntries) {
      if (entry.isFile() && (entry.name.endsWith('.md') || entry.name.endsWith('.txt'))) {
        try {
          const refContent = fs.readFileSync(path.join(refDir, entry.name), 'utf-8')
          references.push({ name: entry.name, content: refContent })
        } catch {}
      }
    }
  }

  return {
    ...target,
    content,
    references,
  }
}

/**
 * 生成注入给 System Prompt 的技能索引摘要 (渐进式披露)
 */
export function buildSkillsPrompt(userId: string): string {
  const skills = listAvailableSkills(userId)
  if (skills.length === 0) return ''

  const lines = [
    '## 🛠️ 可用专业技能库 (Skills)',
    '你可以根据用户需求激活并调用以下专业技能规范。需要查阅某技能的详细规范、约束或字段字典时，调用 `skill_read` 工具：',
  ]

  for (const s of skills) {
    const tag = s.source === 'builtin' ? '[内置]' : '[用户自建]'
    lines.push(`- **${s.name}** ${tag}: ${s.description}`)
  }

  return lines.join('\n')
}
