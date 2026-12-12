<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BookPicker from '../components/BookPicker.vue'
import CharCard from '../components/CharCard.vue'
import { ALL_SCOPE, lessonOf, placesOf, scopeChars, scopeOptions, shuffle } from '../scope'
import { currentLearner, store, storeActions } from '../store'
import type { CharDetail, CharEntry } from '../types'

const route = useRoute()
const router = useRouter()

const scopeId = ref(ALL_SCOPE)
const random = ref(false)
const selected = ref<string | null>(null)
const detail = ref<CharDetail | null>(null)
const loading = ref(false)
const error = ref('')
/** 每次重新打乱时加一，让打乱后的顺序重新生成 */
const shuffleKey = ref(0)
/** 字卡的编辑面板是否打开，打开时键盘方向键不切换生字 */
const editing = ref(false)

const options = computed(() => (store.book ? scopeOptions(store.book) : []))

// 换了一册课本后，原来选的范围在新课本里可能不存在，这时回到“全部生字”
const scope = computed(() => (options.value.some((item) => item.value === scopeId.value) ? scopeId.value : ALL_SCOPE))
const currentOption = computed(() => options.value.find((item) => item.value === scope.value) ?? null)
const knownCount = computed(() => (store.books.find((book) => book.id === store.bookId)?.knownCount ?? 0))

// 当前范围内的生字；随机学习时顺序被打乱，每个字仍然只出现一次
const sequence = computed<readonly CharEntry[]>(() => {
  const entries = store.book ? scopeChars(store.book, scope.value) : []
  if (!random.value) return entries
  void shuffleKey.value
  return shuffle(entries)
})

const index = computed(() => sequence.value.findIndex((item) => item.char === selected.value))
const writeCount = computed(() => sequence.value.filter((item) => item.level === 'write').length)

// 同一个字可能在一课里只要认识、在另一课里要求会写，按整册汇总的结果（会写优先）来显示
const currentLevel = computed(() => store.book?.allChars.find((item) => item.char === selected.value)?.level ?? 'recognize')

// 这个字在现在这一册里的出处；出现在好几课里时只写第一课
const where = computed(() => {
  const places = store.book && selected.value ? placesOf(store.book, selected.value) : []
  if (places.length === 0) return ''
  return places.length === 1 ? places[0] : `${places[0]} 等 ${places.length} 课`
})

watch(
  () => store.bookId,
  () => {
    scopeId.value = ALL_SCOPE
  },
)

// 进入页面或换了范围后，默认选中一个字：顺序学习选第一个还不认识的，随机学习选打乱后的第一个
watch(
  sequence,
  (list) => {
    if (selected.value && list.some((item) => item.char === selected.value)) return
    selected.value = (random.value ? list[0] : list.find((item) => !item.known))?.char ?? null
  },
  { immediate: true },
)

// 从字库、错题本等页面带着 ?char=某字 进来时，跳到这个字所在的课文并选中它；
// 带了 ?scope=范围 且这个范围里确实有这个字时，就留在原来的范围里学习
watch(
  () => [route.query.char, route.query.scope, store.bookId] as const,
  ([char, queryScope]) => {
    if (!store.book || typeof char !== 'string' || char.length !== 1) return
    const book = store.book
    const kept = typeof queryScope === 'string' && scopeChars(book, queryScope).some((item) => item.char === char)
    scopeId.value = kept ? (queryScope as string) : (lessonOf(book, char) ?? ALL_SCOPE)
    selected.value = char
    void router.replace({ path: '/', query: {} })
  },
  { immediate: true },
)

watch(
  selected,
  async (char) => {
    if (!char) {
      detail.value = null
      return
    }
    const requested = char
    loading.value = true
    error.value = ''
    try {
      const result = await storeActions.loadDetail(char)
      // 快速切换时只保留最后一次请求的结果
      if (requested === selected.value) detail.value = result
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      if (requested === selected.value) loading.value = false
    }
  },
  { immediate: true },
)

function onScopeChange(event: Event): void {
  const select = event.target as HTMLSelectElement
  scopeId.value = select.value
  // 选完后移开焦点，之后按左右方向键才是切换生字，而不是又换了一个范围
  select.blur()
}

function step(delta: 1 | -1): void {
  const next = sequence.value[index.value + delta]
  if (next) selected.value = next.char
}

/** 重新打乱顺序，并从新顺序的第一个字开始。 */
function reshuffle(): void {
  shuffleKey.value++
  selected.value = sequence.value[0]?.char ?? null
}

function onUpdated(value: CharDetail): void {
  detail.value = value
  storeActions.patchChar(value)
}

function onEditing(value: boolean): void {
  editing.value = value
}

// 键盘：右方向键是下一个，左方向键是上一个。在输入框、下拉框里按方向键是它们自己的操作，不接管
function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || editing.value) return
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  const target = event.target as HTMLElement | null
  if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? '')) return
  event.preventDefault()
  step(event.key === 'ArrowRight' ? 1 : -1)
}

