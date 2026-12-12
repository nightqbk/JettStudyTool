let cachedVoice: SpeechSynthesisVoice | null = null

function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice) return cachedVoice
  const voices = speechSynthesis.getVoices()
  // 优先选普通话女声，其次任意中文语音
  const chinese = voices.filter((voice) => voice.lang.replace('_', '-').toLowerCase().startsWith('zh'))
  cachedVoice =
    chinese.find((voice) => /xiaoxiao|huihui|ting-?ting|meijia|female/i.test(voice.name)) ??
    chinese[0] ??
    null
  return cachedVoice
}

if (typeof speechSynthesis !== 'undefined') {
  // 部分浏览器异步加载语音列表，加载完成后清空缓存
  speechSynthesis.onvoiceschanged = () => {
    cachedVoice = null
  }
}

/** 用浏览器自带的中文语音朗读文本。 */
export function speak(text: string): void {
  if (typeof speechSynthesis === 'undefined' || !text) return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'zh-CN'
  utterance.rate = 0.8
  const voice = pickVoice()
  if (voice) utterance.voice = voice
  speechSynthesis.cancel()
  speechSynthesis.speak(utterance)
}
