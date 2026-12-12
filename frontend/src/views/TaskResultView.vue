<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { saveTaskRun } from '../api'
import { autoPinyin } from '../pinyin'
import { store } from '../store'
import { taskActions, taskState, type TaskCharStat } from '../taskSession'
import { formatDuration } from '../time'
import type { TaskRunChar } from '../types'

const router = useRouter()
const session = computed(() => taskState.session)

interface Row extends TaskCharStat {
  pinyin: string
  level: 'write' | 'recognize'
}

const rows = computed<Row[]>(() => {
  const current = session.value
  if (!current) return []
  return current.chars.map((char) => {
    const stat = current.perChar[char] ?? { char, seconds: 0, studyCount: 0, level: 'recognize' as const }
    const entry = store.book?.allChars.find((item) => item.char === char)
    // 级别以任务开始时固化的为准，找不到时再退回课本数据
    return { ...stat, pinyin: entry?.pinyin ?? autoPinyin(char), level: stat.level ?? entry?.level ?? 'recognize' }
  })
})

const studiedCount = computed(() => rows.value.filter((row) => row.seconds > 0).length)
const countedCount = computed(() => rows.value.filter((row) => row.studyCount > 0).length)
const totalSeconds = computed(() => rows.value.reduce((sum, row) => sum + row.seconds, 0))
const completion = computed(() => {
  const target = session.value?.targetSeconds ?? 0
  if (target <= 0) return 0
  return Math.min(100, Math.round(((session.value?.elapsed ?? 0) / target) * 100))
})

/** 上报状态：idle=未报，saving=上报中，saved=已存档，failed=失败 */
const reportState = ref<'idle' | 'saving' | 'saved' | 'failed'>('idle')

/** 把这次任务的执行情况存档；用开始时间做幂等键，重复进入结果页也不会多记。 */
function reportRun(): void {
  const current = session.value
  if (!current) return
  // 用任务开始时绑定的孩子上报，避免运行中切换孩子后记错人
  const learnerId = current.learnerId ?? store.learnerId
  if (learnerId === null) return
  const detail: TaskRunChar[] = rows.value.map((row) => ({
    char: row.char,
    level: row.level,
    seconds: Math.round(row.seconds),
    studyCount: row.studyCount,
  }))
  reportState.value = 'saving'
  void saveTaskRun(learnerId, {
    sessionKey: current.startedAt,
    startedAt: current.startedAt,
    finishedAt: current.finishedAt ?? new Date().toISOString(),
    targetSeconds: current.targetSeconds,
    elapsedSeconds: Math.round(current.elapsed),
    charCount: current.chars.length,
    studiedCount: studiedCount.value,
    countedCount: countedCount.value,
    completion: completion.value,
    status: current.finishReason === 'stopped' ? 'stopped' : 'completed',
    detail,
  })
    .then(() => { reportState.value = 'saved' })
    .catch(() => { reportState.value = 'failed' })
}

onMounted(reportRun)

function again(): void {
  const current = session.value
  if (!current) return
  taskActions.start([...current.chars], current.targetSeconds, current.learnerId ?? store.learnerId, current.shuffled)
  void router.push('/task/run')
}
</script>

