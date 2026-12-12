import type { DeepReadonly } from 'vue'
import type { BookDetail, CharEntry } from './types'

/** 表示“整册全部生字”的学习范围 */
export const ALL_SCOPE = 'all'

/** 按单元学习时，范围写成“unit:单元序号” */
const UNIT_PREFIX = 'unit:'

export interface ScopeOption {
  value: string
  /** 下拉框里显示的名字 */
  label: string
  /** 页面标题里显示的名字 */
  title: string
  count: number
}

/**
 * 把几课的生字合成一份：同一个字只保留一次，顺序按第一次出现的先后，
 * “要求会写”优先于“只要认识”。
 */
export function mergeChars(groups: readonly (readonly CharEntry[])[]): CharEntry[] {
  const result: CharEntry[] = []
  const index = new Map<string, number>()
  for (const group of groups) {
    for (const entry of group) {
      const found = index.get(entry.char)
      if (found === undefined) {
        index.set(entry.char, result.length)
        result.push(entry)
      } else if (entry.level === 'write' && result[found].level !== 'write') {
        result[found] = entry
      }
    }
  }
  return result
}

/** 学习范围的下拉选项：整册、每个单元（整个单元）和每一课，顺序与课本一致。 */
export function scopeOptions(book: DeepReadonly<BookDetail>): ScopeOption[] {
  const options: ScopeOption[] = [{ value: ALL_SCOPE, label: '整册全部生字', title: '全部生字', count: book.allChars.length }]
  book.units.forEach((unit, index) => {
    options.push({
      value: `${UNIT_PREFIX}${index}`,
      label: `${unit.title}（整个单元）`,
      title: unit.title,
      count: mergeChars(unit.lessons.map((lesson) => lesson.chars)).length,
    })
    for (const lesson of unit.lessons) {
      options.push({ value: lesson.id, label: `　${lesson.title}`, title: lesson.title, count: lesson.chars.length })
    }
  })
  return options
}

/** 某个学习范围里的生字。 */
export function scopeChars(book: DeepReadonly<BookDetail>, scope: string): readonly CharEntry[] {
  if (scope === ALL_SCOPE) return book.allChars
  if (scope.startsWith(UNIT_PREFIX)) {
    const unit = book.units[Number(scope.slice(UNIT_PREFIX.length))]
    return unit ? mergeChars(unit.lessons.map((lesson) => lesson.chars)) : []
  }
  for (const unit of book.units) {
    for (const lesson of unit.lessons) {
      if (lesson.id === scope) return lesson.chars
    }
  }
  return []
}

/**
 * 多个学习范围合在一起的字，用于字库页的多选范围。
 * 空选集返回空列表；包含“整册”时直接返回整册；其余情况把各范围的字去重合并（会写优先）。
 */
export function scopeCharsMulti(book: DeepReadonly<BookDetail>, scopes: readonly string[]): readonly CharEntry[] {
  if (scopes.length === 0) return []
  if (scopes.includes(ALL_SCOPE)) return book.allChars
  return mergeChars(scopes.map((scope) => scopeChars(book, scope)))
}

/** 这个字第一次出现在哪一课，找不到时为 null。 */
export function lessonOf(book: DeepReadonly<BookDetail>, char: string): string | null {
  for (const unit of book.units) {
    for (const lesson of unit.lessons) {
      if (lesson.chars.some((item) => item.char === char)) return lesson.id
    }
  }
  return null
}

/**
 * 这个字出现在课本的哪些课，每项是“单元 · 课文”。同一个字在同一课的识字表和写字表里各出现一次，只算一课。
 */
export function placesOf(book: DeepReadonly<BookDetail>, char: string): string[] {
  const result: string[] = []
  for (const unit of book.units) {
    for (const lesson of unit.lessons) {
      if (lesson.chars.some((item) => item.char === char)) result.push(`${unit.title} · ${lesson.title}`)
    }
  }
  return result
}

/** 把一个范围内的生字随机打乱顺序。 */
export function shuffle<T>(items: readonly T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
