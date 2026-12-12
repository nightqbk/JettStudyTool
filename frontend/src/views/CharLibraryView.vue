<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BookPicker from '../components/BookPicker.vue'
import CharGrid from '../components/CharGrid.vue'
import { ALL_SCOPE, scopeChars, scopeOptions } from '../scope'
import { store } from '../store'

type Filter = 'all' | 'todo' | 'learned' | 'wrong'

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'todo', label: '还没学会' },
  { value: 'learned', label: '已学会' },
  { value: 'wrong', label: '错题本' },
]

const route = useRoute()
const router = useRouter()
const scopeId = ref(typeof route.query.scope === 'string' ? route.query.scope : ALL_SCOPE)
const filter = ref<Filter>('all')

const options = computed(() => (store.book ? scopeOptions(store.book) : []))
const scope = computed(() => (options.value.some((item) => item.value === scopeId.value) ? scopeId.value : ALL_SCOPE))
const chars = computed(() => (store.book ? scopeChars(store.book, scope.value) : []))
const learnedCount = computed(() => chars.value.filter((item) => item.status === 'learned').length)
const shown = computed(() => {
  switch (filter.value) {
    case 'todo':
      return chars.value.filter((item) => item.status !== 'learned')
    case 'learned':
      return chars.value.filter((item) => item.status === 'learned')
    case 'wrong':
      return chars.value.filter((item) => store.wrongChars.includes(item.char))
    default:
      return chars.value
  }
})

watch(
  () => store.bookId,
  () => {
    scopeId.value = ALL_SCOPE
  },
)

// 点一个字，回到学字页面学它，并保持在现在看的范围里
function open(char: string): void {
  void router.push({ path: '/', query: { char, scope: scope.value } })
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

    <label class="scope-field">
      <span class="scope-label">字库范围</span>
      <select class="lesson-select" :value="scope" aria-label="选择字库范围" @change="scopeId = ($event.target as HTMLSelectElement).value">
        <option v-for="item in options" :key="item.value" :value="item.value">{{ item.label }}</option>
      </select>
    </label>

    <div class="filters" role="group" aria-label="按掌握情况筛选">
      <button
        v-for="item in FILTERS"
        :key="item.value"
        type="button"
        class="filter-btn"
        :class="{ 'is-active': filter === item.value }"
        :aria-pressed="filter === item.value"
        @click="filter = item.value"
      >
        {{ item.label }}
      </button>
    </div>

    <header class="library-head">
      <h2 class="library-title">{{ options.find((item) => item.value === scope)?.title ?? '全部生字' }}</h2>
      <p class="library-summary">
        共 {{ chars.length }} 个字，已学会 {{ learnedCount }} 个
        <span class="legend"><i class="legend-dot is-write"></i>会写<i class="legend-dot is-recognize"></i>认读</span>
      </p>
    </header>

    <div v-if="shown.length === 0" class="empty card">{{ chars.length === 0 ? '这个范围里还没有生字' : '没有符合这个条件的字' }}</div>
    <CharGrid v-else :chars="shown" :model-value="null" :wrong="store.wrongChars" wrap @update:model-value="open" />

    <p class="library-hint">点一个字去学它；生字下方标着“会写”或“认读”，带“错”标记的字在错题本里。</p>
  </div>
</template>

<style scoped>
.library {
  display: grid;
  gap: 16px;
}

.books {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.scope-field {
  display: flex;
  align-items: center;
  gap: 10px;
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
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  font-size: 17px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.filter-btn {
  min-height: 38px;
  padding: 0 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  font-size: 15px;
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
  font-size: 17px;
  font-weight: 600;
}

.library-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin: 2px 0 0;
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

.library-hint {
  margin: 0;
  font-size: 14px;
  color: var(--muted);
}

.empty {
  padding: 24px;
  text-align: center;
}

.empty p {
  margin: 0 0 16px;
}
</style>
