<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { fetchTaskRuns } from '../api'
import { autoPinyin } from '../pinyin'
import { formatClock, formatDay, formatDuration, formatWeekday } from '../time'
import type { TaskRunRecord } from '../types'

const props = defineProps<{ learnerId: number }>()

const runs = ref<TaskRunRecord[]>([])
const loading = ref(true)
const error = ref('')
/** 当前展开逐字明细的任务 id；null 表示全部收起 */
const expanded = ref<number | null>(null)

async function load(): Promise<void> {
  const learnerId = props.learnerId
  loading.value = true
  error.value = ''
  try {
    const result = await fetchTaskRuns(learnerId)
    if (props.learnerId === learnerId) runs.value = result
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

const totalCount = computed(() => runs.value.length)
const totalSeconds = computed(() => runs.value.reduce((sum, run) => sum + run.elapsedSeconds, 0))
const avgCompletion = computed(() => {
  if (runs.value.length === 0) return 0
  return Math.round(runs.value.reduce((sum, run) => sum + run.completion, 0) / runs.value.length)
})
const finishedCount = computed(() => runs.value.filter((run) => run.status === 'completed').length)

function toggle(id: number): void {
  expanded.value = expanded.value === id ? null : id
}

function clockLabel(run: TaskRunRecord): string {
  return `${formatDay(run.startedAt)} ${formatWeekday(run.startedAt)} ${formatClock(run.startedAt)}`
}

onMounted(load)
watch(() => props.learnerId, load)
</script>

<template>
  <div class="task-history">
    <div v-if="loading" class="empty card">正在加载任务记录…</div>
    <div v-else-if="error" class="empty card">
      <p class="error-text">{{ error }}</p>
      <button type="button" class="btn" @click="load">重试</button>
    </div>
    <section v-else-if="runs.length === 0" class="empty card">
      <h2 class="empty-title">还没有任务记录</h2>
      <p>完成一次学习任务后，这里会记下这次学了哪些字、学了多久，方便以后对比。</p>
      <RouterLink to="/task" class="btn btn-primary">去创建任务</RouterLink>
    </section>

    <template v-else>
      <header class="panel-head">
        <div>
          <h2 class="panel-title">任务记录</h2>
          <p class="panel-lead">每次任务的执行情况，按时间从近到远排列。点一次任务看逐字明细。</p>
        </div>
      </header>

      <div class="stats">
        <div class="card stat">
          <span class="stat-label">累计任务</span>
          <strong class="stat-value">{{ totalCount }}<small> 次</small></strong>
          <span class="stat-note">其中 {{ finishedCount }} 次学满时间</span>
        </div>
        <div class="card stat">
          <span class="stat-label">累计学习</span>
          <strong class="stat-value">{{ formatDuration(totalSeconds) }}</strong>
          <span class="stat-note">按前台有效时间</span>
        </div>
        <div class="card stat">
          <span class="stat-label">平均完成度</span>
          <strong class="stat-value">{{ avgCompletion }}<small> %</small></strong>
          <span class="stat-note">各次时间完成度的平均</span>
        </div>
      </div>

      <ul class="run-list">
        <li v-for="run in runs" :key="run.id" class="run-item card">
          <button type="button" class="run-summary" :aria-expanded="expanded === run.id" @click="toggle(run.id)">
            <span class="run-top">
              <span class="run-date">{{ clockLabel(run) }}</span>
              <span class="run-status" :class="run.status === 'stopped' ? 'is-stopped' : 'is-done'">
                {{ run.status === 'stopped' ? '中途结束' : '完成' }}
              </span>
            </span>
            <span class="run-metrics">
              <span class="run-metric"><b>{{ run.charCount }}</b> 个字</span>
              <span class="run-metric">目标 {{ formatDuration(run.targetSeconds) }}</span>
              <span class="run-metric">实学 {{ formatDuration(run.elapsedSeconds) }}</span>
              <span class="run-metric">完成 {{ run.completion }}%</span>
              <span class="run-caret" :class="{ 'is-open': expanded === run.id }" aria-hidden="true">▾</span>
            </span>
            <span class="run-note">学到 {{ run.studiedCount }} 字 · 认真看过 {{ run.countedCount }} 字（满 3 秒）</span>
          </button>

          <div v-if="expanded === run.id" class="run-detail">
            <div v-if="run.detail.length === 0" class="detail-empty">这次任务没有逐字明细。</div>
            <ul v-else class="detail-list">
              <li
                v-for="item in run.detail"
                :key="item.char"
                class="detail-row"
                :class="[{ 'is-studied': item.seconds > 0 }, `is-${item.level}`]"
              >
                <span class="detail-pinyin">{{ autoPinyin(item.char) }}</span>
                <span class="detail-char">{{ item.char }}</span>
                <span class="detail-level">{{ item.level === 'write' ? '会写' : '认读' }}</span>
                <span class="detail-meta">停留 {{ formatDuration(item.seconds) }} · 学习 {{ item.studyCount }} 次</span>
              </li>
            </ul>
          </div>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.task-history { display: grid; gap: var(--space-7); }

.panel-head { margin-bottom: 2px; }
.panel-title { margin: 0; font-size: var(--fs-20); font-weight: 600; }
.panel-lead { margin: 4px 0 0; color: var(--muted); font-size: var(--fs-14); }

.stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-5); }
.stat { display: grid; gap: 2px; padding: 14px 16px; }
.stat-label { color: var(--muted); font-size: var(--fs-14); }
.stat-value { font-size: var(--fs-28); font-variant-numeric: tabular-nums; line-height: 1.3; }
.stat-value small { font-size: var(--fs-15); font-weight: 500; }
.stat-note { color: var(--muted); font-size: var(--fs-13); }

