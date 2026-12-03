/**
 * 交给脚本和外部命令的环境变量：只放行运行所必需的几项。
 * 不能把 process.env 整个传下去，里面有 DATABASE_URL、各类 API Key 等服务自己的机密。
 */
const PASS_THROUGH = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ']

export function minimalEnv(home: string, extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of PASS_THROUGH) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return { ...env, HOME: home, PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1', ...extra }
}
