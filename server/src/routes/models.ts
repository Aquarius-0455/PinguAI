import { and, asc, eq, isNull } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { db, auditInsert, auditUpdate, auditSoftDelete } from '../db/client.js'
import { aiModel, type AiModelRow } from '../db/schema.js'
import { clearModelCache, type ModelTier } from '../mastra/model-resolver.js'
import { genSnowflakeId } from '../infra/snowflake.js'

export function toAdminModelDto(row: AiModelRow) {
  return {
    id: row.id.toString(),
    code: row.code,
    label: row.label,
    provider: row.provider,
    modelId: row.modelId,
    baseUrl: row.baseUrl,
    apiKeyConfigured: row.apiKey.length > 0,
    contextWindow: row.contextWindow,
    supportsThinking: row.supportsThinking === 1,
    enabled: row.enabled === 1,
    tier: row.tier,
    defaultThinkingLevel: row.defaultThinkingLevel,
    sortOrder: row.sortOrder,
    inputPricePerMtok: row.inputPricePerMtok ? Number(row.inputPricePerMtok) : null,
    outputPricePerMtok: row.outputPricePerMtok ? Number(row.outputPricePerMtok) : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export async function registerModelRoutes(fastify: FastifyInstance): Promise<void> {
  // 1. 获取模型全量列表
  fastify.get('/api/admin/models', async (req, reply) => {
    const rows = await db()
      .select()
      .from(aiModel)
      .where(isNull(aiModel.deletedAt))
      .orderBy(asc(aiModel.sortOrder), asc(aiModel.createdAt))

    return { data: rows.map(toAdminModelDto) }
  })

  // 2. 新增模型
  fastify.post('/api/admin/models', async (req, reply) => {
    const body = (req.body ?? {}) as any
    const {
      code,
      label,
      provider,
      modelId,
      baseUrl,
      apiKey,
      contextWindow,
      supportsThinking,
      enabled,
      tier,
      defaultThinkingLevel,
      sortOrder,
    } = body

    if (!code || !label || !provider || !modelId || !apiKey) {
      return reply.code(400).send({ error: 'code, label, provider, modelId, apiKey 均不能为空' })
    }

    const userId = (req as any).userId || 'admin'
    const newId = genSnowflakeId()

    // 如果指定了档位，先清空其他同档位模型的 tier
    if (tier) {
      await db().update(aiModel).set({ tier: null }).where(eq(aiModel.tier, tier))
    }

    const [inserted] = await db()
      .insert(aiModel)
      .values({
        id: newId,
        userId,
        code,
        label,
        provider,
        modelId,
        baseUrl: baseUrl || null,
        apiKey,
        contextWindow: contextWindow ?? 128000,
        supportsThinking: supportsThinking ? 1 : 0,
        enabled: enabled === false ? 0 : 1,
        tier: tier || null,
        defaultThinkingLevel: defaultThinkingLevel || null,
        sortOrder: sortOrder ?? 0,
        createdUser: userId,
        updatedUser: userId,
      })
      .returning()

    clearModelCache()
    return { data: toAdminModelDto(inserted) }
  })

  // 3. 修改模型
  fastify.patch('/api/admin/models/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const modelDbId = BigInt(id)
    const body = (req.body ?? {}) as any

    const updateFields: any = {
      updatedAt: new Date(),
    }

    if (body.label !== undefined) updateFields.label = body.label
    if (body.modelId !== undefined) updateFields.modelId = body.modelId
    if (body.provider !== undefined) updateFields.provider = body.provider
    if (body.baseUrl !== undefined) updateFields.baseUrl = body.baseUrl || null
    if (body.apiKey && body.apiKey.trim().length > 0) updateFields.apiKey = body.apiKey.trim()
    if (body.contextWindow !== undefined) updateFields.contextWindow = body.contextWindow
    if (body.supportsThinking !== undefined) updateFields.supportsThinking = body.supportsThinking ? 1 : 0
    if (body.enabled !== undefined) updateFields.enabled = body.enabled ? 1 : 0
    if (body.sortOrder !== undefined) updateFields.sortOrder = body.sortOrder
    if (body.defaultThinkingLevel !== undefined) updateFields.defaultThinkingLevel = body.defaultThinkingLevel || null

    if (body.tier !== undefined) {
      if (body.tier) {
        // 移走其他占此档位的模型
        await db().update(aiModel).set({ tier: null }).where(eq(aiModel.tier, body.tier))
      }
      updateFields.tier = body.tier || null
    }

    const [updated] = await db()
      .update(aiModel)
      .set(updateFields)
      .where(eq(aiModel.id, modelDbId))
      .returning()

    if (!updated) {
      return reply.code(404).send({ error: '模型不存在' })
    }

    clearModelCache()
    return { data: toAdminModelDto(updated) }
  })

  // 4. 软删除模型
  fastify.delete('/api/admin/models/:id', async (req, reply) => {
    const { id } = req.params as { id: string }
    const modelDbId = BigInt(id)

    await db()
      .update(aiModel)
      .set({ deletedAt: new Date(), enabled: 0 })
      .where(eq(aiModel.id, modelDbId))

    clearModelCache()
    return { success: true }
  })
}