.run-list { display: grid; gap: var(--space-4); margin: 0; padding: 0; list-style: none; }
.run-item { padding: 0; overflow: hidden; }

.run-summary {
  display: grid;
  gap: var(--space-2);
  width: 100%;
  min-height: var(--tap-lg);
  padding: 12px 16px;
  border: 0;
  background: transparent;
  text-align: left;
}
.run-top { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }
.run-date { font-size: var(--fs-16); font-weight: 600; }
.run-status { padding: 2px 10px; border-radius: var(--radius-pill); font-size: var(--fs-12); }
.run-status.is-done { background: var(--green-soft); color: var(--green); }
.run-status.is-stopped { background: var(--amber-soft); color: var(--amber); }
.run-metrics { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2) var(--space-5); font-size: var(--fs-14); color: var(--muted); }
.run-metric b { color: var(--ink); }
.run-caret { margin-left: auto; color: var(--muted); transition: transform 160ms ease; }
.run-caret.is-open { transform: rotate(180deg); }
.run-note { font-size: var(--fs-13); color: var(--muted); }

.run-detail { border-top: 1px solid var(--line); padding: 12px 16px 16px; background: var(--surface); }
.detail-empty { padding: 12px; text-align: center; color: var(--muted); font-size: var(--fs-14); }
.detail-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.detail-row {
  display: grid;
  grid-template-columns: auto auto 1fr;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--card);
  opacity: 0.6;
}
.detail-row.is-studied { opacity: 1; }
.detail-pinyin { font-size: var(--fs-12); color: var(--muted); }
.detail-char { font-family: var(--kai); font-size: var(--fs-28); line-height: 1; }
.detail-level { justify-self: end; padding: 0 6px; border-radius: var(--radius-pill); font-size: var(--fs-11); line-height: 16px; }
.detail-row.is-write .detail-level { background: var(--accent-soft); color: var(--accent); }
.detail-row.is-recognize .detail-level { background: var(--green-soft); color: var(--green); }
.detail-meta { grid-column: 1 / -1; font-size: var(--fs-12); color: var(--muted); }

.empty { padding: 28px 20px; text-align: center; }
.empty-title { margin: 0 0 8px; font-size: var(--fs-20); font-weight: 600; }
.empty p { margin: 0 0 16px; color: var(--muted); font-size: var(--fs-15); }
.error-text { color: var(--danger); }

@media (max-width: 639px) {
  .stats { grid-template-columns: minmax(0, 1fr); }
  .run-summary { padding: 12px 14px; }
  .run-detail { padding: 12px 14px 14px; }
}
</style>
