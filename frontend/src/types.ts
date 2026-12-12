/** recognize：只要认识（识字表）；write：要求会写（写字表） */
export type CharLevel = 'recognize' | 'write'

export type CharStatus = 'new' | 'learning' | 'learned'

/** 测验题型：听音选字、看字选拼音、按笔顺描红 */
export type QuizType = 'listen' | 'pinyin' | 'stroke'

export interface CharEntry {
  char: string
  level: CharLevel
  /** 家长手工校正过的拼音，未校正时为 null */
  pinyin: string | null
  status: CharStatus
}

export interface Lesson {
  id: string
  title: string
  chars: CharEntry[]
}

export interface Unit {
  title: string
  lessons: Lesson[]
}

export interface BookSummary {
  id: string
  title: string
  charCount: number
  writeCount: number
  learnedCount: number
}

export interface BookDetail {
  id: string
  title: string
  units: Unit[]
  /** 整册去重后的生字，顺序与课本一致 */
  allChars: CharEntry[]
}

export interface CharDetail {
  char: string
  pinyin: string | null
  sentences: string[]
  /** 含这个字的词语 */
  words: string[]
  status: CharStatus
  /** 是否在当前孩子的错题本里 */
  inWrongBook: boolean
  /** 连续答对的次数，答满 3 次自动移出错题本 */
  correctStreak: number
  /** 在字卡上学习过几次（每次停留满 3 秒记一次） */
  studyCount: number
}

export interface WrongLesson {
  bookTitle: string
  lessonTitle: string
}

export interface WrongEntry {
  char: string
  pinyin: string | null
  /** 测验里答错的次数，手动加入时为 0 */
  wrongCount: number
  correctStreak: number
  /** 最近一次答错或手动加入的时间 */
  lastWrongAt: string
  status: CharStatus
  level: CharLevel
  /** 这个字出现在哪些课里 */
  lessons: WrongLesson[]
}

export interface AnswerResult {
  char: string
  inWrongBook: boolean
  correctStreak: number
}

export interface Learner {
  id: number
  name: string
}

export interface TextbookStats {
  bookCount: number
  lessonCount: number
  charCount: number
  writeCount: number
}

export interface AppMeta {
  /** 生字表是否已经对照纸质课本核对过 */
  verified: boolean
  /** data/characters.json 在上次导入之后有没有改动过 */
  sourceChanged: boolean
  bookCount: number
  charCount: number
  writeCount: number
}