/** 字卡停留满这么久，就算学习过一次 */
const STUDY_DELAY_MS = 3000
/** 记下学习之后，每隔这么久把这次已经停留的时长补记到服务器 */
const STUDY_SYNC_MS = 15000
/** 提交失败后隔多久再试 */
const STUDY_RETRY_MS = 5000

/** 正在看的一张字卡：从什么时候开始看，到现在看了多久，记到服务器没有 */
interface StudySession {
  learnerId: number
  char: string
  /** 这张字卡开始显示的时刻（ISO 格式），也是这次学习在服务器里的编号 */
  startedAt: string
  /** 到 visibleUntil 为止，这张字卡一共显示了多少毫秒 */
  visibleMs: number
  /** 从什么时刻起继续累计显示时间；切到后台时为 null */
  visibleSince: number | null
  /** 这次学习是否已经记到服务器 */
  saved: boolean
  /** 服务器里记下的时长（秒） */
  savedSeconds: number
}

let studyTimer: number | undefined
let session: StudySession | null = null

function scheduleStudy(delay: number): void {
  window.clearTimeout(studyTimer)
  studyTimer = window.setTimeout(syncStudy, Math.max(200, delay))
}

/** 把到目前为止显示时间累加进 visibleMs；resume 为 true 时接着计时，为 false 时暂停。 */
function accumulate(current: StudySession, resume: boolean): void {
  if (current.visibleSince !== null) {
    current.visibleMs += Date.now() - current.visibleSince
  }
  current.visibleSince = resume ? Date.now() : null
}

/** 把这次学习记到服务器，或者补记这次学习的时长。 */
async function saveStudy(current: StudySession, seconds: number, keepalive = false): Promise<void> {
  const first = !current.saved
  const previous = current.savedSeconds
  current.saved = true
  current.savedSeconds = seconds
  try {
    const result = await storeActions.recordStudy(current.learnerId, current.char, current.startedAt, seconds, keepalive)
    // 字卡还在屏幕上时，用服务器返回的次数和上次学习时间更新字卡
    if (session === current && detail.value?.char === current.char) {
      detail.value = { ...detail.value, studyCount: result.studyCount, lastStudiedAt: result.lastStudiedAt }
    }
  } catch {
    // 记录失败不影响学习：回到原来的状态，稍后再试
    current.saved = !first && previous > 0
    current.savedSeconds = previous
    if (session === current) scheduleStudy(STUDY_RETRY_MS)
  }
}

/** 定时检查：停留满 3 秒就记一次学习，之后定时补记时长。切到后台时不检查。 */
function syncStudy(): void {
  const current = session
  if (!current || current.visibleSince === null || document.visibilityState === 'hidden') return
  accumulate(current, true)
  const seconds = Math.floor(current.visibleMs / 1000)
  if (!current.saved) {
    if (seconds >= Math.ceil(STUDY_DELAY_MS / 1000)) void saveStudy(current, seconds)
    scheduleStudy(STUDY_DELAY_MS - current.visibleMs)
    return
  }
  if (seconds >= current.savedSeconds + STUDY_SYNC_MS / 1000) void saveStudy(current, seconds)
  scheduleStudy((current.savedSeconds + STUDY_SYNC_MS / 1000) * 1000 - current.visibleMs)
}

/** 离开一张字卡或页面时，把还没记的时长补上。 */
function leaveStudy(keepalive = false): void {
  const current = session
  session = null
  window.clearTimeout(studyTimer)
  if (!current || current.visibleSince === null) return
  accumulate(current, false)
  const seconds = Math.floor(current.visibleMs / 1000)
  // 还没记过的不算学习过（停留不满 3 秒）
  if (current.saved && seconds > current.savedSeconds) void saveStudy(current, seconds, keepalive)
}

/** 显示一张新的字卡时开始计时。 */
function startStudy(char: string): void {
  const learnerId = store.learnerId
  if (learnerId === null || document.visibilityState === 'hidden') return
  session = {
    learnerId,
    char,
    startedAt: new Date().toISOString(),
    visibleMs: 0,
    visibleSince: Date.now(),
    saved: false,
    savedSeconds: 0,
  }
  scheduleStudy(STUDY_DELAY_MS)
}

// 切到别的应用或标签页时暂停计时，回来后接着计；暂停期间不算学习
function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') {
    const current = session
    if (current) {
      accumulate(current, false)
      if (current.saved && Math.floor(current.visibleMs / 1000) > current.savedSeconds) {
        void saveStudy(current, Math.floor(current.visibleMs / 1000))
      }
    }
    window.clearTimeout(studyTimer)
  } else if (session) {
    accumulate(session, true)
    syncStudy()
  } else if (detail.value?.char) {
    // 页面是在后台打开的：第一次看到字卡时才开始计时
    startStudy(detail.value.char)
  }
}

watch(
  () => detail.value?.char,
  (char) => {
    leaveStudy()
    if (char) startStudy(char)
  },
)

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', onPageHide)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('pagehide', onPageHide)
  leaveStudy(true)
})

