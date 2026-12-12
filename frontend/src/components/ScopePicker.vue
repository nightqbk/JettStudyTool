<script setup lang="ts">
import { computed, ref } from 'vue'
import { ALL_SCOPE, normalizeScopes, scopeTree, type ScopeNode } from '../scope'
import { store } from '../store'

/** v-model 传范围 id 数组；title 由使用方计算后传入，显示在触发按钮上 */
const props = defineProps<{
  modelValue: string[]
  title: string
  label?: string
}>()
const emit = defineEmits<{
  'update:modelValue': [value: string[]]
}>()

const panelOpen = ref(false)
const query = ref('')
const collapsed = ref<Set<string>>(new Set())

const nodes = computed<ScopeNode[]>(() => (store.book ? scopeTree(store.book) : []))
const allNode = computed(() => nodes.value.find((node) => node.kind === 'all') ?? null)

/** 选中态统一按“整册 或 课文 id 集合”判断，单元传进来的 unit:N 先展开 */
const effective = computed(() => (store.book ? normalizeScopes(store.book, props.modelValue) : []))
const isAll = computed(() => effective.value.includes(ALL_SCOPE))
const picked = computed(() => new Set(effective.value))

function pickedCount(ids: string[]): number {
  return ids.filter((id) => picked.value.has(id)).length
}

type UnitState = 'none' | 'some' | 'all'
function unitState(unit: ScopeNode): UnitState {
  const count = pickedCount(unit.lessonIds)
  if (count === 0) return 'none'
  return count === unit.lessonIds.length ? 'all' : 'some'
}

function lessonOn(id: string): boolean {
  return picked.value.has(id)
}

/** 搜索：单元名命中带出整个单元；课文名命中则带出所属单元并只留命中的课文 */
const filtered = computed(() => {
  const keyword = query.value.trim().toLocaleLowerCase()
  const units = nodes.value.filter((node) => node.kind === 'unit')
  if (!keyword) return units
  const result: ScopeNode[] = []
  for (const node of units) {
    if (node.label.toLocaleLowerCase().includes(keyword)) {
      result.push(node)
      continue
    }
    const children = (node.children ?? []).filter((child) =>
      child.label.toLocaleLowerCase().includes(keyword),
    )
    if (children.length) result.push({ ...node, children })
  }
  return result
})

const searching = computed(() => query.value.trim().length > 0)

function isCollapsed(id: string): boolean {
  return !searching.value && collapsed.value.has(id)
}

function toggleCollapse(id: string): void {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
}

function emitScopes(next: string[]): void {
  emit('update:modelValue', next)
}

/** 整册与具体范围互斥：再点一次整册等于清空 */
function toggleAll(): void {
  emitScopes(isAll.value ? [] : [ALL_SCOPE])
}

/** 勾单元 = 加入它全部课文；取消单元 = 移除它全部课文；半选时点一下补齐 */
function toggleUnit(unit: ScopeNode): void {
  const rest = isAll.value ? [] : effective.value.filter((id) => id !== ALL_SCOPE)
  const next = new Set(rest)
  if (unitState(unit) === 'all') {
    for (const id of unit.lessonIds) next.delete(id)
  } else {
    for (const id of unit.lessonIds) next.add(id)
  }
  emitScopes([...next])
}

/** 单独取消一课：单元随即变半选，且这一课真的被排除 */
function toggleLesson(id: string): void {
  const rest = isAll.value ? [] : effective.value.filter((item) => item !== ALL_SCOPE)
  const next = new Set(rest)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  emitScopes([...next])
}

function selectAll(): void {
  emitScopes([ALL_SCOPE])
}

function clearAll(): void {
  emitScopes([])
}
</script>

