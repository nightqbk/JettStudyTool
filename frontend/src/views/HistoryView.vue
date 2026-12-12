<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { fetchStudyLogs } from '../api'
import TaskHistoryPanel from '../components/TaskHistoryPanel.vue'
import { autoPinyin } from '../pinyin'
import { currentLearner, store } from '../store'
import { dayKey, formatClock, formatDay, formatDuration, formatWeekday } from '../time'
import type { StudyLog } from '../types'

/** 服务器一次最多返回这么多条记录 */
const LOG_LIMIT = 500

/** 记录页的两个标签：逐字学习记录 / 限时任务执行档案 */
type Tab = 'study' | 'task'
const tab = ref<Tab>('study')

const logs = ref<StudyLog[]>([])
const loading = ref(true)
const error = ref('')

/** 按字搜索：匹配汉字本身 */
const keyword = ref('')
/** 天数范围：7 / 30 / 0 表示全部 */
const days = ref<7 | 30 | 0>(30)

/** 同一天同一个字的多次记录合并成一条：累加时长、次数，取最近一次时间 */
interface MergedEntry {
  char: string
  studiedAt: string
  seconds: number
  count: number
}

interface DayGroup {
  key: string
  title: string
  weekday: string
  /** 这一天学过几个不同的字 */
  charCount: number
  /** 这一天学习用了多长时间（秒） */
  seconds: number
  /** 这一天的学习记录，同字已合并，按时间先后排列 */
  items: MergedEntry[]
}

async function load(): Promise<void> {
  if (store.learnerId === null) return
  const learnerId = store.learnerId
  loading.value = true
  error.value = ''
  try {
    const result = await fetchStudyLogs(learnerId)
    // 切换孩子时，晚返回的旧数据不能覆盖新数据
    if (store.learnerId === learnerId) logs.value = result
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

/** 在天数范围和搜索条件下过滤后的记录 */
const filteredLogs = computed(() => {
  const kw = keyword.value.trim()
  const since = days.value === 0 ? null : (() => {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - (days.value - 1))
    return date.getTime()
  })()
  return logs.value.filter((item) => {
    if (kw && !item.char.includes(kw)) return false
    if (since !== null && new Date(item.studiedAt).getTime() < since) return false
    return true
  })
})

// 按天分组，新的在前；同一天同一个字聚合为一条
const groups = computed<DayGroup[]>(() => {
  const map = new Map<string, DayGroup>()
  for (const item of filteredLogs.value) {
    const key = dayKey(item.studiedAt)
    let group = map.get(key)
    if (!group) {
      group = { key, title: formatDay(item.studiedAt), weekday: formatWeekday(item.studiedAt), charCount: 0, seconds: 0, items: [] }
      map.set(key, group)
    }
    group.seconds += item.seconds
  }
  const result = [...map.values()]
  for (const group of result) {
    // 同一天同字合并
    const merged = new Map<string, MergedEntry>()
    for (const item of filteredLogs.value) {
      if (dayKey(item.studiedAt) !== group.key) continue
      const existing = merged.get(item.char)
      if (existing) {
        existing.seconds += item.seconds
        existing.count += 1
        if (item.studiedAt > existing.studiedAt) existing.studiedAt = item.studiedAt
      } else {
        merged.set(item.char, { char: item.char, studiedAt: item.studiedAt, seconds: item.seconds, count: 1 })
      }
    }
    group.items = [...merged.values()].sort((a, b) => a.studiedAt.localeCompare(b.studiedAt))
    group.charCount = group.items.length
  }
  return result
})

function summarize(items: readonly { char: string; seconds: number }[]): { charCount: number; count: number; seconds: number } {
  return {
    charCount: new Set(items.map((item) => item.char)).size,
    count: items.length,
    seconds: items.reduce((total, item) => total + item.seconds, 0),
  }
}

const today = computed(() => summarize(groups.value.filter((group) => group.title === '今天').flatMap((group) => group.items)))

// 最近 7 天：今天和之前 6 天
const week = computed(() => {
  const since = new Date()
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - 6)
  return summarize(logs.value.filter((item) => new Date(item.studiedAt).getTime() >= since.getTime()))
})

