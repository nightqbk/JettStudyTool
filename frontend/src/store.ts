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
  setCharKnown,
} from './api'
import type { AnswerResult, BookDetail, BookSummary, CharDetail, Learner } from './types'

const LEARNER_KEY = 'jett.learnerId'
const BOOK_KEY = 'jett.bookId'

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

async function loadDetail(char: string): Promise<CharDetail> {
  if (state.learnerId === null) throw new Error('请先选择一个孩子')
  return fetchChar(state.learnerId, char)
}

/** 标记“认识”或取消，并刷新课本里各个字的认识标记和已认识的字数。 */
async function setKnown(learnerId: number, char: string, known: boolean): Promise<void> {
  await setCharKnown(learnerId, char, known)
  await reloadBook()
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
  return syncWrong(result)
}

async function answer(learnerId: number, char: string, correct: boolean): Promise<AnswerResult> {
  return syncWrong(await recordAnswer(learnerId, char, correct))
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
  return recordStudyRequest(learnerId, char, startedAt, seconds, keepalive)
}

/** 用字卡上发生的改动刷新课本里这个字对应的条目。 */
function patchChar(detail: CharDetail): void {
  if (!state.book) return
  const patch = (entries: BookDetail['allChars']) => {
    const entry = entries.find((item) => item.char === detail.char)
    if (entry) {
      entry.pinyin = detail.pinyin
      entry.known = detail.known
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
  setKnown,
  patchChar,
  setWrong,
  answer,
  recordStudy,
}
export const currentLearner = learner
