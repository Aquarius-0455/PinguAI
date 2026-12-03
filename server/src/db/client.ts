import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { config } from '../config.js'
import * as schema from './schema.js'

export type Db = NodePgDatabase<typeof schema>

let _pool: Pool | null = null
let _db: Db | null = null

export function initDbPool(): { pool: Pool; db: Db } {
  if (!_pool) {
    _pool = new Pool({
      connectionString: config.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30000,
    })
    _db = drizzle(_pool, { schema })
  }
  return { pool: _pool, db: _db! }
}

export function db(): Db {
  if (!_db) {
    initDbPool()
  }
  return _db!
}

export function getPgPool(): Pool {
  if (!_pool) {
    initDbPool()
  }
  return _pool!
}

export async function checkDbConnection(): Promise<void> {
  const { pool } = initDbPool()
  await pool.query('SELECT 1')
}

export interface AuditCtx {
  userId: string
  genId: () => bigint
}

export function auditInsert(ctx: AuditCtx) {
  return {
    id: ctx.genId(),
    userId: ctx.userId,
    createdUser: ctx.userId,
    updatedUser: ctx.userId,
  }
}

export function auditUpdate(ctx: Pick<AuditCtx, 'userId'>) {
  return {
    updatedAt: new Date(),
    updatedUser: ctx.userId,
  }
}

export function auditSoftDelete(ctx: Pick<AuditCtx, 'userId'>) {
  return {
    deletedAt: new Date(),
    deletedUser: ctx.userId,
  }
}
