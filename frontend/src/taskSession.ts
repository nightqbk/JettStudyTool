/**
 * 限时学习任务的会话状态。
 * 任务结果按用户要求不入库，只保存在当前浏览器里：刷新页面或误关结果页后还能恢复，
 * 但换设备就没有了。学习本身仍然照常写入 study_log（这是原有的学习记录，不是任务结果）。
 */
import { reactive, readonly } from 'vue'
import { formatDuration } from './time'

const TASK_KEY = 'jett.task'

/** 任务里每个字的统计：本次任务停留了多久、记了几次学习 */
export interface TaskCharStat {
  char: string
  seconds: number
  studyCount: number
}

export interface TaskSession {
  /** 当前任务里选中的字 */
  chars: string[]
  /** 目标秒数 */
  targetSeconds: number
  /** 前台累计的学习秒数（切到后台不计时） */
  elapsed: number
  /** 任务开始时刻（ISO） */
  startedAt: string
  /** 任务结束时刻；还没结束为 null */
  finishedAt: string | null
  status: 'running' | 'finished'
  /** 当前显示第几个字 */
  index: number
  perChar: Record<string, TaskCharStat>
}

interface TaskState {
  session: TaskSession | null
}

function read(): TaskSession | null {
  try {
    const raw = localStorage.getItem(TASK_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as TaskSession
    if (!value || !Array.isArray(value.chars) || typeof value.targetSeconds !== 'number' || !value.perChar) return null
    return value
  } catch {
    return null
  }
}

const state = reactive<TaskState>({ session: read() })

function persist(): void {
  try {
    if (state.session) localStorage.setItem(TASK_KEY, JSON.stringify(state.session))
    else localStorage.removeItem(TASK_KEY)
  } catch {
    // 隐私模式下存不了就只保留在内存里
  }
}

/** 开始一个新任务；同样用于结果页的“再来一轮”。 */
function start(chars: string[], targetSeconds: number): TaskSession {
  const perChar: Record<string, TaskCharStat> = {}
  for (const char of chars) perChar[char] = { char, seconds: 0, studyCount: 0 }
  const session: TaskSession = {
    chars: [...chars],
    targetSeconds,
    elapsed: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    status: 'running',
    index: 0,
    perChar,
  }
  state.session = session
  persist()
  return session
}

/** 结束任务，锁定结果；重复调用不会改写结束时间。 */
function finish(): void {
  const session = state.session
  if (!session || session.status !== 'running') return
  session.finishedAt = new Date().toISOString()
  session.status = 'finished'
  persist()
}

function discard(): void {
  state.session = null
  persist()
}

/** 累计当前字在本次任务里的停留时长，满 3 秒时记一次学习。 */
function noteChar(char: string, seconds: number, counted: boolean): void {
  const session = state.session
  if (!session) return
  const stat = session.perChar[char] ?? (session.perChar[char] = { char, seconds: 0, studyCount: 0 })
  stat.seconds = seconds
  if (counted) stat.studyCount = Math.max(1, stat.studyCount)
  persist()
}

/** 设置任务已用时长，并把秒数写进本地会话。 */
function noteElapsed(seconds: number): void {
  const session = state.session
  if (!session) return
  session.elapsed = seconds
  persist()
}

function setIndex(index: number): void {
  const session = state.session
  if (!session) return
  session.index = index
  persist()
}

/** 任务的静态摘要，供结果页和导航显示。 */
function describe(session: TaskSession): string {
  return `${session.chars.length} 个字 · ${formatDuration(session.targetSeconds)}`
}

export const taskState = readonly(state)
export const taskActions = { start, finish, discard, noteChar, noteElapsed, setIndex, persist, describe }
