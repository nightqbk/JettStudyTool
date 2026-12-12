<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import CharCard from '../components/CharCard.vue'
import { placesOf } from '../scope'
import { currentLearner, store, storeActions } from '../store'
import { taskActions, taskState } from '../taskSession'
import { formatDuration } from '../time'
import type { CharDetail } from '../types'

const router = useRouter()

/** 没有正在进行、或已经结束的任务，不能进入运行页 */
if (!taskState.session || taskState.session.status !== 'running') {
  void router.replace('/task')
}

const session = computed(() => taskState.session)
const chars = computed(() => session.value?.chars ?? [])
const index = ref(session.value?.index ?? 0)
const currentChar = computed(() => chars.value[index.value] ?? null)
const detail = ref<CharDetail | null>(null)
const loading = ref(true)
const error = ref('')
const remaining = ref(0)
const editing = ref(false)
const tracing = ref(false)
/** 结束任务的二次确认弹层 */
const confirmExit = ref(false)

const currentLevel = computed(() => store.book?.allChars.find((item) => item.char === currentChar.value)?.level ?? 'recognize')
const where = computed(() => {
  const char = currentChar.value
  const places = store.book && char ? placesOf(store.book, char) : []
  if (places.length === 0) return ''
  return places.length === 1 ? places[0] : `${places[0]} 等 ${places.length} 课`
})

function pad(value: number): string {
  return String(value).padStart(2, '0')
}
const remainingLabel = computed(() => `${pad(Math.floor(remaining.value / 60))}:${pad(remaining.value % 60)}`)
const formatElapsed = computed(() => formatDuration(taskState.session?.elapsed ?? 0))

// ---- 计时：整段任务按前台可见时间倒计时，当前字按同样的规则记学习 ----
const TICK_MS = 200
const STUDY_DELAY_MS = 3000
const STUDY_SYNC_MS = 15000
const PERSIST_MS = 1000

let timer: number | undefined
let lastTick = 0
let running = false
let taskMs = 0
let cardVisibleMs = 0
let cardSaved = false
let cardSavedSeconds = 0
let cardStartedAt = ''
let lastPersistAt = 0
let nextRetryAt = 0
/** 每个字在本次任务里累计停留毫秒（换字回来接着累加） */
const charTotals = new Map<string, number>()
const charCounted = new Set<string>()

function seedFromSession(): void {
  const current = session.value
  if (!current) return
  taskMs = current.elapsed * 1000
  for (const [char, stat] of Object.entries(current.perChar)) charTotals.set(char, stat.seconds * 1000)
}

function persistStats(): void {
  const char = currentChar.value
  if (char) {
    taskActions.noteChar(char, Math.floor((charTotals.get(char) ?? 0) / 1000), charCounted.has(char))
  }
  taskActions.noteElapsed(Math.floor(taskMs / 1000))
}

async function saveStudy(seconds: number): Promise<void> {
  const learnerId = store.learnerId
  const char = currentChar.value
  if (learnerId === null || !char) return
  cardSavedSeconds = seconds
  try {
    await storeActions.recordStudy(learnerId, char, cardStartedAt, seconds)
  } catch {
    // 记录失败下个节拍重试；startedAt 不变，服务器按同一条记录补时长，不会重复计数
    cardSaved = false
    nextRetryAt = Date.now() + 5000
  }
}

function startCard(char: string): void {
  cardVisibleMs = 0
  cardSaved = false
  cardSavedSeconds = 0
  cardStartedAt = new Date().toISOString()
  nextRetryAt = Date.now() + STUDY_DELAY_MS
}

function tick(): void {
  const now = Date.now()
  const delta = now - lastTick
  lastTick = now
  if (!running || document.visibilityState === 'hidden' || delta <= 0) return

  taskMs += delta
  const char = currentChar.value
  if (!char) return
  cardVisibleMs += delta
  charTotals.set(char, (charTotals.get(char) ?? 0) + delta)

  const seconds = Math.floor(cardVisibleMs / 1000)
  if (!cardSaved && seconds >= Math.ceil(STUDY_DELAY_MS / 1000) && now >= nextRetryAt) {
    cardSaved = true
    charCounted.add(char)
    void saveStudy(seconds)
  } else if (cardSaved && seconds >= cardSavedSeconds + STUDY_SYNC_MS / 1000) {
    void saveStudy(seconds)
  }

  const targetMs = (session.value?.targetSeconds ?? 0) * 1000
  remaining.value = Math.max(0, Math.ceil((targetMs - taskMs) / 1000))
  if (now - lastPersistAt >= PERSIST_MS) {
    persistStats()
    lastPersistAt = now
  }
  if (taskMs >= targetMs) finishTask('completed')
}

/** 换字或结束时，把当前字多出来的时长补记。 */
function settleCard(): void {
  const seconds = Math.floor(cardVisibleMs / 1000)
  if (cardSaved && seconds > cardSavedSeconds) void saveStudy(seconds)
  persistStats()
}

function finishTask(reason: 'completed' | 'stopped'): void {
  if (!running) return
  running = false
  window.clearInterval(timer)
  settleCard()
  taskActions.finish(reason)
  void router.push('/task/result')
}

