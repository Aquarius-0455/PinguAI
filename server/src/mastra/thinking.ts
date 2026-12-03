import type { AiModelRow } from '../db/schema.js'

export type ThinkingLevel = 'FAST' | 'STANDARD' | 'ADVANCED' | 'DEEP'
export type ModelProvider = 'OPENAI' | 'GOOGLE' | 'ANTHROPIC'

export const THINKING_LEVELS: readonly ThinkingLevel[] = [
  'FAST',
  'STANDARD',
  'ADVANCED',
  'DEEP',
]

// 以下参数按当前依赖的 SDK 版本（ai 4.x、@ai-sdk/openai 1.x、@ai-sdk/google 1.x、@ai-sdk/anthropic 1.x）取值。
// 升级到 ai 5/6 之后，Google 改用 thinkingLevel、Anthropic 可用 adaptive，需要同步调整这里。

const OPENAI_EFFORT: Record<ThinkingLevel, 'low' | 'medium' | 'high'> = {
  FAST: 'low',
  STANDARD: 'medium',
  ADVANCED: 'high',
  DEEP: 'high',
}

/** 思考预算（token）。Anthropic 的最小值是 1024 */
const BUDGET_TOKENS: Record<ThinkingLevel, number> = {
  FAST: 1024,
  STANDARD: 4096,
  ADVANCED: 8192,
  DEEP: 16384,
}

export function mapThinking(level: ThinkingLevel, provider: ModelProvider) {
  switch (provider) {
    case 'OPENAI':
      return { openai: { reasoningEffort: OPENAI_EFFORT[level] } }
    case 'GOOGLE':
      return { google: { thinkingConfig: { thinkingBudget: BUDGET_TOKENS[level], includeThoughts: true } } }
    case 'ANTHROPIC':
      return { anthropic: { thinking: { type: 'enabled', budgetTokens: BUDGET_TOKENS[level] } } }
  }
}

export function isThinkingLevel(v: unknown): v is ThinkingLevel {
  return (THINKING_LEVELS as readonly unknown[]).includes(v as ThinkingLevel)
}

export function thinkingOptionsFor(
  row: Pick<AiModelRow, 'provider' | 'supportsThinking' | 'defaultThinkingLevel'>,
  level?: string | null,
): Record<string, Record<string, unknown>> | undefined {
  if (row.supportsThinking !== 1) return undefined
  const chosen = isThinkingLevel(level)
    ? level
    : isThinkingLevel(row.defaultThinkingLevel)
      ? row.defaultThinkingLevel
      : undefined
  if (!chosen) return undefined
  return mapThinking(chosen, row.provider as ModelProvider) as unknown as Record<string, Record<string, unknown>>
}
