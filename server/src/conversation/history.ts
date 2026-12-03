import type { CoreMessage } from 'ai'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { copilotCompaction, pinguMessage } from '../db/schema.js'
import { genSnowflakeId } from '../infra/snowflake.js'

/** 送给模型的历史最多取最近这么多条（未被压缩的） */
const MAX_HISTORY = 200

/** 摘要消息的前缀：压缩之后它是这一段对话里最早的一条 */
export const SUMMARY_PREFIX = '[此前对话的摘要，供你延续上下文]\n'

export async function getThreadHistory(threadId: string): Promise<CoreMessage[]> {
  const rows = await db()
    .select()
    .from(pinguMessage)
    .where(and(eq(pinguMessage.threadId, threadId), eq(pinguMessage.compacted, 0)))
    .orderBy(desc(pinguMessage.id))
    .limit(MAX_HISTORY)
  return rows
    .reverse()
    .map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content }))
}

export async function appendThreadMessage(userId: string, threadId: string, role: 'user' | 'assistant', content: string): Promise<void> {
  await db().insert(pinguMessage).values({ id: genSnowflakeId(), userId, threadId, role, content })
}

/** 还没被压缩的消息条数 */
export async function countLiveMessages(threadId: string): Promise<number> {
  const [row] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(pinguMessage)
    .where(and(eq(pinguMessage.threadId, threadId), eq(pinguMessage.compacted, 0)))
  return row?.n ?? 0
}

/**
 * 压缩：把这一段里没压缩过的消息整体标记为已压缩，换成一条摘要。
 * 摘要由调用方生成。标记和写入在同一个事务里，中途失败不会丢历史。
 */
export async function replaceWithSummary(userId: string, threadId: string, summary: string, meta: { focus?: string; durationMs: number }): Promise<void> {
  await db().transaction(async (tx) => {
    const live = await tx
      .select({ id: pinguMessage.id })
      .from(pinguMessage)
      .where(and(eq(pinguMessage.threadId, threadId), eq(pinguMessage.compacted, 0)))
      .orderBy(asc(pinguMessage.id))
    if (live.length > 0) {
      await tx
        .update(pinguMessage)
        .set({ compacted: 1 })
        .where(inArray(pinguMessage.id, live.map((r) => r.id)))
    }
    await tx.insert(pinguMessage).values({ id: genSnowflakeId(), userId, threadId, role: 'user', content: `${SUMMARY_PREFIX}${summary}` })
    await tx.insert(copilotCompaction).values({
      id: genSnowflakeId(),
      userId,
      threadId,
      trigger: 'MANUAL',
      focus: meta.focus?.slice(0, 500) ?? null,
      inputTokensBefore: null,
      durationMs: meta.durationMs,
    })
  })
}