<template>
  <div v-if="!session" class="empty card">
    <p>还没有学习任务，先去设置一个新的任务吧。</p>
    <RouterLink to="/task" class="btn btn-primary">创建任务</RouterLink>
  </div>

  <div v-else class="result">
    <header class="result-head">
      <span class="result-badge" :class="{ 'is-stopped': session.finishReason === 'stopped' }">{{ session.finishReason === 'stopped' ? '中途结束' : '任务完成' }}</span>
      <h1 class="result-title">这次学了什么</h1>
      <p class="result-sub">
        这次学到的字都记在下面，并已存档到「记录 · 任务记录」方便以后对比。
        <span v-if="reportState === 'saving'">正在存档…</span>
        <span v-else-if="reportState === 'failed'" class="report-fail">存档失败，请检查服务后刷新页面重试。</span>
      </p>
    </header>

    <section class="stats">
      <div class="stat-card">
        <span class="stat-value">{{ formatDuration(session.elapsed) }}</span>
        <span class="stat-label">实际学习</span>
        <span class="stat-note">目标 {{ formatDuration(session.targetSeconds) }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-value">{{ studiedCount }} / {{ session.chars.length }}</span>
        <span class="stat-label">学到的字</span>
        <span class="stat-note">计划 {{ session.chars.length }} 个</span>
      </div>
      <div class="stat-card">
        <span class="stat-value">{{ countedCount }}</span>
        <span class="stat-label">认真看过（满 3 秒）</span>
        <span class="stat-note">共停留 {{ formatDuration(totalSeconds) }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-value">{{ completion }}%</span>
        <span class="stat-label">时间完成度</span>
        <span class="stat-note">按前台学习时间算</span>
      </div>
    </section>

    <section class="card detail-card">
      <h2 class="detail-title">逐字结果</h2>
      <div v-if="rows.length === 0" class="detail-empty">这次任务里没有字。</div>
      <ul v-else class="result-list">
        <li v-for="row in rows" :key="row.char" class="result-row" :class="[{ 'is-studied': row.seconds > 0 }, `is-${row.level}`]">
          <span class="row-pinyin">{{ row.pinyin }}</span>
          <span class="row-char">{{ row.char }}</span>
          <span class="row-level">{{ row.level === 'write' ? '会写' : '认读' }}</span>
          <span class="row-meta">停留 {{ formatDuration(row.seconds) }} · 学习 {{ row.studyCount }} 次</span>
        </li>
      </ul>
    </section>

    <div class="result-foot">
      <RouterLink to="/" class="btn">返回学字</RouterLink>
      <button type="button" class="btn btn-primary" @click="again">再来一轮</button>
    </div>
  </div>
</template>

<style scoped>
.result { display: grid; gap: var(--space-7); }
.result-head { margin-bottom: 2px; }
.result-badge { display: inline-block; padding: 2px 10px; border-radius: 999px; background: var(--green-soft); color: var(--green); font-size: var(--fs-13); }
.result-badge.is-stopped { background: var(--amber-soft); color: var(--amber); }
.result-title { margin: 6px 0 0; font-size: var(--fs-22); font-weight: 700; }
.result-sub { margin: 4px 0 0; font-size: var(--fs-14); color: var(--muted); }
.report-fail { color: var(--danger); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: var(--space-4); }
.stat-card { display: flex; flex-direction: column; gap: 2px; padding: 14px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--card); }
.stat-value { font-size: var(--fs-24); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--accent); }
.stat-label { font-size: var(--fs-14); color: var(--ink); }
.stat-note { font-size: var(--fs-12); color: var(--muted); }
.detail-card { display: grid; gap: var(--space-5); padding: 18px 20px; }
.detail-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.detail-empty { padding: 16px; text-align: center; color: var(--muted); }
.result-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.result-row { display: grid; grid-template-columns: auto auto 1fr; align-items: center; gap: var(--space-1) var(--space-3); padding: 8px 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); opacity: 0.65; }
.result-row.is-studied { opacity: 1; }
.row-pinyin { font-size: var(--fs-12); color: var(--muted); }
.row-char { font-family: var(--kai); font-size: var(--fs-28); line-height: 1; }
.row-level { justify-self: end; padding: 0 6px; border-radius: 999px; font-size: var(--fs-11); line-height: 16px; }
.result-row.is-write .row-level { background: var(--accent-soft); color: var(--accent); }
.result-row.is-recognize .row-level { background: var(--green-soft); color: var(--green); }
.row-meta { grid-column: 1 / -1; font-size: var(--fs-12); color: var(--muted); }
.result-foot { display: flex; justify-content: flex-end; gap: var(--space-4); }
.empty { padding: 24px; text-align: center; }
.empty p { margin: 0 0 16px; }
@media (max-width: 639px) {
  .detail-card { padding: 14px; }
}
</style>