/** 连续学习天数：从今天（或昨天）往前数，每天至少有一条记录 */
const streakDays = computed(() => {
  const daySet = new Set(logs.value.map((item) => dayKey(item.studiedAt)))
  if (daySet.size === 0) return 0
  const cursor = new Date()
  cursor.setHours(0, 0, 0, 0)
  // 今天还没学，就从昨天开始算，避免一大早看到连续天数断掉
  const todayKey = dayKey(cursor.toISOString())
  if (!daySet.has(todayKey)) cursor.setDate(cursor.getDate() - 1)
  let count = 0
  while (daySet.has(dayKey(cursor.toISOString()))) {
    count += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return count
})

/** 某个字当前掌握状态：会写绿点、会读蓝点，字本身不变色 */
function markOf(char: string): { known: boolean; written: boolean } {
  const entry = store.book?.allChars.find((item) => item.char === char)
  return { known: entry?.known ?? false, written: entry?.written ?? false }
}

function describe(summary: { charCount: number; count: number; seconds: number }): string {
  return `学习 ${summary.count} 次，用时 ${formatDuration(summary.seconds)}`
}

function label(item: MergedEntry): string {
  const extra = item.count > 1 ? `，这天学了 ${item.count} 次` : ''
  return `去学“${item.char}”（${autoPinyin(item.char)}），${formatClock(item.studiedAt)} 共学习 ${formatDuration(item.seconds)}${extra}`
}

onMounted(load)
watch(() => store.learnerId, load)
</script>

<template>
  <div class="history">
    <div v-if="!store.ready" class="empty card">正在加载…</div>

    <div v-else-if="store.learners.length === 0" class="empty card">
      <p>还没有添加孩子，请先到“设置”里添加一个。</p>
      <RouterLink to="/settings" class="btn btn-primary">去设置</RouterLink>
    </div>

    <template v-else>
      <div class="tabs" role="tablist" aria-label="记录类型">
        <button type="button" role="tab" class="tab" :class="{ 'is-active': tab === 'study' }" :aria-selected="tab === 'study'" @click="tab = 'study'">学习记录</button>
        <button type="button" role="tab" class="tab" :class="{ 'is-active': tab === 'task' }" :aria-selected="tab === 'task'" @click="tab = 'task'">任务记录</button>
      </div>

      <TaskHistoryPanel v-if="tab === 'task'" :learner-id="store.learnerId ?? 0" />

      <template v-else>
        <div v-if="loading" class="empty card">正在加载…</div>

        <section v-else-if="logs.length === 0" class="empty card">
          <h2 class="empty-title">还没有学习记录</h2>
          <p>在一张字卡上停留 3 秒以上，就会记下一条学习记录，包括学习的时间和停留的时长。</p>
          <div class="empty-actions">
            <RouterLink to="/" class="btn btn-primary">去学字</RouterLink>
          </div>
        </section>

        <template v-else>
          <header class="history-head">
            <div>
              <h2 class="history-title">学习记录</h2>
              <p class="history-lead">{{ currentLearner?.name }}的学习记录，按天排列，点一个字可以回去学它。</p>
            </div>
          </header>

          <div class="stats">
            <div class="card stat">
              <span class="stat-label">今天</span>
              <strong class="stat-value">{{ today.charCount }}<small> 个字</small></strong>
              <span class="stat-note">{{ describe(today) }}</span>
            </div>
            <div class="card stat">
              <span class="stat-label">最近 7 天</span>
              <strong class="stat-value">{{ week.charCount }}<small> 个字</small></strong>
              <span class="stat-note">{{ describe(week) }}</span>
            </div>
            <div class="card stat">
              <span class="stat-label">连续学习</span>
              <strong class="stat-value">{{ streakDays }}<small> 天</small></strong>
              <span class="stat-note">坚持每天学一点</span>
            </div>
          </div>

          <div class="filters">
            <label class="search-box">
              <span class="sr-only">按字搜索</span>
              <input v-model="keyword" type="search" placeholder="搜索汉字" />
            </label>
            <div class="day-filter" role="group" aria-label="天数范围">
              <button type="button" :class="{ 'is-active': days === 7 }" @click="days = 7">近 7 天</button>
              <button type="button" :class="{ 'is-active': days === 30 }" @click="days = 30">近 30 天</button>
              <button type="button" :class="{ 'is-active': days === 0 }" @click="days = 0">全部</button>
            </div>
          </div>

          <p v-if="error" class="history-error">{{ error }}</p>

          <section v-for="group in groups" :key="group.key" class="day">
            <h3 class="day-title">
              <span>{{ group.title }}<span class="day-weekday">{{ group.weekday }}</span></span>
              <span class="day-summary">{{ group.charCount }} 个字 · 学习 {{ group.items.length }} 次 · 用时 {{ formatDuration(group.seconds) }}</span>
            </h3>
            <ul class="log-list">
              <li v-for="item in group.items" :key="`${item.char}-${item.studiedAt}`">
                <RouterLink :to="{ path: '/', query: { char: item.char } }" class="log-chip" :aria-label="label(item)" :title="label(item)">
                  <span v-if="markOf(item.char).written" class="log-flag is-write" title="已会写" aria-hidden="true"></span>
                  <span v-else-if="markOf(item.char).known" class="log-flag is-read" title="已会读" aria-hidden="true"></span>
                  <span class="log-char">{{ item.char }}</span>
                  <span class="log-time">{{ formatClock(item.studiedAt) }}<template v-if="item.count > 1"> ×{{ item.count }}</template></span>
                  <span class="log-seconds">{{ formatDuration(item.seconds) }}</span>
                </RouterLink>
              </li>
            </ul>
          </section>

          <p v-if="filteredLogs.length === 0" class="history-limit">这个范围内没有匹配的记录。</p>
          <p v-else-if="logs.length >= LOG_LIMIT" class="history-limit">只显示最近 {{ LOG_LIMIT }} 次学习。</p>
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.history {
  display: grid;
  gap: var(--space-7);
  max-width: 900px;
  margin: 0 auto;
}

/* 学习记录 / 任务记录 标签 */
.tabs { display: inline-flex; gap: var(--space-2); padding: 3px; border: 1px solid var(--line); border-radius: var(--radius-pill); background: var(--chip-bg); }
.tab { min-height: var(--tap-sm); padding: 0 20px; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--muted); font-size: var(--fs-15); }
.tab.is-active { background: var(--card); color: var(--accent); font-weight: 600; box-shadow: var(--shadow-soft); }

