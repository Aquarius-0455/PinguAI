let handler: (() => void) | null = null

/** 执行器启动时登记：有新的排队任务时立刻扫描一次，不用等下一个两秒 */
export function setKickHandler(fn: (() => void) | null): void {
  handler = fn
}

export function kickJobRunner(): void {
  handler?.()
}
