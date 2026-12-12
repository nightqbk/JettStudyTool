import type { CharacterJson } from 'hanzi-writer'

/**
 * 笔顺数据的内存缓存。学字页翻页前会预读相邻的字，田字格和测验描红共用这里的缓存，
 * 这样翻到一个预读过的字时不用再请求 /api/hanzi/{char}.json。
 */
const cache = new Map<string, CharacterJson>()
const pending = new Map<string, Promise<CharacterJson | null>>()

/** 同步读取已经缓存的笔顺数据；没有时返回 undefined。 */
export function cachedStroke(char: string): CharacterJson | undefined {
  return cache.get(char)
}

/** 取笔顺数据：命中缓存直接用，否则只请求一次；失败返回 null，不往外抛错。 */
export function loadStroke(char: string): Promise<CharacterJson | null> {
  const cached = cache.get(char)
  if (cached) return Promise.resolve(cached)
  const running = pending.get(char)
  if (running) return running
  const task = fetch(`/api/hanzi/${encodeURIComponent(char)}.json`)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error('no data'))))
    .then((data: CharacterJson) => {
      cache.set(char, data)
      return data
    })
    .catch(() => null)
    .finally(() => {
      pending.delete(char)
    })
  pending.set(char, task)
  return task
}

/** 后台预读，不影响当前界面。 */
export function prefetchStroke(char: string): void {
  void loadStroke(char)
}

/** 教材重新导入后清空缓存，避免拿到旧的笔顺数据。 */
export function clearStrokeCache(): void {
  cache.clear()
}