/* 搜索与天数范围 */
.filters { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: var(--space-4); }
.search-box input { width: 180px; min-height: var(--tap-sm); padding: 0 12px; border: 1px solid var(--line); border-radius: var(--radius-lg); background: var(--input-bg); font-size: var(--fs-14); }
.day-filter { display: inline-flex; gap: var(--space-2); }
.day-filter button { min-height: var(--tap-sm); padding: 0 12px; border: 1px solid var(--line); border-radius: var(--radius-pill); background: var(--card); color: var(--muted); font-size: var(--fs-13); }
.day-filter button.is-active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight: 600; }

.empty {
  padding: 28px 20px;
  text-align: center;
}

.empty-title {
  margin: 0 0 8px;
  font-size: var(--fs-20);
  font-weight: 600;
}

.empty p {
  margin: 0 0 16px;
  color: var(--muted);
  font-size: var(--fs-15);
}

.empty-actions {
  display: flex;
  justify-content: center;
  gap: var(--space-4);
}

.history-title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
}

.history-lead {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: var(--fs-14);
}

.history-error {
  margin: 0;
  color: var(--accent);
  font-size: var(--fs-14);
}

.stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-5);
}

.stat {
  display: grid;
  gap: 2px;
  padding: 14px 16px;
}

.stat-label {
  color: var(--muted);
  font-size: var(--fs-14);
}

.stat-value {
  font-size: var(--fs-28);
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
}

.stat-value small {
  font-size: var(--fs-15);
  font-weight: 500;
}

.stat-note {
  color: var(--muted);
  font-size: var(--fs-13);
}

.day {
  padding: 14px 16px;
  border-radius: var(--radius);
  background: var(--card);
  border: 1px solid var(--line);
}

.day-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin: 0 0 10px;
  font-size: var(--fs-16);
  font-weight: 600;
}

.day-weekday {
  margin-left: 6px;
  color: var(--muted);
  font-size: var(--fs-13);
  font-weight: 500;
}

.day-summary {
  color: var(--muted);
  font-size: var(--fs-13);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.log-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, 76px);
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.log-chip {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 6px 4px 5px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s, background-color 0.15s;
}

/* 掌握状态点放在卡片上方，避免压住字和时间 */
.log-flag { position: absolute; top: -5px; width: 9px; height: 9px; border-radius: 50%; border: 1px solid var(--bg); }
.log-flag.is-read { right: 19px; background: var(--read); }
.log-flag.is-write { right: 6px; background: var(--green); }

.log-chip:hover {
  border-color: var(--line-hover);
  background: var(--surface);
}

.log-char {
  font-family: var(--kai);
  font-size: var(--fs-32);
  line-height: 1.15;
}

.log-time {
  color: var(--muted);
  font-size: var(--fs-12);
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.log-seconds {
  color: var(--green);
  font-size: var(--fs-12);
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.history-limit {
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-14);
  text-align: center;
}

@media (max-width: 480px) {
  .stats {
    grid-template-columns: minmax(0, 1fr);
  }
  .filters { justify-content: flex-start; }
  .search-box input { width: 140px; }
  .tabs { width: 100%; }
  .tab { flex: 1; padding: 0 10px; }
}
</style>
