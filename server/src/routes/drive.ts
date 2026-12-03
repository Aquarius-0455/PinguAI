import fs from 'node:fs'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { userWorkspaceDir } from '../soul/paths.js'

export async function registerDriveRoutes(fastify: FastifyInstance): Promise<void> {
  // 列出工作区文件
  fastify.get('/api/drive/files', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const query = req.query as { path?: string }
    const root = userWorkspaceDir(userId)
    if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true })

    const relPath = query.path || ''
    const targetDir = path.resolve(root, relPath)
    if (!targetDir.startsWith(root) || !fs.existsSync(targetDir)) {
      return { data: [] }
    }

    const dirents = fs.readdirSync(targetDir, { withFileTypes: true })
    const items = dirents
      .map((d) => {
        const full = path.join(targetDir, d.name)
        const stat = fs.statSync(full)
        return {
          name: d.name,
          path: path.relative(root, full).replace(/\\/g, '/'),
          isDirectory: d.isDirectory(),
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        }
      })
      .sort((a, b) => {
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

    const root = userWorkspaceDir(userId)
    const targetFile = path.resolve(root, query.path)
    if (!targetFile.startsWith(root) || !fs.existsSync(targetFile)) {
      return reply.code(404).send({ error: '文件不存在' })
    }

    const content = fs.readFileSync(targetFile, 'utf-8')
    return { data: { path: query.path, content } }
  })

  // 写入/保存文件
  fastify.post('/api/drive/write', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const { path: relPath, content } = body
    if (!relPath) return reply.code(400).send({ error: 'path 必填' })

    const root = userWorkspaceDir(userId)
    const targetFile = path.resolve(root, relPath)
    if (!targetFile.startsWith(root)) {
      return reply.code(403).send({ error: '非法路径' })
    }

    const parentDir = path.dirname(targetFile)
    if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true })
    fs.writeFileSync(targetFile, content || '', 'utf-8')

    return { success: true, path: relPath }
  })

  // 新建文件夹
  fastify.post('/api/drive/folders', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const body = (req.body ?? {}) as any
    const folderPath = (body.path || '').trim()
    if (!folderPath) return reply.code(400).send({ error: '文件夹路径必填' })

    const root = userWorkspaceDir(userId)
    const targetDir = path.resolve(root, folderPath)
    if (!targetDir.startsWith(root)) return reply.code(403).send({ error: '非法路径' })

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

    const root = userWorkspaceDir(userId)
    const src = path.resolve(root, from)
    const dst = path.resolve(root, to)
    if (!src.startsWith(root) || !dst.startsWith(root)) return reply.code(403).send({ error: '非法路径' })
    if (!fs.existsSync(src)) return reply.code(404).send({ error: '原文件不存在' })
    if (fs.existsSync(dst)) return reply.code(409).send({ error: '目标已存在同名文件或文件夹' })

    const dstParent = path.dirname(dst)
    if (!fs.existsSync(dstParent)) fs.mkdirSync(dstParent, { recursive: true })
    fs.renameSync(src, dst)
    return { success: true, from, to }
  })

  // 删除文件或文件夹
  fastify.delete('/api/drive/files', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const query = req.query as { path?: string }
    const relPath = (query.path || '').trim()
    if (!relPath) return reply.code(400).send({ error: 'path 参数必填' })

    const root = userWorkspaceDir(userId)
    const target = path.resolve(root, relPath)
    if (!target.startsWith(root) || target === root) return reply.code(403).send({ error: '不可删除根目录' })
    if (!fs.existsSync(target)) return reply.code(404).send({ error: '目标不存在' })

    fs.rmSync(target, { recursive: true, force: true })
    return { success: true, path: relPath }
  })

  // 上传文件/图片 (支持自定义目标目录 dir)
  fastify.post('/api/drive/upload', async (req, reply) => {
    const userId = (req as any).userId || 'default_user'
    const root = userWorkspaceDir(userId)
    const data = await req.file()
    if (!data) return reply.code(400).send({ error: '没有上传文件' })

    const targetDirRel = (req.query as any)?.dir || (data.fields?.dir as any)?.value
    let uploadDir = root
    if (targetDirRel) {
      uploadDir = path.resolve(root, targetDirRel)
      if (!uploadDir.startsWith(root)) uploadDir = root
    } else {
      const threadId = (data.fields?.threadId as any)?.value || 'common'
      uploadDir = path.join(root, 'uploads', threadId)
    }

    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true })

    const safeName = path.basename(data.filename).replace(/[^a-zA-Z0-9._-]/g, '_')
    const finalPath = path.join(uploadDir, safeName)
    const buffer = await data.toBuffer()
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

    const root = userWorkspaceDir(userId)
    const targetFile = path.resolve(root, query.path)
    if (!targetFile.startsWith(root) || !fs.existsSync(targetFile)) {
      return reply.code(404).send({ error: '文件不存在' })
    }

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
    const buffer = fs.readFileSync(targetFile)
    reply.type(contentType).send(buffer)
  })
}
