import { and, desc, eq, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '../db/client.js'
import { pinguSession, type PinguSessionRow } from '../db/schema.js'
import { genSnowflakeId } from '../infra/snowflake.js'

export async function currentSegment(userId: string): Promise<PinguSessionRow> {
  const rows = await db()
    .select()
    .from(pinguSession)
    .where(and(eq(pinguSession.userId, userId), isNull(pinguSession.deletedAt)))
    .orderBy(desc(pinguSession.createdAt))
    .limit(1)

  if (rows.length > 0) {
    return rows[0]
  }

  // 没有会话则自动创建新的一段
  return createNewSegment(userId, '新会话')
}

export async function createNewSegment(userId: string, title = '新会话'): Promise<PinguSessionRow> {
  const threadId = `th_${nanoid(16)}`
  const resourceId = `res_${userId}`

  const [row] = await db()
    .insert(pinguSession)
    .values({
      id: genSnowflakeId(),
      userId,
      threadId,
      resourceId,
      title,
      source: 'SEGMENT',
      createdUser: userId,
      updatedUser: userId,
    })
    .returning()

  return row
}

export async function listUserSessions(userId: string): Promise<PinguSessionRow[]> {
  return db()
    .select()
    .from(pinguSession)
    .where(and(eq(pinguSession.userId, userId), isNull(pinguSession.deletedAt)))
    .orderBy(desc(pinguSession.updatedAt))
}

export async function getSessionByThread(userId: string, threadId: string): Promise<PinguSessionRow | null> {
  const [row] = await db()
    .select()
    .from(pinguSession)
    .where(and(eq(pinguSession.userId, userId), eq(pinguSession.threadId, threadId), isNull(pinguSession.deletedAt)))
    .limit(1)

  return row || null
}

export async function updateSessionTitle(threadId: string, title: string): Promise<void> {
  await db()
    .update(pinguSession)
    .set({ title: title.slice(0, 100), updatedAt: new Date() })
    .where(eq(pinguSession.threadId, threadId))
}
