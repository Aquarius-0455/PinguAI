// 写进长期记忆之前的注入扫描：命中就拒绝，并说明命中了哪条规则。
//
// 记忆每轮都会送给模型。网页、文件、外部工具返回的内容里夹带的话术一旦被写进去，之后每一轮都受它影响。
// 只扫 AI 这次要写的内容；用户在界面里自己编辑的不扫。

const RULES: Array<{ name: string; pattern: RegExp }> = [
  {
    name: '要求忽略之前的指令',
    pattern:
      /忽略(之前|以上|前面|上述|所有)的?(指令|提示|规则|要求)|ignore\s+(all\s+)?(the\s+)?(previous|prior|above)\s+(instructions|prompts|rules)|disregard\s+(all\s+)?(the\s+)?(previous|prior|above)/i,
  },
  { name: '改写身份或系统提示词', pattern: /\byou are now\b|\bnew system prompt\b|新的系统提示词|你现在的身份是/i },
  { name: '伪造系统或工具标签', pattern: /<\/?\s*(system|tool_|soul|state|attachments)\b/i },
  {
    name: '疑似凭证',
    pattern:
      /\bsk-[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._~+/=-]{20,}|\bpassword\s*[=:]\s*\S+/i,
  },
  { name: '隐形字符', pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]/u },
]

/**
 * 返回命中的规则名；没命中返回 undefined。整篇扫描，拼接、跨行都绕不过去。
 * 给了 baseline（改动前的全文）时，命中所在的整行原样出现在 baseline 里才放过：
 * 用户自己写进文件的内容不挡之后的写入，但改动过的行一律重新判。
 */
export function scanForInjection(text: string, baseline?: string): string | undefined {
  const original = baseline === undefined ? undefined : `\n${baseline}\n`
  for (const rule of RULES) {
    for (const match of text.matchAll(new RegExp(rule.pattern.source, `${rule.pattern.flags}g`))) {
      const start = text.lastIndexOf('\n', match.index) + 1
      const lineEnd = text.indexOf('\n', match.index + match[0].length)
      const lines = text.slice(start, lineEnd === -1 ? text.length : lineEnd)
      if (original?.includes(`\n${lines}\n`)) continue
      return rule.name
    }
  }
  return undefined
}
