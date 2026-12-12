import { pinyin } from 'pinyin-pro'

/** 自动注音，输出带声调的拼音，例如“天”→ tiān。 */
export function autoPinyin(text: string): string {
  return pinyin(text, { toneType: 'symbol' })
}

/**
 * 给词语注音，每个字的拼音用空格隔开。
 * 家长校正过读音的字（reading 不为空），在词语里也按校正后的读音显示；
 * “一”“不”的变调、轻声等仍按词语里的实际读法。
 */
export function wordPinyin(word: string, char: string, reading: string | null): string {
  const syllables = pinyin(word, { type: 'array' })
  if (reading) {
    for (let i = 0; i < word.length; i++) {
      if (word[i] === char && syllables[i]) syllables[i] = reading
    }
  }
  return syllables.join(' ')
}
