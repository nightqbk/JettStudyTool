<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { fetchStudyLogs } from '../api'
import { autoPinyin } from '../pinyin'
import { currentLearner, store } from '../store'
import { dayKey, formatClock, formatDay, formatDuration, formatWeekday } from '../time'
import type { StudyLog } from '../types'

/** 服务器一次最多返回这么多条记录 */
const LOG_LIMIT = 500

const logs = ref<StudyLog[]>([])
const loading = ref(true)
const error = ref('')

interface DayGroup {
  key: string
  title: string
  weekday: string
  /** 这一天学过几个不同的字 */
  charCount: number
  /** 这一天学习用了多长时间（秒） */
  seconds: number
  /** 这一天的学习记录，按时间先后排列 */
  items: StudyLog[]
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

// 按天分组，新的在前；同一天里的记录按时间先后排列
const groups = computed<DayGroup[]>(() => {
  const map = new Map<string, DayGroup>()
  for (const item of logs.value) {
    const key = dayKey(item.studiedAt)
    let group = map.get(key)
    if (!group) {
      group = { key, title: formatDay(item.studiedAt), weekday: formatWeekday(item.studiedAt), charCount: 0, seconds: 0, items: [] }
      map.set(key, group)
    }
    group.items.push(item)
    group.seconds += item.seconds
  }
  const result = [...map.values()]
  for (const group of result) {
    group.items.reverse()
    group.charCount = new Set(group.items.map((item) => item.char)).size
  }
  return result
})

function summarize(items: readonly StudyLog[]): { charCount: number; count: number; seconds: number } {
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

function describe(summary: { charCount: number; count: number; seconds: number }): string {
  return `学习 ${summary.count} 次，用时 ${formatDuration(summary.seconds)}`
}

function label(item: StudyLog): string {
  return `去学“${item.char}”（${autoPinyin(item.char)}），${formatClock(item.studiedAt)} 学习了 ${formatDuration(item.seconds)}`
}

onMounted(load)
watch(() => store.learnerId, load)
</script>

<template>
  <div class="history">
    <div v-if="!store.ready || loading" class="empty card">正在加载…</div>

    <div v-else-if="store.learners.length === 0" class="empty card">
      <p>还没有添加孩子，请先到“设置”里添加一个。</p>
      <RouterLink to="/settings" class="btn btn-primary">去设置</RouterLink>
    </div>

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
              <span class="log-char">{{ item.char }}</span>
              <span class="log-time">{{ formatClock(item.studiedAt) }}</span>
              <span class="log-seconds">{{ formatDuration(item.seconds) }}</span>
            </RouterLink>
          </li>
        </ul>
      </section>

      <p v-if="logs.length >= LOG_LIMIT" class="history-limit">只显示最近 {{ LOG_LIMIT }} 次学习。</p>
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
  grid-template-columns: repeat(2, minmax(0, 1fr));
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
}
</style>
