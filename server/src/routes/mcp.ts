import type { FastifyInstance } from 'fastify'
import { getRegisteredTools } from '../tools/index.js'

/**
 * PinguAI 标准 MCP Server (Model Context Protocol) 路由
 * 
 * 作用：将 PinguAI 的自身能力（文件管理、沙箱代码执行、长期记忆、技能查阅、安全 CLI）
 * 反哺暴露给外部宿主（如 Cursor、Claude Desktop、VS Code MCP 插件等）。
 * 
 * 外部客户端接入方式：
 * 命令行: claude mcp add --transport http pinguai http://localhost:3001/mcp
 */
export async function registerMcpRoutes(fastify: FastifyInstance): Promise<void> {
  // 1. Streamable HTTP JSON-RPC 端点
  fastify.post('/mcp', async (req, reply) => {
    const body = (req.body || {}) as any
    const { id, method, params } = body

    // 握手初始化
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'PinguAI-Agent-Engine',
            version: '1.0.0',
          },
        },
      }
    }

    if (method === 'notifications/initialized') {
      return reply.code(200).send({ jsonrpc: '2.0', result: {} })
    }

    const defaultTools = getRegisteredTools({
      userId: 'mcp_guest',
      threadId: 'mcp_session',
    })

    // 列出所有可用工具 (tools/list)
    if (method === 'tools/list') {
      const tools = Object.entries(defaultTools).map(([name, toolDef]: [string, any]) => ({
        name,
        description: toolDef.description || name,
        inputSchema: {
          type: 'object',
          properties: {},
        },
      }))

      return {
        jsonrpc: '2.0',
        id,
        result: { tools },
      }
    }

    // 调用工具 (tools/call)
    if (method === 'tools/call') {
      const toolName = params?.name
      const args = params?.arguments || {}
      const targetTool = (defaultTools as any)[toolName]

      if (!targetTool) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `工具未找到: ${toolName}`,
          },
        }
      }

      try {
        const executeResult = await targetTool.execute(args)
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: typeof executeResult === 'string' ? executeResult : JSON.stringify(executeResult, null, 2),
              },
            ],
          },
        }
      } catch (err: any) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `执行异常: ${err.message}` }],
          },
        }
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `不支持的方法: ${method}` },
    }
  })

  // 2. SSE 端点 (为支持 SSE 传输的 MCP 客户端提供支持)
  fastify.get('/mcp/sse', async (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })

    reply.raw.write(`event: endpoint\ndata: /mcp\n\n`)

    req.raw.on('close', () => {
      reply.raw.end()
    })
  })
}