/** 手动点“结束任务”：先弹确认，避免误触丢进度 */
function askExit(): void {
  confirmExit.value = true
}

function cancelExit(): void {
  confirmExit.value = false
}

function confirmFinish(): void {
  confirmExit.value = false
  finishTask('stopped')
}

function step(delta: 1 | -1): void {
  const next = index.value + delta
  if (next < 0 || next >= chars.value.length) return
  settleCard()
  index.value = next
  taskActions.setIndex(next)
  taskActions.persist()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, select, textarea, [role="dialog"]')) return
  if (editing.value || tracing.value) return
  event.preventDefault()
  step(event.key === 'ArrowRight' ? 1 : -1)
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') {
    persistStats()
  } else {
    // 回到前台时丢弃后台经过的时间，不把它算进倒计时和学习时长
    lastTick = Date.now()
  }
}

watch(
  () => currentChar.value,
  (char) => {
    detail.value = null
    error.value = ''
    if (!char) return
    loading.value = true
    startCard(char)
    void storeActions
      .loadDetail(char)
      .then((result) => {
        if (currentChar.value === char) detail.value = result
      })
      .catch((cause) => {
        if (currentChar.value === char) error.value = cause instanceof Error ? cause.message : String(cause)
      })
      .finally(() => {
        if (currentChar.value === char) loading.value = false
        // 当前字加载完就后台预读下一个字，翻页时不用再等网络
        const next = chars.value[index.value + 1]
        if (next) storeActions.prefetchDetail(next)
      })
  },
  { immediate: true },
)

onMounted(() => {
  if (!taskState.session || taskState.session.status !== 'running') return
  seedFromSession()
  startCard(currentChar.value ?? '')
  const targetMs = session.value?.targetSeconds ?? 0
  remaining.value = Math.max(0, Math.ceil((targetMs * 1000 - taskMs) / 1000))
  lastTick = Date.now()
  lastPersistAt = lastTick
  running = true
  timer = window.setInterval(tick, TICK_MS)
  window.addEventListener('keydown', onKeydown)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  running = false
  window.clearInterval(timer)
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  if (taskState.session?.status === 'running') settleCard()
})
</script>

<template>
  <div v-if="!session || session.status !== 'running'" class="empty card">任务已经结束了。</div>

  <div v-else class="run">
    <header class="run-bar">
      <div class="run-progress">
        <span class="run-clock" :class="{ 'is-low': remaining <= 60 }">{{ remainingLabel }}</span>
        <span class="run-step">{{ index + 1 }} / {{ chars.length }}</span>
      </div>
      <div class="run-bar-right">
        <span class="run-learner">{{ currentLearner?.name ?? '' }}</span>
        <button type="button" class="btn exit-btn" @click="askExit">结束任务</button>
      </div>
    </header>

    <div class="run-stage">
      <div v-if="error" class="empty card">这个字加载失败：{{ error }}</div>
      <CharCard
        v-else-if="detail"
        :key="detail.char"
        :detail="detail"
        :level="currentLevel"
        :position="index + 1"
        :total="chars.length"
        :random="false"
        :where="where"
        :show-pager="true"
        @updated="detail = $event"
        @step="step"
        @editing="editing = $event"
        @tracing="tracing = $event"
      />
      <div v-else class="empty card">{{ loading ? '正在加载…' : '没有可学的字' }}</div>
    </div>

    <div v-if="confirmExit" class="confirm-backdrop" @click.self="cancelExit">
      <div class="confirm-box card" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title" class="confirm-title">现在结束任务？</h2>
        <p class="confirm-text">已经学了 {{ formatElapsed }}，这次的结果会照常存档。确定要提前结束吗？</p>
        <div class="confirm-actions">
          <button type="button" class="btn" @click="cancelExit">继续学习</button>
          <button type="button" class="btn btn-primary" @click="confirmFinish">确定结束</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.run {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: var(--space-4);
}
.run-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-5);
  flex-wrap: wrap;
  padding: 0 4px;
}
.run-progress, .run-bar-right {
  display: flex;
  align-items: center;
  gap: var(--space-4);
}
.run-clock {
  font-size: var(--fs-26);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--accent);
}
.run-clock.is-low { color: var(--danger); }
.run-step { font-size: var(--fs-15); color: var(--muted); }
.run-learner { font-size: var(--fs-14); color: var(--muted); }
.exit-btn { min-height: var(--tap-md); padding: 0 16px; }
.run-stage {
  display: flex;
  flex: 1 0 auto;
  justify-content: center;
  min-height: 0;
  overflow: hidden;
}
.run-stage > * { width: 100%; max-width: 960px; }
.empty { padding: 24px; text-align: center; }

/* 结束任务二次确认 */
.confirm-backdrop { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 20px; background: var(--scrim); }
.confirm-box { width: min(100%, 380px); padding: 22px 24px; display: grid; gap: var(--space-4); }
.confirm-title { margin: 0; font-size: var(--fs-18); font-weight: 600; }
.confirm-text { margin: 0; font-size: var(--fs-14); color: var(--muted); line-height: 1.6; }
.confirm-actions { display: flex; justify-content: flex-end; gap: var(--space-4); }
@media (max-width: 639px) {
  .run-clock { font-size: var(--fs-22); }
  .run-learner { display: none; }
}
</style>
