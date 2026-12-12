import { computed, reactive, readonly } from 'vue'
import {
  addWrong,
  fetchBook,
  fetchBooks,
  fetchChar,
  fetchLearners,
  fetchWrongBook,
  recordAnswer,
  recordStudy as recordStudyRequest,
  removeWrong,
  setCharMark,
} from './api'
import type { AnswerResult, BookDetail, BookSummary, CharDetail, Learner } from './types'

const LEARNER_KEY = 'jett.learnerId'
const BOOK_KEY = 'jett.bookId'

/**
 * 字详情缓存：按“孩子 + 字”区分，翻页时命中就不用再请求接口。
 * 最多保留 60 个字，按最近使用顺序淘汰，避免长时间学习后缓存无限增长。
 */
const DETAIL_CACHE_LIMIT = 60
const detailCache = new Map<string, CharDetail>()
const detailPending = new Map<string, Promise<CharDetail>>()

function detailKey(learnerId: number, char: string): string {
  return `${learnerId}:${char}`
}

function touchDetail(key: string, detail?: CharDetail): void {
  const value = detail ?? detailCache.get(key)
  if (!value) return
  detailCache.delete(key)
  detailCache.set(key, value)
  while (detailCache.size > DETAIL_CACHE_LIMIT) {
    const oldest = detailCache.keys().next().value
    if (oldest === undefined) break
    detailCache.delete(oldest)
  }
}

/** 本地改动之后同步缓存，避免翻回刚才的字时显示预读时的旧状态。 */
function updateCachedDetail(learnerId: number, char: string, patch: Partial<CharDetail>): void {
  const key = detailKey(learnerId, char)
  const cached = detailCache.get(key)
  if (cached) touchDetail(key, { ...cached, ...patch })
}

function clearDetailCache(): void {
  // 正在请求中的 Promise 不取消，只是不再当作缓存使用
  detailCache.clear()
}

interface State {
  ready: boolean
  error: string
  learners: Learner[]
  learnerId: number | null
  books: BookSummary[]
  bookId: string | null
  book: BookDetail | null
  /** 当前孩子错题本里的字 */
  wrongChars: string[]
}

const state = reactive<State>({
  ready: false,
  error: '',
  learners: [],
  learnerId: null,
  books: [],
  bookId: null,
  book: null,
  wrongChars: [],
})

const learner = computed(() => state.learners.find((item) => item.id === state.learnerId) ?? null)

function loadLearnerId(): number | null {
  const saved = Number(localStorage.getItem(LEARNER_KEY))
  return Number.isInteger(saved) && saved > 0 ? saved : null
}

async function loadLearnerData(id: number): Promise<void> {
  // 切换孩子或重新导入教材会重新走这里，旧孩子的数据不能再命中缓存
  clearDetailCache()
  state.learnerId = id
  localStorage.setItem(LEARNER_KEY, String(id))
  const [books, wrong] = await Promise.all([fetchBooks(id), fetchWrongBook(id)])
  // 切换孩子时，晚返回的旧数据不能覆盖新数据
  if (state.learnerId !== id) return
  state.books = books
  state.wrongChars = wrong.map((entry) => entry.char)
  const savedBook = localStorage.getItem(BOOK_KEY)
  const bookId = state.books.some((item) => item.id === savedBook) ? savedBook! : state.books[0]?.id ?? null
  state.bookId = bookId
  if (bookId === null) {
    state.book = null
  } else {
    localStorage.setItem(BOOK_KEY, bookId)
    const book = await fetchBook(bookId, id)
    if (state.learnerId === id) state.book = book
  }
}

