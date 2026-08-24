// 구조화 로거 (Audit A-12). 규칙(D-005): 자막 원문·API 키·PII 를 절대 넘기지 않는다 — 호출부 책임.
// 메시지는 안전장치로 500자 컷(실수로 큰 payload 를 넘겨도 로그 오염 방지).

type Level = 'debug' | 'info' | 'warn' | 'error'

const MAX_LEN = 500

function line(level: Level, scope: string, msg: string): string {
  const ts = new Date().toISOString()
  const flat = msg.replace(/[\r\n]+/g, ' ')
  return `${ts} [${level.toUpperCase()}] [${scope}] ${flat.length > MAX_LEN ? flat.slice(0, MAX_LEN) + '…' : flat}`
}

export const log = {
  debug(scope: string, msg: string): void {
    if (process.env['MNAI_DEBUG']) console.debug(line('debug', scope, msg))
  },
  info(scope: string, msg: string): void {
    console.log(line('info', scope, msg))
  },
  warn(scope: string, msg: string): void {
    console.warn(line('warn', scope, msg))
  },
  error(scope: string, msg: string): void {
    console.error(line('error', scope, msg))
  }
}
