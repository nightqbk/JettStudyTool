<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { fetchWrongBook } from '../api'
import { autoPinyin } from '../pinyin'
import { currentLearner, store } from '../store'
import type { WrongEntry } from '../types'

const entries = ref<WrongEntry[]>([])
const loading = ref(true)
const error = ref('')
/** 每个字后面的临摹空格数量 */
const copyCount = ref(3)

async function load(): Promise<void> {
  if (store.learnerId === null) return
  const learnerId = store.learnerId
  loading.value = true
  error.value = ''
  try {
    const result = await fetchWrongBook(learnerId)
    if (store.learnerId === learnerId) entries.value = result
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

function pinyinOf(entry: WrongEntry): string {
  return entry.pinyin ?? autoPinyin(entry.char)
}

/** 临摹格的下标，从 1 开始 */
const copySlots = computed(() => Array.from({ length: copyCount.value }, (_, i) => i + 1))

/** 按最早出现的那一课分组，与错题本页保持一致 */
const groups = computed(() => {
  const map = new Map<string, WrongEntry[]>()
  for (const entry of entries.value) {
    const first = entry.lessons[0]
    const title = first ? `${first.bookTitle} · ${first.lessonTitle}` : '课本以外的字'
    const list = map.get(title)
    if (list) list.push(entry)
    else map.set(title, [entry])
  }
  return [...map].map(([title, list]) => ({ title, list }))
})

function print(): void {
  window.print()
}

onMounted(load)
watch(() => store.learnerId, load)
</script>

<template>
  <div class="print-page">
    <!-- 屏幕上的操作栏，打印时隐藏 -->
    <div class="print-toolbar no-print">
      <div class="toolbar-text">
        <h1 class="toolbar-title">错题描红练习纸</h1>
        <p class="toolbar-lead">{{ currentLearner?.name ?? '' }}的 {{ entries.length }} 个错字，按课本分组。描红格照着浅灰范字写，后面空格自己练。</p>
      </div>
      <div class="toolbar-actions">
        <label class="copies-label">
          临摹格
          <select v-model.number="copyCount" class="copies-select">
            <option :value="2">2 格</option>
            <option :value="3">3 格</option>
            <option :value="4">4 格</option>
          </select>
        </label>
        <RouterLink to="/wrongbook" class="btn">返回错题本</RouterLink>
        <button type="button" class="btn btn-primary" @click="print">打印 / 存为 PDF</button>
      </div>
    </div>

    <p v-if="error" class="print-error no-print">{{ error }}</p>

    <div v-if="!store.ready || loading" class="empty no-print">正在加载…</div>

    <div v-else-if="entries.length === 0" class="empty no-print">
      <p>错题本还是空的，没有可打印的字。</p>
      <RouterLink to="/wrongbook" class="btn btn-primary">去看错题本</RouterLink>
    </div>

    <article v-else class="sheet">
      <header class="sheet-head">
        <h2 class="sheet-title">错题描红练习</h2>
        <p class="sheet-meta">姓名：____________　日期：____月____日　共 {{ entries.length }} 字</p>
      </header>

      <section v-for="(group, gi) in groups" :key="gi" class="sheet-group">
        <h3 class="group-title">{{ group.title }}</h3>
        <div class="char-rows">
          <div v-for="entry in group.list" :key="entry.char" class="char-row">
            <div class="pinyin">{{ pinyinOf(entry) }}</div>
            <div class="grids">
              <!-- 描红格：浅灰范字 -->
              <div class="grid trace">
                <span class="grid-char is-faint">{{ entry.char }}</span>
              </div>
              <!-- 临摹空格 -->
              <div v-for="slot in copySlots" :key="slot" class="grid">
                <span class="grid-cross" aria-hidden="true"></span>
              </div>
            </div>
            <div class="write-lines">
              <span class="line"></span>
              <span class="line"></span>
            </div>
          </div>
        </div>
      </section>
    </article>
  </div>
</template>

<style scoped>
.print-page {
  max-width: 900px;
  margin: 0 auto;
}

.print-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-5);
  margin-bottom: var(--space-7);
}