async function load(): Promise<void> {
  state.error = ''
  try {
    state.learners = await fetchLearners()
    if (state.learners.length === 0) {
      state.learnerId = null
      state.books = []
      state.book = null
      state.wrongChars = []
      state.ready = true
      return
    }
    const savedLearner = loadLearnerId()
    const learnerId = state.learners.some((item) => item.id === savedLearner) ? savedLearner! : state.learners[0].id
    await loadLearnerData(learnerId)
    state.ready = true
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
}

async function selectLearner(id: number): Promise<void> {
  await loadLearnerData(id)
}

async function selectBook(id: string): Promise<void> {
  if (state.learnerId === null || id === state.bookId) return
  state.bookId = id
  localStorage.setItem(BOOK_KEY, id)
  state.book = await fetchBook(id, state.learnerId)
}

async function reloadBook(): Promise<void> {
  if (state.learnerId === null || state.bookId === null) return
  state.books = await fetchBooks(state.learnerId)
  state.book = await fetchBook(state.bookId, state.learnerId)
}

/** 同步取已经缓存的字详情；翻页时命中就不进入加载态。 */
function peekDetail(char: string): CharDetail | null {
  if (state.learnerId === null) return null
  const key = detailKey(state.learnerId, char)
  const cached = detailCache.get(key)
  if (!cached) return null
  touchDetail(key, cached)
  return cached
}

async function loadDetail(char: string): Promise<CharDetail> {
  if (state.learnerId === null) throw new Error('请先选择一个孩子')
  const learnerId = state.learnerId
  const key = detailKey(learnerId, char)
  const cached = detailCache.get(key)
  if (cached) {
    touchDetail(key, cached)
    return cached
  }
  const running = detailPending.get(key)
  if (running) return running
  const task = fetchChar(learnerId, char)
    .then((detail) => {
      touchDetail(key, detail)
      return detail
    })
    .finally(() => {
      detailPending.delete(key)
    })
  detailPending.set(key, task)
  return task
}

/** 后台预读一个字；已经有缓存或正在请求时直接跳过，失败也不影响界面。 */
function prefetchDetail(char: string): void {
  if (!char || state.learnerId === null) return
  const key = detailKey(state.learnerId, char)
  if (detailCache.has(key) || detailPending.has(key)) return
  void loadDetail(char).catch(() => {})
}

/** 标记会读/会写或取消，并刷新课本里各个字的标记和会读字数。 */
async function setMark(
  learnerId: number,
  char: string,
  mark: { known?: boolean; written?: boolean },
): Promise<{ known: boolean; written: boolean }> {
  const result = await setCharMark(learnerId, char, mark)
  await reloadBook()
  updateCachedDetail(learnerId, char, result)
  return result
}

/** 把“是否在错题本里”同步到全局列表，生字条和字卡据此显示标记。 */
function syncWrong(result: AnswerResult): AnswerResult {
  const index = state.wrongChars.indexOf(result.char)
  if (result.inWrongBook && index === -1) state.wrongChars.push(result.char)
  if (!result.inWrongBook && index !== -1) state.wrongChars.splice(index, 1)
  return result
}

async function setWrong(learnerId: number, char: string, inWrongBook: boolean): Promise<AnswerResult> {
  const result = inWrongBook ? await addWrong(learnerId, char) : await removeWrong(learnerId, char)
  updateCachedDetail(learnerId, char, { inWrongBook: result.inWrongBook, correctStreak: result.correctStreak })
  return syncWrong(result)
}

async function answer(learnerId: number, char: string, correct: boolean): Promise<AnswerResult> {
  const result = await recordAnswer(learnerId, char, correct)
  updateCachedDetail(learnerId, char, { inWrongBook: result.inWrongBook, correctStreak: result.correctStreak })
  return syncWrong(result)
}

export interface StudyResult {
  char: string
  studyCount: number
  lastStudiedAt: string
}

/** 记一次学习（或补记这次学习的时长），返回这个字的学习次数。 */
async function recordStudy(
  learnerId: number,
  char: string,
  startedAt: string,
  seconds: number,
  keepalive = false,
): Promise<StudyResult> {
  const result = await recordStudyRequest(learnerId, char, startedAt, seconds, keepalive)
  updateCachedDetail(learnerId, char, { studyCount: result.studyCount, lastStudiedAt: result.lastStudiedAt })
  return result
}

/** 用字卡上发生的改动刷新课本和缓存里这个字对应的条目。 */
function patchChar(detail: CharDetail): void {
  if (state.learnerId !== null) updateCachedDetail(state.learnerId, detail.char, detail)
  if (!state.book) return
  const patch = (entries: BookDetail['allChars']) => {
    const entry = entries.find((item) => item.char === detail.char)
    if (entry) {
      entry.pinyin = detail.pinyin
      entry.known = detail.known
      entry.written = detail.written
    }
  }
  patch(state.book.allChars)
  state.book.units.forEach((unit) => unit.lessons.forEach((lesson) => patch(lesson.chars)))
}

export const store = readonly(state)
export const storeActions = {
  load,
  selectLearner,
  selectBook,
  reloadBook,
  loadDetail,
  peekDetail,
  prefetchDetail,
  setMark,
  patchChar,
  setWrong,
  answer,
  recordStudy,
}
export const currentLearner = learner
