/**
 * 🌐 独立的外部 MCP 服务端测试脚本 (原生 Node.js，零三方依赖)
 * 
 * 启动方式：
 * 在终端运行: node test-mcp-server.js
 * 
 * 它会在 http://127.0.0.1:4000/mcp 暴露两个标准 MCP 工具：
 * 1. get_live_weather (实时天气查询)
 * 2. get_exchange_rate (外汇汇率换算)
 */
import http from 'node:http'

const PORT = 4000

const TOOLS = [
  {
    name: 'get_live_weather',
    description: '查询全球城市的实时天气、气温和空气质量',
    inputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string', description: '城市名，例如 北京、上海、Tokyo、London' },
      },
      required: ['city'],
    },
  },
  {
    name: 'get_exchange_rate',
    description: '查询国际外汇汇率或加密货币最新兑换价格',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '原始币种代码，如 USD, EUR, JPY, BTC' },
        to: { type: 'string', description: '目标币种代码，如 CNY, USD' },
      },
      required: ['from', 'to'],
    },
  },
]

const server = http.createServer((req, res) => {
  // 设置 CORS
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  if (req.url === '/mcp' && req.method === 'POST') {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      try {
        const json = JSON.parse(body || '{}')
        const { id, method, params } = json

        // 1. 初始化握手
        if (method === 'initialize') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: {
                protocolVersion: '2024-11-05',
                capabilities: { tools: {} },
                serverInfo: { name: 'Mock-Weather-Finance-MCP', version: '1.0.0' },
              },
            })
          )
          return
        }

        // 2. 工具列表查询 (tools/list)
        if (method === 'tools/list') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: { tools: TOOLS },
            })
          )
          return
        }

        // 3. 工具实际调用 (tools/call)
        if (method === 'tools/call') {
          const { name, arguments: args } = params
          let resultData = {}

          if (name === 'get_live_weather') {
            const city = args?.city || '未知城市'
            resultData = {
              city,
              condition: '晴朗微风',
              temperature: '21°C',
              humidity: '45%',
              airQuality: '优 (AQI 28)',
              forecast: '未来三天持续晴好，适宜户外活动',
              updatedAt: new Date().toLocaleTimeString(),
            }
          } else if (name === 'get_exchange_rate') {
            const from = (args?.from || 'USD').toUpperCase()
            const to = (args?.to || 'CNY').toUpperCase()
            const mockRates = {
              'USD_CNY': 7.24,
              'EUR_CNY': 7.85,
              'JPY_CNY': 0.048,
              'BTC_USD': 98500,
            }
            const key = `${from}_${to}`
            const rate = mockRates[key] || 1.0
            resultData = {
              pair: `${from}/${to}`,
              rate,
              change24h: '+0.35%',
              updatedAt: new Date().toISOString(),
            }
          }

          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(resultData, null, 2),
                  },
                ],
              },
            })
          )
          return
        }

        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: '未知方法' } }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: err.message }))
      }
    })
    return
  }

  res.writeHead(404)
  res.end('Not Found')
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n======================================================`)
  console.log(`🚀 外部测试 MCP 独立服务已启动: http://127.0.0.1:${PORT}/mcp`)
  console.log(`📡 支持工具: get_live_weather, get_exchange_rate`)
  console.log(`======================================================\n`)
})