.toolbar-title {
  margin: 0;
  font-size: var(--fs-22);
  font-weight: 600;
}

.toolbar-lead {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: var(--fs-14);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.copies-label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--fs-14);
  color: var(--muted);
}

.copies-select {
  min-height: var(--tap-sm);
  padding: 0 var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--card);
  font-size: var(--fs-14);
}

.print-toolbar .btn {
  min-height: var(--tap-md);
  padding: 0 var(--space-5);
  font-size: var(--fs-14);
  text-decoration: none;
}

.print-error {
  color: var(--accent);
  font-size: var(--fs-14);
}

.empty {
  padding: 28px 20px;
  text-align: center;
  color: var(--muted);
}

.empty .btn {
  display: inline-block;
  margin-top: var(--space-4);
}

/* ===== 打印纸（屏幕上也以白纸样式呈现） ===== */
.sheet {
  background: #fff;
  color: #000;
  padding: 24px 28px 32px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-note);
}

.sheet-head {
  border-bottom: 2px solid #000;
  padding-bottom: 10px;
  margin-bottom: 16px;
}

.sheet-title {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  text-align: center;
  letter-spacing: 4px;
}

.sheet-meta {
  margin: 8px 0 0;
  font-size: 14px;
  text-align: center;
}

.sheet-group {
  margin-top: 18px;
}

.group-title {
  margin: 0 0 8px;
  padding: 4px 10px;
  background: #f0f0f0;
  font-size: 15px;
  font-weight: 600;
}

.char-rows {
  display: grid;
  gap: 10px;
}

.char-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 120px;
  align-items: center;
  gap: var(--space-4);
}

.pinyin {
  font-family: var(--pinyin);
  font-size: 18px;
  text-align: center;
  color: #000;
}

.grids {
  display: flex;
  gap: 8px;
}

/* 田字格：赭红实线外框 + 虚线十字 */
.grid {
  position: relative;
  width: 72px;
  height: 72px;
  flex: 0 0 auto;
  border: 1.5px solid #c0392b;
  background: #fff;
}

.grid-cross {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(to right, transparent calc(50% - 0.5px), #d98878 calc(50% - 0.5px), #d98878 calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    linear-gradient(to bottom, transparent calc(50% - 0.5px), #d98878 calc(50% - 0.5px), #d98878 calc(50% + 0.5px), transparent calc(50% + 0.5px));
}

.grid-char {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-family: var(--kai);
  font-size: 52px;
  line-height: 1;
  z-index: 1;
}

.grid-char.is-faint {
  color: #c9c9c9;
}

.write-lines {
  display: grid;
  gap: 14px;
}

.write-lines .line {
  display: block;
  height: 0;
  border-bottom: 1px solid #999;
}

@media (max-width: 639px) {
  .sheet {
    padding: 16px 12px 20px;
  }

  .char-row {
    grid-template-columns: 34px minmax(0, 1fr);
    grid-template-rows: auto auto;
    gap: 6px var(--space-3);
  }

  .write-lines {
    grid-column: 2;
    margin-top: 2px;
  }

  .grid {
    width: 56px;
    height: 56px;
  }

  .grid-char {
    font-size: 40px;
  }

  .grids {
    gap: 6px;
    flex-wrap: wrap;
  }
}

@media print {
  @page {
    size: A4;
    margin: 14mm;
  }

  html,
  body {
    background: #fff !important;
  }

  .no-print {
    display: none !important;
  }

  .print-page {
    max-width: none;
    margin: 0;
  }

  .sheet {
    border: 0;
    box-shadow: none;
    padding: 0;
    border-radius: 0;
  }

  .sheet-group,
  .char-row {
    break-inside: avoid;
    page-break-inside: avoid;
  }
}
</style>
