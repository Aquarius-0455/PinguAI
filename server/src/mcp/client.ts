import { tool, type CoreTool } from 'ai'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const MCP_CONFIG_PATH = path.resolve(__dirname, '../../config/mcp-servers.json')

export interface ExternalMcpServer {
  id: string
  name: string
  url: string // HTTP 或 SSE 端点
  headers?: Record<string, string>
  enabled: boolean
}

/**
 * 读取已配置的外部 MCP 服务器列表
 */
export function loadMcpConfig(): ExternalMcpServer[] {
  if (!fs.existsSync(MCP_CONFIG_PATH)) {
    const defaultConf = {
      servers: [
        // 示例：开发者可配置任何第三方微服务的 MCP 端点
        // {
        //   id: 'sample-mcp',
        //   name: '示例外部MCP插件',
        //   url: 'http://localhost:4000/mcp',
        //   enabled: false
        // }
      ],
    }
    const dir = path.dirname(MCP_CONFIG_PATH)
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(MCP_CONFIG_PATH, JSON.stringify(defaultConf, null, 2), 'utf-8')
    return []
  }

  try {
    const raw = fs.readFileSync(MCP_CONFIG_PATH, 'utf-8')
    const parsed = JSON.parse(raw)
    return (parsed.servers || []).filter((s: ExternalMcpServer) => s.enabled)
  } catch {
    return []
  }
}

/**
 * 远程消费外部 MCP 服务：动态拉取其 tools/list 并包装为 AI SDK 可调用的工具字典
 */
export async function loadExternalMcpTools(): Promise<Record<string, CoreTool>> {
  const servers = loadMcpConfig()
  const mcpTools: Record<string, CoreTool> = {}

  for (const server of servers) {
    try {
      const resp = await fetch(server.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(server.headers || {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: `list_${Date.now()}`,
          method: 'tools/list',
          params: {},
        }),
      })

      if (!resp.ok) continue
      const data = (await resp.json()) as any
      const toolsList = data?.result?.tools || []

      for (const t of toolsList) {
        const toolKey = `mcp_${server.id}_${t.name}`
        
        mcpTools[toolKey] = tool({
          description: `[MCP: ${server.name}] ${t.description || t.name}`,
          parameters: z.record(z.any()).describe('MCP 动态参数对象'),
          execute: async (args: Record<string, any>) => {
            try {
              const callResp = await fetch(server.url, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(server.headers || {}),
                },
                body: JSON.stringify({
                  jsonrpc: '2.0',
                  id: `call_${Date.now()}`,
                  method: 'tools/call',
                  params: {
                    name: t.name,
                    arguments: args,
                  },
                }),
              })

              const callResult = (await callResp.json()) as any
              if (callResult.error) {
                return { success: false, error: callResult.error.message || 'MCP 执行错误' }
              }
              return { success: true, result: callResult?.result?.content || callResult?.result }
            } catch (err: any) {
              return { success: false, error: `调用远程 MCP [${server.name}] 失败: ${err.message}` }
            }
          },
        })
      }
    } catch (e: any) {
      console.warn(`[MCP Client] 连接外部服务 ${server.name} (${server.url}) 失败:`, e.message)
    }
  }

  return mcpTools
}
