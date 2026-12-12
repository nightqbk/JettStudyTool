/** 把 ISO 格式的时间转成本机时区的日期；时间不正确时返回 null。 */
function parse(iso: string): Date | null {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** 一天用“年-月-日”表示（本机时区），同一天的记录用这个分组 */
export function dayKey(iso: string): string {
  const date = parse(iso)
  return date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : iso
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** 例如“今天”“昨天”“12月10日”“2025年12月10日”（不是今年的时候带上年份）。 */
export function formatDay(iso: string, now: Date = new Date()): string {
  const date = parse(iso)
  if (!date) return ''
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86400000)
  const sameYear = date.getFullYear() === now.getFullYear()
  if (daysAgo === 0) return '今天'
  if (daysAgo === 1) return '昨天'
  const day = `${date.getMonth() + 1}月${date.getDate()}日`
  return sameYear ? day : `${date.getFullYear()}年${day}`
}

export function formatWeekday(iso: string): string {
  const date = parse(iso)
  return date ? WEEKDAYS[date.getDay()] : ''
}

/** 例如“18:44”。 */
export function formatClock(iso: string): string {
  const date = parse(iso)
  return date ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : ''
}

/** 例如“今天 18:44”“12月10日 08:05”。 */
export function formatDayTime(iso: string, now: Date = new Date()): string {
  const day = formatDay(iso, now)
  const clock = formatClock(iso)
  return day && clock ? `${day} ${clock}` : day || clock
}

/** 秒数写成时长，例如“45 秒”“6 分 20 秒”“1 小时 5 分”。 */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分${seconds % 60 ? ` ${seconds % 60} 秒` : '钟'}`
  const hours = Math.floor(minutes / 60)
  return `${hours} 小时${minutes % 60 ? ` ${minutes % 60} 分` : ''}`
}
