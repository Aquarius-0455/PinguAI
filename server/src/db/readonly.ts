import { Pool } from 'pg'
import { config } from '../config.js'
import { getPgPool } from './client.js'

const MAX_ROWS = 100
const STATEMENT_TIMEOUT_MS = 5_000

/**
 * 即使在只读事务里也不该出现的写法：模型密钥列、读服务器文件、改会话设置、长时间休眠。
 * 这只是第一道拦截。真正的防线是只读事务；要彻底隔离密钥表，配置 SQL_READONLY_DATABASE_URL
 * 指向只读角色（见 server/sql/readonly-role.sql）。
 */
const DENIED =
  /\b(api_key|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|lo_import|lo_export|dblink|pg_sleep|set_config|set\s+role|set\s+session)\b/i

/** 写操作关键字：数据库的只读事务本来就会拒绝，这里提前拦下，给模型一个明确的提示 */
const WRITE_WORDS = /\b(insert|update|delete|drop|alter|truncate|grant|revoke|create|copy|call|exec|execute|vacuum|reindex)\b/i

export type ReadOnlySqlCheck = { ok: true; sql: string } | { ok: false; error: string }

/** 只做文本层面的检查，不碰数据库 */
export function checkReadOnlySql(input: string): ReadOnlySqlCheck {
  const sql = input.trim().replace(/;+\s*$/, '').trim()
  if (!sql) return { ok: false, error: 'SQL 为空' }
  if (sql.includes(';')) return { ok: false, error: '安全拦截：严禁拼接多条 SQL 语句执行。' }
  if (/--|\/\*/.test(sql)) return { ok: false, error: '安全拦截：SQL 里不能带注释。' }
  if (!/^(select|with)\b/i.test(sql)) return { ok: false, error: '安全拦截：仅允许执行只读 SELECT 查询，严禁任何 DML/DDL 写操作！' }
  const write = WRITE_WORDS.exec(sql)
  if (write) return { ok: false, error: `安全拦截：查询语句中包含潜在写操作关键字 [${write[1].toUpperCase()}]，已被拒绝。` }
  const denied = DENIED.exec(sql)
  if (denied) return { ok: false, error: `安全拦截：查询里包含不允许的内容 [${denied[1]}]，已被拒绝。` }
  return { ok: true, sql }
}

let readonlyPool: Pool | null = null

function poolForReadOnly(): Pool {
  if (config.SQL_READONLY_DATABASE_URL) {
    readonlyPool ??= new Pool({ connectionString: config.SQL_READONLY_DATABASE_URL, max: 3, idleTimeoutMillis: 30_000 })
    return readonlyPool
  }
  return getPgPool()
}

export type ReadOnlyQueryResult =
  | { ok: true; rows: Record<string, unknown>[]; rowCount: number }
  | { ok: false; error: string }

/**
 * 没有单独的只读账号时的兜底：把查询结果里出现的模型 API Key 原文替换掉。
 * 覆盖 SELECT *、整行转 JSON 这类没写出列名的取法，但拦不住刻意截取片段的写法，
 * 所以仍然建议配置 SQL_READONLY_DATABASE_URL。
 */
async function redactModelKeys(rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  if (rows.length === 0) return rows
  let keys: string[] = []
  try {
    const result = await getPgPool().query<{ api_key: string }>(`SELECT api_key FROM ai_model WHERE api_key <> ''`)
    keys = result.rows.map((r) => r.api_key).filter((k) => k.length >= 8)
  } catch {
    return rows
  }
  if (keys.length === 0) return rows
  let text = JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))
  for (const key of keys) text = text.split(JSON.stringify(key).slice(1, -1)).join('[REDACTED]')
  return JSON.parse(text) as Record<string, unknown>[]
}

/** 只读事务里执行：数据库层面拒绝任何写入，带超时和行数上限 */
export async function runReadOnlyQuery(input: string, limit = MAX_ROWS): Promise<ReadOnlyQueryResult> {
  const check = checkReadOnlySql(input)
  if (!check.ok) return check
  const client = await poolForReadOnly().connect()
  let rows: Record<string, unknown>[]
  try {
    await client.query('BEGIN READ ONLY')
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`)
    const result = await client.query(`SELECT * FROM (${check.sql}) AS _q LIMIT ${Math.max(1, Math.floor(limit))}`)
    rows = result.rows
  } catch (err) {
    return { ok: false, error: `数据库执行错误: ${err instanceof Error ? err.message : String(err)}` }
  } finally {
    await client.query('ROLLBACK').catch(() => undefined)
    client.release()
  }
  if (!config.SQL_READONLY_DATABASE_URL) rows = await redactModelKeys(rows)
  return { ok: true, rows, rowCount: rows.length }
}
