/** 可以原样展示给用户的错误（配置缺失之类）。其他错误只记日志，对用户只说"服务出错" */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserFacingError'
  }
}

/** 对用户展示的错误文案：不带上游接口的返回体、SQL、堆栈等内部信息 */
export function publicErrorMessage(err: unknown): string {
  if (err instanceof UserFacingError) return err.message
  const e = err as { name?: string; lastError?: unknown; statusCode?: number } | null
  const inner = (e?.name === 'AI_RetryError' && e.lastError ? e.lastError : e) as { name?: string; statusCode?: number } | null
  if (inner?.name === 'AI_APICallError') {
    return `模型接口调用失败${inner.statusCode ? `（HTTP ${inner.statusCode}）` : ''}，请检查模型配置，或稍后重试`
  }
  return '服务出错了，请稍后重试'
}
