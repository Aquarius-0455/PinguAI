import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '../db/client.js'
import { aiModel, type AiModelRow } from '../db/schema.js'
import { UserFacingError } from '../infra/user-error.js'

export type ModelTier = 'FLASH' | 'PRO' | 'ULTRA'
export const MODEL_TIERS: readonly ModelTier[] = ['FLASH', 'PRO', 'ULTRA']
export const WORKER_TIERS: readonly ModelTier[] = ['PRO', 'ULTRA']

export function isModelTier(v: unknown): v is ModelTier {
  return (MODEL_TIERS as readonly unknown[]).includes(v as ModelTier)
}

export const MODEL_TIER_KEY = 'modelTier'

const CACHE_TTL_MS = 60_000
let cache: { rows: AiModelRow[]; at: number } | null = null

export function clearModelCache(): void {
  cache = null
}

async function loadAllEnabledModels(): Promise<AiModelRow[]> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.rows
  const rows = await db()
    .select()
    .from(aiModel)
    .where(and(eq(aiModel.enabled, 1), isNull(aiModel.deletedAt)))
  cache = { rows, at: Date.now() }
  return rows
}

export function fallbackTiers(tier: ModelTier): ModelTier[] {
  const i = MODEL_TIERS.indexOf(tier)
  return [...MODEL_TIERS.slice(0, i + 1).reverse(), ...MODEL_TIERS.slice(i + 1)]
}

export async function loadTierModel(tier: ModelTier = 'FLASH'): Promise<AiModelRow> {
  const rows = await loadAllEnabledModels()
  if (rows.length === 0) {
    throw new UserFacingError('当前未配置任何启用的模型，请点击左下角「模型配置网关」添加并启用模型。')
  }

  // 1. 优先按档位匹配
  for (const candidate of fallbackTiers(tier)) {
    const row = rows.find((r) => r.tier === candidate)
    if (row) return row
  }

  // 2. 档位没匹配上时，直接取第一个已启用的模型
  return rows[0]
}

export function buildModel(row: AiModelRow) {
  switch (row.provider) {
    case 'OPENAI': {
      const openai = createOpenAI({
        apiKey: row.apiKey,
        baseURL: row.baseUrl || undefined,
      })
      return openai(row.modelId)
    }
    case 'GOOGLE': {
      return createGoogleGenerativeAI({
        apiKey: row.apiKey,
        baseURL: row.baseUrl || undefined,
      })(row.modelId)
    }
    case 'ANTHROPIC': {
      return createAnthropic({
        apiKey: row.apiKey,
        baseURL: row.baseUrl || undefined,
      })(row.modelId)
    }
    default:
      throw new Error(`未知 Provider: ${row.provider} (仅支持 OPENAI/GOOGLE/ANTHROPIC)`)
  }
}
