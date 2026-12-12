import { autoPinyin } from './pinyin'
import type { CharLevel, QuizType } from './types'

/** 出题用的生字信息，拼音已经算好（校正过的优先）。 */
export interface QuizChar {
  char: string
  pinyin: string
  level: CharLevel
}

export interface QuizQuestion {
  type: QuizType
  char: string
  pinyin: string
  /** 听音选字的候选字，或看字选拼音的候选拼音；描红题没有候选项 */
  options: string[]
}

export const QUIZ_TYPES: Array<{ value: QuizType; label: string; hint: string }> = [
  { value: 'listen', label: '听音选字', hint: '听读音，从几个字里选出听到的那一个' },
  { value: 'pinyin', label: '看字选拼音', hint: '看字，选出正确的拼音' },
  { value: 'stroke', label: '按笔顺描红', hint: '在田字格里按笔顺写出这个字，只出要求会写的字' },
]

/** 描红时描错不超过这么多次算答对。 */
export const MAX_STROKE_MISTAKES = 2

/** 连续答对这么多次，这个字会自动移出错题本。 */
export const REQUIRED_STREAK = 3

export function quizPinyin(char: string, override: string | null): string {
  return override ?? autoPinyin(char)
}

function shuffle<T>(list: readonly T[]): T[] {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/**
 * 按范围和题型生成一套题。
 *
 * @param pool 这次要考的字
 * @param distractors 用来出干扰项的字，通常是一整册的生字
 * @param types 要考的题型
 * @param count 题数，要考的字不够时有多少出多少
 */
export function buildQuestions(pool: readonly QuizChar[], distractors: readonly QuizChar[], types: QuizType[], count: number): QuizQuestion[] {
  return shuffle(pool).slice(0, count).map((item) => {
    // “只要认识”的字不考描红
    const usable = types.filter((type) => type !== 'stroke' || item.level === 'write')
    const type = usable[Math.floor(Math.random() * usable.length)] ?? 'pinyin'
    return { type, char: item.char, pinyin: item.pinyin, options: optionsFor(type, item, distractors) }
  })
}

function optionsFor(type: QuizType, target: QuizChar, distractors: readonly QuizChar[]): string[] {
  if (type === 'stroke') return []

  // 听音选字时，读音相同的字不能当干扰项，否则会有两个正确答案
  const candidates = shuffle(distractors.filter((item) => item.char !== target.char && item.pinyin !== target.pinyin))
  if (type === 'listen') {
    return shuffle([target.char, ...candidates.slice(0, 3).map((item) => item.char)])
  }

  const pinyins: string[] = []
  for (const item of candidates) {
    if (!pinyins.includes(item.pinyin)) pinyins.push(item.pinyin)
    if (pinyins.length === 3) break
  }
  return shuffle([target.pinyin, ...pinyins])
}
