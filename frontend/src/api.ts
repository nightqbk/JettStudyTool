import type {
  AnswerResult,
  AppMeta,
  BookDetail,
  BookSummary,
  CharDetail,
  CharStatus,
  Learner,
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

export function setCharStatus(learnerId: number, char: string, status: CharStatus): Promise<void> {
  return request(`/api/learners/${learnerId}/chars/${encodeURIComponent(char)}`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  })
}

/** 记一次学习：这个字的学习次数加一，返回新的次数。 */
export function recordStudy(learnerId: number, char: string): Promise<{ char: string; studyCount: number }> {
  return request(`/api/learners/${learnerId}/study`, { method: 'POST', body: JSON.stringify({ char }) })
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
