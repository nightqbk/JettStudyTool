/** recognize：只要认识（识字表）；write：要求会写（写字表） */
export type CharLevel = 'recognize' | 'write'

/** 测验题型：听音选字、看字选拼音、按笔顺描红 */
export type QuizType = 'listen' | 'pinyin' | 'stroke'

export interface CharEntry {
  char: string
  level: CharLevel
  /** 家长手工校正过的拼音，未校正时为 null */
  pinyin: string | null
  /** 孩子是否已经会读这个字（界面上原来的“认识”） */
  known: boolean
  /** 孩子是否已经会写这个字 */
  written: boolean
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
  /** 这一册里孩子已经会读的字数 */
  knownCount: number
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
  /** 孩子是否已经会读这个字（界面上原来的“认识”） */
  known: boolean
  /** 孩子是否已经会写这个字 */
  written: boolean
  /** 是否在当前孩子的错题本里 */
  inWrongBook: boolean
  /** 连续答对的次数，答满 3 次自动移出错题本 */
  correctStreak: number
  /** 在字卡上学习过几次（每次停留满 3 秒记一次） */
  studyCount: number
  /** 最近一次学习的开始时间（ISO 格式），还没学过时为 null */
  lastStudiedAt: string | null
}

/** 一条学习记录：什么时候开始看这个字，看了多久 */
export interface StudyLog {
  char: string
  studiedAt: string
  seconds: number
}

/** 任务执行记录里，每个字的停留情况 */
export interface TaskRunChar {
  char: string
  level: CharLevel
  seconds: number
  studyCount: number
}

/** 一次限时任务的执行档案，供家长事后分析；与逐字学习记录 study_log 分开存 */
export interface TaskRunRecord {
  id: number
  sessionKey: string
  startedAt: string
  finishedAt: string
  targetSeconds: number
  elapsedSeconds: number
  charCount: number
  studiedCount: number
  countedCount: number
  completion: number
  /** completed=到时间自然完成；stopped=中途手动结束 */
  status: 'completed' | 'stopped'
  detail: TaskRunChar[]
}

/** 上报一次任务执行情况；sessionKey 用任务开始时间，重复上报只更新 */
export interface TaskRunInput {
  sessionKey: string
  startedAt: string
  finishedAt: string
  targetSeconds: number
  elapsedSeconds: number
  charCount: number
  studiedCount: number
  countedCount: number
  completion: number
  status: 'completed' | 'stopped'
  detail: TaskRunChar[]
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
