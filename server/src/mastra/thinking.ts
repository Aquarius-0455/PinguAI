import type { AiModelRow } from '../db/schema.js'

export type ThinkingLevel = 'FAST' | 'STANDARD' | 'ADVANCED' | 'DEEP'
export type ModelProvider = 'OPENAI' | 'GOOGLE' | 'ANTHROPIC'

export const THINKING_LEVELS: readonly ThinkingLevel[] = [
  'FAST',
  'STANDARD',
  'ADVANCED',
  'DEEP',
]

const OPENAI_EFFORT: Record<ThinkingLevel, string> = {
  FAST: 'low',
  STANDARD: 'medium',
  ADVANCED: 'high',
  DEEP: 'xhigh',
}

const GOOGLE_LEVEL: Record<ThinkingLevel, string> = {
  FAST: 'low',
  STANDARD: 'low',
  ADVANCED: 'medium',
  DEEP: 'high',
}

const ANTHROPIC_EFFORT: Record<ThinkingLevel, string> = {
  FAST: 'low',
  STANDARD: 'low',
  ADVANCED: 'medium',
  DEEP: 'high',
}

export function mapThinking(level: ThinkingLevel, provider: ModelProvider) {
  switch (provider) {
    case 'OPENAI':
      return {
        openai: {
          reasoningEffort: OPENAI_EFFORT[level],
          reasoningSummary: 'auto',
        },
      }
    case 'GOOGLE':
      return {
        google: {
          thinkingConfig: {
            thinkingLevel: GOOGLE_LEVEL[level],
            includeThoughts: true,
          },
        },
      }
    case 'ANTHROPIC':
      return {
        anthropic: {
          sendReasoning: true,
          thinking: { type: 'adaptive' },
          effort: ANTHROPIC_EFFORT[level],
        },
      }
  }
}

export function isThinkingLevel(v: unknown): v is ThinkingLevel {
  return (THINKING_LEVELS as readonly unknown[]).includes(v as ThinkingLevel)
}

export function thinkingOptionsFor(
  row: Pick<AiModelRow, 'provider' | 'supportsThinking' | 'defaultThinkingLevel'>,
  level?: string | null,
): Record<string, unknown> | undefined {
  if (row.supportsThinking !== 1) return undefined
  const chosen = isThinkingLevel(level)
    ? level
    : isThinkingLevel(row.defaultThinkingLevel)
      ? row.defaultThinkingLevel
      : undefined
  if (!chosen) return undefined
  return mapThinking(chosen, row.provider as ModelProvider) as unknown as Record<string, unknown>
}
