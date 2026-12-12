<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { fetchWrongBook } from '../api'
import { autoPinyin } from '../pinyin'
import { REQUIRED_STREAK } from '../quiz'
import { store, storeActions } from '../store'
import type { WrongEntry } from '../types'

const entries = ref<WrongEntry[]>([])
const loading = ref(true)
const error = ref('')
/** 正在移出的字，用来禁用对应的按钮 */
const removing = ref<string | null>(null)

async function load(): Promise<void> {
  if (store.learnerId === null) return
  const learnerId = store.learnerId
  loading.value = true
  error.value = ''
  try {
    const result = await fetchWrongBook(learnerId)
    // 切换孩子时，晚返回的旧数据不能覆盖新数据
    if (store.learnerId === learnerId) entries.value = result
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

// 按这个字最早出现的那一课分组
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

async function remove(entry: WrongEntry): Promise<void> {
  if (store.learnerId === null || removing.value) return
  removing.value = entry.char
  error.value = ''
  try {
    await storeActions.setWrong(store.learnerId, entry.char, false)
    entries.value = entries.value.filter((item) => item.char !== entry.char)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    removing.value = null
  }
}

/** 例如“答错 2 次，12月12日”或“手动加入，12月12日”。 */
function describe(entry: WrongEntry): string {
  const day = dayOf(entry.lastWrongAt)
  const count = entry.wrongCount > 0 ? `答错 ${entry.wrongCount} 次` : '手动加入'
  return day ? `${count}，${day}` : count
}

function dayOf(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}月${date.getDate()}日`
}

onMounted(load)
watch(() => store.learnerId, load)
</script>

<template>
  <div class="wrongbook">
    <div v-if="!store.ready || loading" class="empty card">正在加载…</div>

    <div v-else-if="store.learners.length === 0" class="empty card">
      <p>还没有添加孩子，请先到“设置”里添加一个。</p>
      <RouterLink to="/settings" class="btn btn-primary">去设置</RouterLink>
    </div>

    <section v-else-if="entries.length === 0" class="empty card">
      <h2 class="empty-title">错题本还是空的</h2>
      <p>做测验时答错的字会自动放到这里。学字的时候觉得哪个字难，也可以在字卡上点“加入错题本”。</p>
      <div class="empty-actions">
        <RouterLink to="/quiz" class="btn btn-primary">去做测验</RouterLink>
        <RouterLink to="/" class="btn">去学字</RouterLink>
      </div>
    </section>

    <template v-else>
      <header class="wrongbook-head">
        <div>
          <h2 class="wrongbook-title">错题本</h2>
          <p class="wrongbook-lead">
            一共 {{ entries.length }} 个字。答错的字会自动收进来，连续答对 {{ REQUIRED_STREAK }} 次会自动移出；也可以手动移出。
          </p>
        </div>
        <div class="head-actions">
          <RouterLink to="/wrongbook/print" class="btn">打印练习纸</RouterLink>
          <RouterLink to="/quiz?scope=wrong" class="btn btn-primary">练习错题本</RouterLink>
        </div>
      </header>

      <p v-if="error" class="wrongbook-error">{{ error }}</p>

      <section v-for="group in groups" :key="group.title" class="card group">
        <h3 class="group-title">{{ group.title }}</h3>
        <ul class="items">
          <li v-for="entry in group.list" :key="entry.char" class="item">
            <RouterLink :to="{ path: '/', query: { char: entry.char } }" class="item-char" :aria-label="`去学“${entry.char}”`">{{ entry.char }}</RouterLink>
            <div class="item-info">
              <span class="item-pinyin">{{ entry.pinyin ?? autoPinyin(entry.char) }}</span>
              <span class="item-level" :class="`is-${entry.level}`">{{ entry.level === 'write' ? '会写' : '认读' }}</span>
              <span class="item-meta">{{ describe(entry) }}</span>
              <span v-if="entry.correctStreak > 0" class="item-meta is-streak">已连续答对 {{ entry.correctStreak }} / {{ REQUIRED_STREAK }} 次</span>
            </div>
            <div class="item-actions">
              <RouterLink :to="{ path: '/', query: { char: entry.char } }" class="btn btn-study">去学字</RouterLink>
              <button type="button" class="btn" :disabled="removing !== null" @click="remove(entry)">{{ removing === entry.char ? '移出中…' : '移出' }}</button>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.wrongbook {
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

.wrongbook-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-5);
}

.wrongbook-title {
  margin: 0;
  font-size: var(--fs-20);
  font-weight: 600;
}

.wrongbook-lead {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: var(--fs-14);
}

.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.head-actions .btn {
  min-height: var(--tap-md);
  padding: 0 var(--space-5);
  font-size: var(--fs-14);
  text-decoration: none;
}

.wrongbook-error {
  margin: 0;
  color: var(--accent);
  font-size: var(--fs-14);
}

.group {
  padding: 14px 16px;
}

.group-title {
  margin: 0 0 10px;
  color: var(--muted);
  font-size: var(--fs-14);
  font-weight: 500;
}

.items {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-4);
}

.item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--space-1) var(--space-6);
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--surface);
}

.item-char {
  grid-row: span 2;
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  color: var(--ink);
  font-family: var(--kai);
  font-size: var(--fs-44);
  line-height: 1;
  text-decoration: none;
}

.item-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}

.item-pinyin {
  font-family: var(--pinyin);
  font-size: var(--fs-20);
}

.item-level {
  padding: 0 8px;
  border-radius: 999px;
  font-size: var(--fs-11);
  font-weight: 600;
  line-height: 18px;
}

.item-level.is-write {
  background: var(--accent-soft);
  color: var(--accent);
}

.item-level.is-recognize {
  background: var(--green-soft);
  color: var(--green);
}

.item-meta {
  color: var(--muted);
  font-size: var(--fs-13);
}

.item-meta.is-streak {
  color: var(--green);
  font-weight: 600;
}

.item-actions {
  display: flex;
  gap: var(--space-3);
}

.item-actions .btn {
  min-height: 36px;
  padding: 0 14px;
  font-size: var(--fs-14);
  text-decoration: none;
}

@media (min-width: 700px) {
  .items {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
