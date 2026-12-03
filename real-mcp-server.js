/**
 * 🌐 PinguAI 真实公网微服务 MCP Server (Model Context Protocol)
 * 
 * 接入 3 个真实且免 Key 的全球开放 API：
 * 1. wttr.in：全球真实气象与气温查询
 * 2. ExchangeRate-API：全球真实外汇实时汇率 (USD/CNY/EUR/JPY 等 160+ 币种)
 * 3. GitHub API：全球真实开源仓库星标与最新项目搜索
 * 
 * 启动方式：
 * node real-mcp-server.js
 */
import http from 'node:http'

const PORT = 4000

const TOOLS = [
  {
    name: 'real_live_weather',
    description: '查询全球各大城市的真实实时天气、温度、湿度及近 3 日天气预报（直连全球气象卫星数据）',
    inputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string', description: '城市名（支持中文或拼音/英文，例如 "北京"、"上海"、"Tokyo"、"New York"）' },
      },
      required: ['city'],
    },
  },
  {
    name: 'real_forex_rate',
    description: '查询全球法币（美元、人民币、欧元、日元、英镑、港币等）的真实实时银行间外汇牌价与换算',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '源货币代号（大写三字码，如 USD, EUR, JPY, GBP, HKD）' },
        to: { type: 'string', description: '目标货币代号（大写三字码，如 CNY, USD, EUR）' },
        amount: { type: 'number', description: '兑换金额（默认 1）' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'real_github_search',
    description: '在 GitHub 上实时检索真实开源项目，获取最新星标数 (Stars)、仓库描述、主要语言与仓库地址',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词，例如 "deepseek", "mcp-server", "react-agent"' },
        limit: { type: 'number', description: '返回结果数量（默认 5，最大 10）' },
      },
      required: ['query'],
    },
  },
]

const server = http.createServer((req, res) => {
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
    req.on('end', async () => {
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
                serverInfo: { name: 'PinguAI-Real-OpenAPI-MCP', version: '2.0.0' },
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

          // 真实天气查询
          if (name === 'real_live_weather') {
            const city = args?.city || 'Beijing'
            try {
              const fetchRes = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, {
                headers: { 'User-Agent': 'curl/7.88.1' },
              })
              if (!fetchRes.ok) throw new Error(`天气源服务响应 HTTP ${fetchRes.status}`)
              const weatherJson = await fetchRes.json()
              const current = weatherJson.current_condition?.[0] || {}
              const area = weatherJson.nearest_area?.[0] || {}

              resultData = {
                city,
                region: area.areaName?.[0]?.value || city,
                country: area.country?.[0]?.value,
                temp_C: `${current.temp_C}°C`,
                temp_F: `${current.temp_F}°F`,
                feelsLike_C: `${current.FeelsLikeC}°C`,
                weatherDesc: current.weatherDesc?.[0]?.value,
                humidity: `${current.humidity}%`,
                windSpeed: `${current.windspeedKmph} km/h`,
                uvIndex: current.uvIndex,
                source: 'wttr.in 实时气象卫星',
                updatedAt: current.localObsDateTime,
              }
            } catch (err) {
              resultData = { city, error: `实时气象查询失败: ${err.message}` }
            }
          }

          // 真实外汇汇率换算
          else if (name === 'real_forex_rate') {
            const from = (args?.from || 'USD').toUpperCase()
            const to = (args?.to || 'CNY').toUpperCase()
            const amount = typeof args?.amount === 'number' ? args.amount : 1
            try {
              const fetchRes = await fetch(`https://open.er-api.com/v6/latest/${from}`)
              if (!fetchRes.ok) throw new Error(`汇率源服务响应 HTTP ${fetchRes.status}`)
              const forexJson = await fetchRes.json()
              const rates = forexJson.rates || {}
              const rate = rates[to]

              if (rate === undefined) {
                resultData = { error: `未找到币种代码 [${to}] 的最新牌价` }
              } else {
                resultData = {
                  pair: `${from}/${to}`,
                  baseAmount: amount,
                  unitRate: rate,
                  convertedAmount: Number((amount * rate).toFixed(4)),
                  lastUpdatedUtc: forexJson.time_last_update_utc,
                  source: 'ExchangeRate-API 国际银行间牌价',
                }
              }
            } catch (err) {
              resultData = { error: `实时汇率查询失败: ${err.message}` }
            }
          }

          // 真实 GitHub 搜索
          else if (name === 'real_github_search') {
            const query = args?.query || 'deepseek'
            const limit = Math.min(Number(args?.limit) || 5, 10)
            try {
              const fetchRes = await fetch(
                `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${limit}`,
                {
                  headers: {
                    'User-Agent': 'PinguAI-Agent-Client',
                    Accept: 'application/vnd.github+json',
                  },
                }
              )
              if (!fetchRes.ok) throw new Error(`GitHub API 响应 HTTP ${fetchRes.status}`)
              const ghJson = await fetchRes.json()
              const items = (ghJson.items || []).map((item) => ({
                full_name: item.full_name,
                stars: item.stargazers_count,
                forks: item.forks_count,
                language: item.language,
                description: item.description,
                url: item.html_url,
                updated_at: item.updated_at,
              }))

              resultData = {
                query,
                totalCount: ghJson.total_count,
                returned: items.length,
                repositories: items,
                source: 'GitHub 官方实时 API',
              }
            } catch (err) {
              resultData = { query, error: `GitHub 实时检索失败: ${err.message}` }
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
  console.log(`\n=================================================================`)
  console.log(`🚀 PinguAI 真实公网微服务 MCP Server 已就绪: http://127.0.0.1:${PORT}/mcp`)
  console.log(`📡 提供 3 项真实生产级能力:`)
  console.log(`   1. real_live_weather  (全球真实实时天气/卫星气象)`)
  console.log(`   2. real_forex_rate    (全球真实银行间实时外汇牌价)`)
  console.log(`   3. real_github_search (GitHub 官方实时开源仓库检索)`)
  console.log(`=================================================================\n`)
})