<template>
  <div class="scope-picker">
    <div class="scope-field">
      <span class="scope-label">{{ label ?? '字库范围' }}</span>
      <button type="button" class="scope-toggle" :aria-expanded="panelOpen" @click="panelOpen = !panelOpen">
        <span>{{ title }}</span>
        <span class="scope-caret" :class="{ 'is-open': panelOpen }" aria-hidden="true">▾</span>
      </button>
    </div>

    <div v-if="panelOpen" class="scope-panel">
      <div class="scope-panel-head">
        <label class="scope-search">
          <span aria-hidden="true">⌕</span>
          <input v-model="query" type="search" placeholder="搜索单元或课文" aria-label="搜索单元或课文" />
        </label>
        <div class="scope-actions">
          <button type="button" class="link-btn" @click="selectAll">全选（整册）</button>
          <button type="button" class="link-btn" @click="clearAll">清空</button>
        </div>
      </div>

      <div class="scope-list">
        <label v-if="allNode && !searching" class="scope-row is-all">
          <input type="checkbox" :checked="isAll" @change="toggleAll" />
          <span class="scope-row-label">{{ allNode.label }}</span>
          <span class="scope-row-count">{{ allNode.count }} 字</span>
        </label>

        <div v-for="unit in filtered" :key="unit.value" class="scope-unit">
          <div class="scope-row is-unit">
            <button
              type="button"
              class="scope-fold"
              :aria-label="`${isCollapsed(unit.value) ? '展开' : '折叠'}${unit.label}`"
              :aria-expanded="!isCollapsed(unit.value)"
              @click="toggleCollapse(unit.value)"
            >{{ isCollapsed(unit.value) ? '▸' : '▾' }}</button>
            <label class="scope-unit-main">
              <input
                type="checkbox"
                :checked="unitState(unit) === 'all'"
                :indeterminate.prop="unitState(unit) === 'some'"
                :aria-label="`选择${unit.label}整个单元`"
                @change="toggleUnit(unit)"
              />
              <span class="scope-row-label">{{ unit.label }}</span>
              <span class="scope-unit-tag">单元</span>
              <span class="scope-row-count">{{ unit.children?.length ?? 0 }} 课 · {{ unit.count }} 字</span>
            </label>
          </div>
          <div v-if="!isCollapsed(unit.value)" class="scope-children">
            <label v-for="lesson in unit.children" :key="lesson.value" class="scope-row is-lesson">
              <input type="checkbox" :checked="lessonOn(lesson.value)" :aria-label="`选择${lesson.label}`" @change="toggleLesson(lesson.value)" />
              <span class="scope-row-label">{{ lesson.label }}</span>
              <span class="scope-row-count">{{ lesson.count }} 字</span>
            </label>
          </div>
        </div>

        <p v-if="filtered.length === 0" class="scope-empty">没有找到匹配的单元或课文</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.scope-picker {
  display: grid;
  gap: var(--space-4);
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
  border-radius: var(--radius-lg);
  background: var(--card);
  font-size: var(--fs-16);
  text-align: left;
}

.scope-caret {
  flex: 0 0 auto;
  color: var(--muted);
  transition: transform var(--motion-fast) ease;
}

.scope-caret.is-open {
  transform: rotate(180deg);
}

.scope-panel {
  display: grid;
  gap: var(--space-4);
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--card);
}

.scope-panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.scope-search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 1 1 220px;
  min-height: var(--tap-md);
  padding: 0 var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--input-bg);
  color: var(--muted);
  font-size: var(--fs-16);
}

.scope-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ink);
  font-size: var(--fs-16);
}

.scope-actions {
  display: flex;
  gap: var(--space-5);
}

.link-btn {
  min-height: var(--tap-sm);
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: var(--fs-14);
}

.scope-list {
  display: grid;
  gap: 2px;
  max-height: 320px;
  overflow-y: auto;
}

.scope-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: var(--tap-sm);
  padding: 4px var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--fs-14);
  cursor: pointer;
}

.scope-row input {
  flex: 0 0 auto;
  accent-color: var(--accent);
}

.scope-row-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scope-row-count {
  flex: 0 0 auto;
  font-size: var(--fs-13);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.scope-row.is-all {
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  padding-bottom: var(--space-3);
  margin-bottom: var(--space-2);
  font-weight: 600;
}

.scope-row.is-unit {
  background: var(--surface);
  gap: var(--space-2);
}

.scope-fold {
  flex: 0 0 auto;
  width: 22px;
  min-height: var(--tap-sm);
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-13);
}

.scope-unit-main {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.scope-unit-tag {
  flex: 0 0 auto;
  padding: 0 var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: var(--fs-11);
  font-weight: 600;
}

.scope-children {
  display: grid;
  gap: 2px;
  margin: var(--space-1) 0 var(--space-2) var(--space-6);
  padding-left: var(--space-4);
  border-left: 2px solid var(--line);
}

.scope-row.is-lesson {
  min-height: 32px;
}

.scope-empty {
  margin: var(--space-4) 0;
  text-align: center;
  font-size: var(--fs-14);
  color: var(--muted);
}

@media (max-width: 639px) {
  .scope-list {
    max-height: 280px;
  }

  .scope-panel-head {
    align-items: stretch;
  }

  .scope-search {
    flex-basis: 100%;
  }
}
</style>
