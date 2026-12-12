import type {
  AnswerResult,
  AppMeta,
  BookDetail,
  BookSummary,
  CharDetail,
  Learner,
  StudyLog,
  TaskRunInput,
  TaskRunRecord,
  TextbookStats,
  WrongEntry,
} from './types'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!response.ok) {
    let message = `请求失败（${response.status}）`
    try {
      const body = await response.json()
      if (body?.message) message = body.message
    } catch {
      // 响应不是 JSON 时使用默认提示
    }
    throw new Error(message)
  }
  return (await response.json()) as T
}

export function fetchMeta(): Promise<AppMeta> {
  return request<AppMeta>('/api/meta')
}

export function fetchLearners(): Promise<Learner[]> {
  return request<Learner[]>('/api/learners')
}

export function addLearner(name: string): Promise<Learner> {
  return request<Learner>('/api/learners', { method: 'POST', body: JSON.stringify({ name }) })
}

export function fetchBooks(learnerId: number): Promise<BookSummary[]> {
  return request<BookSummary[]>(`/api/books?learnerId=${learnerId}`)
}

export function fetchBook(bookId: string, learnerId: number): Promise<BookDetail> {
  return request<BookDetail>(`/api/books/${encodeURIComponent(bookId)}?learnerId=${learnerId}`)
}

export function fetchChar(learnerId: number, char: string): Promise<CharDetail> {
  return request<CharDetail>(`/api/chars/${encodeURIComponent(char)}?learnerId=${learnerId}`)
}

export function saveChar(
  char: string,
  data: { pinyin: string | null; sentences: string[]; words: string[] },
): Promise<Pick<CharDetail, 'char' | 'pinyin' | 'sentences' | 'words'>> {
  return request(`/api/chars/${encodeURIComponent(char)}`, { method: 'PUT', body: JSON.stringify(data) })
}

/** 标记孩子是否会读、是否会写这个字；两项可以单独提交，互不联动。 */
export function setCharMark(
  learnerId: number,
  char: string,
  mark: { known?: boolean; written?: boolean },
): Promise<{ known: boolean; written: boolean }> {
  return request(`/api/learners/${learnerId}/chars/${encodeURIComponent(char)}`, {
    method: 'PUT',
    body: JSON.stringify(mark),
  })
}

/**
 * 记一次学习：从 startedAt 这个时刻开始在字卡上停留了 seconds 秒，返回这个字的学习次数。
 * 同一次学习（同一个字、同一个开始时间）重复提交时只更新时长，不会多记一次。
 * keepalive 用于页面正在关闭时的最后一次提交。
 */
export function recordStudy(
  learnerId: number,
  char: string,
  startedAt: string,
  seconds: number,
  keepalive = false,
): Promise<{ char: string; studyCount: number; lastStudiedAt: string }> {
  return request(`/api/learners/${learnerId}/study`, {
    method: 'PUT',
    keepalive,
    body: JSON.stringify({ char, startedAt, seconds }),
  })
}

/** 某个孩子最近的学习记录，新的在前。 */
export function fetchStudyLogs(learnerId: number): Promise<StudyLog[]> {
  return request<StudyLog[]>(`/api/learners/${learnerId}/study-logs`)
}

/** 上报一次任务执行情况；sessionKey 用开始时间，重复上报只更新不会多记。 */
export function saveTaskRun(learnerId: number, run: TaskRunInput): Promise<{ ok: boolean; sessionKey: string }> {
  return request(`/api/learners/${learnerId}/task-runs`, {
    method: 'PUT',
    body: JSON.stringify(run),
  })
}

/** 某个孩子最近的任务执行记录，新的在前。 */
export function fetchTaskRuns(learnerId: number): Promise<TaskRunRecord[]> {
  return request<TaskRunRecord[]>(`/api/learners/${learnerId}/task-runs`)
}

export function fetchWrongBook(learnerId: number): Promise<WrongEntry[]> {
  return request<WrongEntry[]>(`/api/wrongbook?learnerId=${learnerId}`)
}

/** 手动把一个字加入错题本；这个字如果在错题本里，连续答对的次数会清零。 */
export function addWrong(learnerId: number, char: string): Promise<AnswerResult> {
  return request(`/api/learners/${learnerId}/wrongbook/${encodeURIComponent(char)}`, { method: 'PUT' })
}

export function removeWrong(learnerId: number, char: string): Promise<AnswerResult> {
  return request(`/api/learners/${learnerId}/wrongbook/${encodeURIComponent(char)}`, { method: 'DELETE' })
}

/** 记录一次答题结果：答错会进错题本，连续答对 3 次会移出。 */
export function recordAnswer(learnerId: number, char: string, correct: boolean): Promise<AnswerResult> {
  return request(`/api/learners/${learnerId}/answers`, { method: 'POST', body: JSON.stringify({ char, correct }) })
}

/** 按 data/characters.json 重新导入课本和生字。 */
export function importTextbook(): Promise<TextbookStats> {
  return request<TextbookStats>('/api/textbook/import', { method: 'POST' })
}