// 关闭或刷新页面时，用不随页面取消的请求把时长补上
function onPageHide(): void {
  leaveStudy(true)
}
</script>

<template>
  <div v-if="!store.ready" class="empty card">正在加载…</div>

  <div v-else-if="store.learners.length === 0" class="empty card">
    <p>还没有添加孩子，请先到“设置”里添加一个。</p>
    <RouterLink to="/settings" class="btn btn-primary">去设置</RouterLink>
  </div>

  <div v-else-if="store.books.length === 0" class="empty card">
    <p>还没有课本数据，请把生字表文件 data/characters.json 放好后，到“设置”里点“重新导入”。</p>
  </div>

  <div v-else-if="store.book" class="study">
    <div class="study-top">
      <BookPicker />
      <label class="scope-field">
        <span class="scope-label">学习范围</span>
        <select class="lesson-select" :value="scope" aria-label="选择学习范围" @change="onScopeChange">
          <option v-for="item in options" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </label>
      <div class="mode" role="group" aria-label="学习顺序">
        <button type="button" class="mode-btn" :class="{ 'is-active': !random }" @click="random = false">顺序学习</button>
        <button type="button" class="mode-btn" :class="{ 'is-active': random }" @click="random = true">随机学习</button>
      </div>
      <button v-if="random" type="button" class="btn reshuffle-btn" @click="reshuffle">重新打乱</button>
      <span class="books-progress">{{ currentLearner?.name }}已认识 {{ knownCount }} 个字</span>
    </div>

    <div class="chars-head">
      <h2 class="chars-title">{{ currentOption?.title ?? '全部生字' }}</h2>
      <p class="chars-summary">
        共 {{ sequence.length }} 个字，其中 {{ writeCount }} 个要求会写
        <span class="legend"><i class="legend-dot is-write"></i>会写<i class="legend-dot is-recognize"></i>认读</span>
      </p>
      <span v-if="random" class="random-note">顺序已经打乱，每个字出现一次</span>
      <RouterLink class="chars-link" :to="{ path: '/chars', query: { scope } }">查看字库</RouterLink>
    </div>

    <div class="study-stage">
      <div v-if="error" class="empty card">这个字加载失败：{{ error }}</div>
      <CharCard
        v-else-if="detail"
        :key="detail.char"
        :detail="detail"
        :level="currentLevel"
        :position="index + 1"
        :total="sequence.length"
        :random="random"
        :where="where"
        @updated="onUpdated"
        @step="step"
        @reshuffle="reshuffle"
        @editing="onEditing"
      />
      <div v-else class="empty card">{{ loading ? '正在加载…' : '这个范围里还没有生字' }}</div>
    </div>
  </div>
</template>

<style scoped>
/*
 * 整页的高度固定为屏幕高度：上面的两行选择工具按内容定高度，
 * 下面的字卡占满剩余的高度，所以正常情况下不会出现滚动条。
 */
.study {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.study-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
}

.books-progress {
  margin-left: auto;
  font-size: 14px;
  color: var(--muted);
  white-space: nowrap;
}

.scope-field {
  display: flex;
  flex: 1 1 200px;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.scope-label {
  flex: 0 0 auto;
  font-size: 14px;
  color: var(--muted);
}

.lesson-select {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--card);
  font-size: 16px;
  text-overflow: ellipsis;
}

.mode {
  display: flex;
  padding: 3px;
  border-radius: 999px;
  background: #f1eee6;
}

.mode-btn {
  min-height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  font-size: 14px;
  white-space: nowrap;
  color: var(--muted);
}

.mode-btn.is-active {
  background: var(--card);
  color: var(--ink);
  font-weight: 600;
}

.reshuffle-btn {
  min-height: 40px;
  padding: 0 14px;
  font-size: 14px;
}

.chars-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  min-height: 24px;
}

.chars-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.chars-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin: 0;
  font-size: 14px;
  color: var(--muted);
}

.legend {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
}

.legend-dot.is-write {
  background: var(--accent);
}

.legend-dot.is-recognize {
  background: var(--green);
}

.random-note {
  font-size: 14px;
  color: var(--amber);
}

.chars-link {
  margin-left: auto;
  color: var(--accent);
  font-size: 14px;
}

.study-stage {
  display: flex;
  flex: 1 0 auto;
  justify-content: center;
  min-height: 0;
}

.study-stage > * {
  width: 100%;
  max-width: 960px;
}

.empty {
  display: grid;
  place-items: center;
  min-height: 200px;
  padding: 24px;
  text-align: center;
}

.empty p {
  margin: 0 0 16px;
}

/* 手机上只保留两行：课本和学习范围一行，学习顺序一行 */
@media (max-width: 899px) {
  .books-progress {
    display: none;
  }
}

@media (max-width: 639px) {
  .study {
    gap: 8px;
  }

  .scope-field {
    flex: 1 1 120px;
  }

  .scope-label,
  .chars-head {
    display: none;
  }
}
</style>
