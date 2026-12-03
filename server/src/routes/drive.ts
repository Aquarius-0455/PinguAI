import fs from 'node:fs'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { resolveInRoot, safeSegment } from '../infra/safe-path.js'
import { userWorkspaceDir } from '../soul/paths.js'

/** 用户工作区根目录，不存在就建好 */
function workspaceRoot(userId: string): string {
  const root = userWorkspaceDir(userId)
  fs.mkdirSync(root, { recursive: true })
  return root
}

function isFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile()
  } catch {
    return false
  }
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

export async function registerDriveRoutes(fastify: FastifyInstance): Promise<void> {
  // 列出工作区文件
  fastify.get('/api/drive/files', async (req) => {
    const userId = (req as any).userId || 'default_user'
    const query = req.query as { path?: string }
    const root = workspaceRoot(userId)

    const targetDir = resolveInRoot(root, query.path || '')
    if (!targetDir || !isDirectory(targetDir)) return { data: [] }

    const items: Array<{ name: string; path: string; isDirectory: boolean; size: number; updatedAt: string }> = []
    for (const d of fs.readdirSync(targetDir, { withFileTypes: true })) {
      const full = path.join(targetDir, d.name)
      try {
        const stat = fs.statSync(full)
        items.push({
          name: d.name,
          path: path.relative(root, full).replace(/\\/g, '/'),
          isDirectory: stat.isDirectory(),
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        })
      } catch {
        // 失效的符号链接等读不到信息的条目，不列出
      }
    }
    items.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1
      if (!a.isDirectory && b.isDirectory) return 1
      return a.name.localeCompare(b.name)
    })
    return { data: items }
  })

  // 读取文件内容
  fastify.get('/api/drive/read', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const query = req.query as { path?: string }
    if (!query.path) return reply.code(400).send({ error: 'path 必填' })

    const root = workspaceRoot(userId)
    const targetFile = resolveInRoot(root, query.path)
    if (!targetFile || !isFile(targetFile)) return reply.code(404).send({ error: '文件不存在' })

    const content = fs.readFileSync(targetFile, 'utf-8')
    return { data: { path: query.path, content } }
  })

  // 写入/保存文件
  fastify.post('/api/drive/write', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const { path: relPath, content } = body
    if (!relPath) return reply.code(400).send({ error: 'path 必填' })

    const root = workspaceRoot(userId)
    const targetFile = resolveInRoot(root, relPath)
    if (!targetFile || targetFile === root) return reply.code(403).send({ error: '非法路径' })

    fs.mkdirSync(path.dirname(targetFile), { recursive: true })
    fs.writeFileSync(targetFile, typeof content === 'string' ? content : '', 'utf-8')

    return { success: true, path: relPath }
  })

  // 新建文件夹
  fastify.post('/api/drive/folders', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const folderPath = String(body.path || '').trim()
    if (!folderPath) return reply.code(400).send({ error: '文件夹路径必填' })

    const root = workspaceRoot(userId)
    const targetDir = resolveInRoot(root, folderPath)
    if (!targetDir) return reply.code(403).send({ error: '非法路径' })

    if (fs.existsSync(targetDir)) return reply.code(409).send({ error: '文件夹已存在' })
    fs.mkdirSync(targetDir, { recursive: true })
    return { success: true, path: folderPath }
  })

  // 移动或重命名
  fastify.post('/api/drive/move', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const { from, to } = body
    if (!from || !to) return reply.code(400).send({ error: 'from 与 to 参数必填' })

    const root = workspaceRoot(userId)
    // 源不跟进符号链接：移动的是链接本身
    const src = resolveInRoot(root, from, { followLink: false })
    const dst = resolveInRoot(root, to)
    if (!src || !dst || src === root || dst === root) return reply.code(403).send({ error: '非法路径' })
    if (!fs.existsSync(src)) return reply.code(404).send({ error: '原文件不存在' })
    if (fs.existsSync(dst)) return reply.code(409).send({ error: '目标已存在同名文件或文件夹' })

    fs.mkdirSync(path.dirname(dst), { recursive: true })
    fs.renameSync(src, dst)
    return { success: true, from, to }
  })

  // 删除文件或文件夹
  fastify.delete('/api/drive/files', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const query = req.query as { path?: string }
    const relPath = (query.path || '').trim()
    if (!relPath) return reply.code(400).send({ error: 'path 参数必填' })

    const root = workspaceRoot(userId)
    // 删除符号链接时只删链接本身，不跟进去
    const target = resolveInRoot(root, relPath, { followLink: false })
    if (!target || target === root) return reply.code(403).send({ error: '不可删除根目录' })
    if (!fs.existsSync(target) && !fs.lstatSync(target, { throwIfNoEntry: false })) {
      return reply.code(404).send({ error: '目标不存在' })
    }

    fs.rmSync(target, { recursive: true, force: true })
    return { success: true, path: relPath }
  })

  // 上传文件/图片 (支持自定义目标目录 dir)
  fastify.post('/api/drive/upload', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const root = workspaceRoot(userId)
    const data = await req.file()
    if (!data) return reply.code(400).send({ error: '没有上传文件' })

    const targetDirRel = (req.query as any)?.dir || (data.fields?.dir as any)?.value
    // 会话编号会拼进目录名，只认安全字符
    const threadId = safeSegment((data.fields?.threadId as any)?.value, 'common')
    const uploadDir = resolveInRoot(root, targetDirRel ? String(targetDirRel) : `uploads/${threadId}`)
    if (!uploadDir) return reply.code(403).send({ error: '非法路径' })

    let safeName = path.basename(data.filename).replace(/[^a-zA-Z0-9._-]/g, '_')
    if (!safeName || /^\.+$/.test(safeName)) safeName = 'file'
    const finalPath = resolveInRoot(root, path.relative(root, path.join(uploadDir, safeName)))
    if (!finalPath) return reply.code(403).send({ error: '非法路径' })

    const buffer = await data.toBuffer()
    fs.mkdirSync(uploadDir, { recursive: true })
    fs.writeFileSync(finalPath, buffer)

    const relPath = path.relative(root, finalPath).replace(/\\/g, '/')
    return {
      success: true,
      name: data.filename,
      path: relPath,
      size: buffer.length,
      mimeType: data.mimetype,
      url: `/api/drive/raw?path=${encodeURIComponent(relPath)}`,
    }
  })

  // 直接获取文件/图片二进制流 (用于图片渲染与预览)
  fastify.get('/api/drive/raw', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const query = req.query as { path?: string }
    if (!query.path) return reply.code(400).send({ error: 'path 必填' })

    const root = workspaceRoot(userId)
    const targetFile = resolveInRoot(root, query.path)
    if (!targetFile || !isFile(targetFile)) return reply.code(404).send({ error: '文件不存在' })

    const ext = path.extname(targetFile).toLowerCase()
    const mimeTypes: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.webp': 'image/webp',
      '.pdf': 'application/pdf',
      '.txt': 'text/plain; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.json': 'application/json',
    }
    const contentType = mimeTypes[ext] || 'application/octet-stream'
    // 工作区里的文件可能是 AI 或脚本生成的：禁止浏览器猜类型；SVG 里的脚本不允许在本站域名下执行
    reply.header('X-Content-Type-Options', 'nosniff')
    if (ext === '.svg') reply.header('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'")
    const buffer = fs.readFileSync(targetFile)
    reply.type(contentType).send(buffer)
  })
}
