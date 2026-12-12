<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BookPicker from '../components/BookPicker.vue'
import CharGrid from '../components/CharGrid.vue'
import { ALL_SCOPE, lessonOf, scopeCharsMulti, scopeOptions } from '../scope'
import { store } from '../store'

type TriState = 'all' | 'yes' | 'no'

const TRI: Array<{ value: TriState; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'yes', label: '会' },
  { value: 'no', label: '不会' },
]

const route = useRoute()
const router = useRouter()

/** 路由里的 scope 参数可能是单个值，也可能是多个值 */
function initialScopes(): string[] {
  const raw = route.query.scope
  if (raw === undefined || raw === null) return [ALL_SCOPE]
  const list = Array.isArray(raw) ? raw : [raw]
  return list.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

const scopeIds = ref<string[]>(initialScopes())
const readFilter = ref<TriState>('all')
const writeFilter = ref<TriState>('all')
const wrongOnly = ref(false)
const scopePanelOpen = ref(false)

const options = computed(() => (store.book ? scopeOptions(store.book) : []))

/** 去掉当前课本里不存在的范围；如果参数全失效就回到整册，空选集则保持为空 */
const scopes = computed(() => {
  if (scopeIds.value.length === 0) return []
  const allowed = new Set(options.value.map((item) => item.value))
  const picked = scopeIds.value.filter((value) => allowed.has(value))
  return picked.length > 0 ? picked : [ALL_SCOPE]
})
const chars = computed(() => (store.book ? scopeCharsMulti(store.book, scopes.value) : []))
const knownCount = computed(() => chars.value.filter((item) => item.known).length)
const writtenCount = computed(() => chars.value.filter((item) => item.written).length)

/** 会读、会写两个维度同时生效，再叠加错题本开关 */
const shown = computed(() =>
  chars.value.filter((item) => {
    if (readFilter.value === 'yes' && !item.known) return false
    if (readFilter.value === 'no' && item.known) return false
    if (writeFilter.value === 'yes' && !item.written) return false
    if (writeFilter.value === 'no' && item.written) return false
    if (wrongOnly.value && !store.wrongChars.includes(item.char)) return false
    return true
  }),
)

watch(
  () => store.bookId,
  () => {
    scopeIds.value = [ALL_SCOPE]
  },
)

const scopeTitle = computed(() => {
  if (scopes.value.length === 0) return '未选择范围'
  if (scopes.value.length === 1) {
    return options.value.find((item) => item.value === scopes.value[0])?.title ?? '全部生字'
  }
  return `已选 ${scopes.value.length} 项`
})

/** “整册”和其他范围互斥：勾上整册就只留整册，勾具体范围就先去掉整册 */
function toggleScope(value: string): void {
  if (value === ALL_SCOPE) {
    scopeIds.value = scopeIds.value.includes(ALL_SCOPE) ? [] : [ALL_SCOPE]
    return
  }
  const rest = scopeIds.value.filter((item) => item !== ALL_SCOPE)
  scopeIds.value = rest.includes(value) ? rest.filter((item) => item !== value) : [...rest, value]
}

function selectAll(): void {
  scopeIds.value = [ALL_SCOPE]
}

function clearAll(): void {
  scopeIds.value = []
}

// 点一个字回到学字页面学它；学字页的范围是单选，这里按这个字所在的课文定位
function open(char: string): void {
  const scope = store.book ? (lessonOf(store.book, char) ?? ALL_SCOPE) : ALL_SCOPE
  void router.push({ path: '/', query: { char, scope } })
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

  <div v-else-if="store.book" class="library">
    <div class="books">
      <BookPicker />
    </div>

    <div class="scope-field">
      <span class="scope-label">字库范围</span>
      <button type="button" class="scope-toggle" :aria-expanded="scopePanelOpen" @click="scopePanelOpen = !scopePanelOpen">
        <span>{{ scopeTitle }}</span>
        <span class="scope-caret" :class="{ 'is-open': scopePanelOpen }" aria-hidden="true">▾</span>
      </button>
    </div>

    <div v-if="scopePanelOpen" class="scope-panel">
      <div class="scope-panel-head">
        <button type="button" class="link-btn" @click="selectAll">全选（整册）</button>
        <button type="button" class="link-btn" @click="clearAll">清空</button>
      </div>
      <div class="scope-options">
        <label v-for="item in options" :key="item.value" class="scope-option">
          <input type="checkbox" :value="item.value" :checked="scopes.includes(item.value)" @change="toggleScope(item.value)" />
          <span class="scope-option-label">{{ item.label }}</span>
          <span class="scope-option-count">{{ item.count }}</span>
        </label>
      </div>
    </div>

    <div class="filter-groups" role="group" aria-label="按掌握情况筛选">
      <div class="filter-group">
        <span class="filter-label">会读</span>
        <button
          v-for="item in TRI"
          :key="`read-${item.value}`"
          type="button"
          class="filter-btn"
          :class="{ 'is-active': readFilter === item.value }"
          :aria-pressed="readFilter === item.value"
          @click="readFilter = item.value"
        >
          {{ item.label }}
        </button>
      </div>
      <div class="filter-group">
        <span class="filter-label">会写</span>
        <button
          v-for="item in TRI"
          :key="`write-${item.value}`"
          type="button"
          class="filter-btn"
          :class="{ 'is-active': writeFilter === item.value }"
          :aria-pressed="writeFilter === item.value"
          @click="writeFilter = item.value"
        >
          {{ item.label }}
        </button>
      </div>
      <button
        type="button"
        class="filter-btn wrong-filter"
        :class="{ 'is-active': wrongOnly }"
        :aria-pressed="wrongOnly"
        @click="wrongOnly = !wrongOnly"
      >
        只看错题本
      </button>
    </div>

    <header class="library-head">
      <h2 class="library-title">{{ scopeTitle }}</h2>
      <p class="library-summary">
        共 {{ chars.length }} 个字，已会读 {{ knownCount }} 个，已会写 {{ writtenCount }} 个
        <span class="legend"><i class="legend-dot is-write"></i>会写<i class="legend-dot is-read"></i>会读</span>
      </p>
    </header>

    <div v-if="shown.length === 0" class="empty card">
      {{ scopes.length === 0 ? '还没有选择字库范围，点上面的“字库范围”勾选，或点“全选（整册）”' : (chars.length === 0 ? '这个范围里还没有生字' : '没有符合这个条件的字') }}
    </div>
    <CharGrid v-else :chars="shown" :model-value="null" :wrong="store.wrongChars" wrap @update:model-value="open" />

    <p class="library-hint">点一个字去学它；生字下方标着“会写”或“认读”，左上角带“错”的在错题本里；卡片上方右侧绿点表示已会写、蓝点表示已会读。</p>
  </div>
</template>

<style scoped>
.library {
  display: grid;
  gap: var(--space-7);
}

.books {
  display: flex;
  align-items: center;
  gap: var(--space-5);
  flex-wrap: wrap;
}

.scope-field {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  min-width: 0;
}

.scope-label {
  flex: 0 0 auto;
  font-size: var(--fs-14);
  color: var(--muted);
}

.scope-toggle {
  flex: 1;
  min-width: 0;
  min-height: var(--tap-lg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  font-size: var(--fs-16);
  text-align: left;
}

.scope-caret {
  flex: 0 0 auto;
  color: var(--muted);
  transition: transform 160ms ease;
}

.scope-caret.is-open {
  transform: rotate(180deg);
}

.scope-panel {
  display: grid;
  gap: var(--space-4);
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
}

.scope-panel-head {
  display: flex;
  gap: var(--space-7);
}

.link-btn {
  min-height: 30px;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: var(--fs-14);
}

.scope-options {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: var(--space-2) var(--space-6);
  max-height: 280px;
  overflow-y: auto;
}

.scope-option {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  font-size: var(--fs-14);
  cursor: pointer;
}

.scope-option input {
  flex: 0 0 auto;
  accent-color: var(--accent);
}

.scope-option-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scope-option-count {
  flex: 0 0 auto;
  font-size: var(--fs-13);
  color: var(--muted);
}

.filter-groups {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-7);
}

.filter-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.filter-label {
  font-size: var(--fs-14);
  color: var(--muted);
}

.filter-btn {
  min-height: 38px;
  padding: 0 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  font-size: var(--fs-15);
  color: var(--muted);
}

.filter-btn.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.library-head {
  margin-bottom: 4px;
}

.library-title {
  margin: 0;
  font-size: var(--fs-17);
  font-weight: 600;
}

.library-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-5);
  margin: 2px 0 0;
  font-size: var(--fs-14);
  color: var(--muted);
}

.legend {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

.legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.legend-dot.is-write {
  background: var(--green);
}

.legend-dot.is-read {
  background: var(--read);
}

.library-hint {
  margin: 0;
  font-size: var(--fs-14);
  color: var(--muted);
}

.empty {
  padding: 24px;
  text-align: center;
}

.empty p {
  margin: 0 0 16px;
}

@media (max-width: 639px) {
  .scope-options {
    grid-template-columns: 1fr;
    max-height: 240px;
  }

  .filter-btn {
    min-height: 36px;
    padding: 0 12px;
    font-size: var(--fs-14);
  }
}
</style>
