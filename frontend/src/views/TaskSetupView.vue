<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import BookPicker from '../components/BookPicker.vue'
import { autoPinyin } from '../pinyin'
import { ALL_SCOPE, scopeCharsMulti, scopeOptions } from '../scope'
import { store } from '../store'
import { taskActions } from '../taskSession'

type TriState = 'all' | 'yes' | 'no'

const TRI: Array<{ value: TriState; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'yes', label: '会' },
  { value: 'no', label: '不会' },
]

const router = useRouter()

const scopeIds = ref<string[]>([ALL_SCOPE])
const scopePanelOpen = ref(false)
const readFilter = ref<TriState>('all')
const writeFilter = ref<TriState>('all')
const wrongOnly = ref(false)
const selected = ref<Set<string>>(new Set())
/** 预设 15 / 20 分钟，也可以自己填分钟数 */
const minutes = ref(15)
const customMinutes = ref('')
const error = ref('')

const options = computed(() => (store.book ? scopeOptions(store.book) : []))
const scopes = computed(() => {
  if (scopeIds.value.length === 0) return [ALL_SCOPE]
  const allowed = new Set(options.value.map((item) => item.value))
  const picked = scopeIds.value.filter((value) => allowed.has(value))
  return picked.length > 0 ? picked : [ALL_SCOPE]
})
const candidates = computed(() => {
  if (!store.book) return []
  const list = scopeCharsMulti(store.book, scopes.value).filter((item) => {
    if (readFilter.value === 'yes' && !item.known) return false
    if (readFilter.value === 'no' && item.known) return false
    if (writeFilter.value === 'yes' && !item.written) return false
    if (writeFilter.value === 'no' && item.written) return false
    if (wrongOnly.value && !store.wrongChars.includes(item.char)) return false
    return true
  })
  // 同一个字在不同课里可能出现两次，按字去重
  return [...new Map(list.map((item) => [item.char, item])).values()]
})

// 换了范围或筛选条件后，默认全选当前候选，孩子可以再点掉不要的字
watch(
  candidates,
  (list) => {
    selected.value = new Set(list.map((item) => item.char))
  },
  { immediate: true },
)

const scopeTitle = computed(() => {
  if (scopes.value.length === 1) return options.value.find((item) => item.value === scopes.value[0])?.title ?? '全部生字'
  return `已选 ${scopes.value.length} 项`
})

const effectiveMinutes = computed(() => {
  // type="number" 上 v-model 会把值转成 number，空串时是 ''
  const raw = String(customMinutes.value).trim()
  const custom = Number(raw)
  return raw !== '' && Number.isFinite(custom) && custom > 0 ? custom : minutes.value
})

function toggleScope(value: string): void {
  if (value === ALL_SCOPE) {
    scopeIds.value = scopeIds.value.includes(ALL_SCOPE) ? [] : [ALL_SCOPE]
    return
  }
  const rest = scopeIds.value.filter((item) => item !== ALL_SCOPE)
  scopeIds.value = rest.includes(value) ? rest.filter((item) => item !== value) : [...rest, value]
}

function toggleChar(char: string): void {
  const next = new Set(selected.value)
  if (next.has(char)) next.delete(char)
  else next.add(char)
  selected.value = next
}

function start(): void {
  error.value = ''
  if (selected.value.size === 0) {
    error.value = '请至少选一个字'
    return
  }
  const total = effectiveMinutes.value
  if (!Number.isFinite(total) || total <= 0) {
    error.value = '学习时长要大于 0 分钟'
    return
  }
  if (total > 240) {
    error.value = '一次最多学 240 分钟'
    return
  }
  // 按课本顺序排好，学习时从左到右
  const chars = candidates.value.filter((item) => selected.value.has(item.char)).map((item) => item.char)
  taskActions.start(chars, Math.round(total * 60))
  void router.push('/task/run')
}
</script>

<template>
  <div v-if="!store.ready" class="empty card">正在加载…</div>
  <div v-else-if="store.learners.length === 0" class="empty card">
    <p>还没有添加孩子，请先到“设置”里添加一个。</p>
    <RouterLink to="/settings" class="btn btn-primary">去设置</RouterLink>
  </div>
  <div v-else-if="!store.book" class="empty card">还没有课本数据，请先到“设置”里导入生字表。</div>

  <div v-else class="setup">
    <header class="setup-head">
      <h1 class="setup-title">学习任务</h1>
      <p class="setup-sub">选好要学的字和时长，开始一段专心识字的时间。到时间后会显示这次学了哪些字。</p>
    </header>

    <section class="card block">
      <h2 class="block-title">第一步 · 选择要学的字</h2>

      <div class="books"><BookPicker /></div>

      <div class="scope-field">
        <span class="scope-label">字库范围</span>
        <button type="button" class="scope-toggle" :aria-expanded="scopePanelOpen" @click="scopePanelOpen = !scopePanelOpen">
          <span>{{ scopeTitle }}</span>
          <span class="scope-caret" :class="{ 'is-open': scopePanelOpen }" aria-hidden="true">▾</span>
        </button>
      </div>

      <div v-if="scopePanelOpen" class="scope-panel">
        <div class="scope-panel-head">
          <button type="button" class="link-btn" @click="scopeIds = [ALL_SCOPE]">全选（整册）</button>
          <button type="button" class="link-btn" @click="scopeIds = []">清空</button>
        </div>
        <div class="scope-options">
          <label v-for="item in options" :key="item.value" class="scope-option">
            <input type="checkbox" :value="item.value" :checked="scopes.includes(item.value)" @change="toggleScope(item.value)" />
            <span class="scope-option-label">{{ item.label }}</span>
            <span class="scope-option-count">{{ item.count }}</span>
          </label>
        </div>
      </div>

      <div class="filter-groups">
        <div class="filter-group">
          <span class="filter-label">会读</span>
          <button
            v-for="item in TRI"
            :key="`read-${item.value}`"
            type="button"
            class="filter-btn"
            :class="{ 'is-active': readFilter === item.value }"
            @click="readFilter = item.value"
          >{{ item.label }}</button>
        </div>
        <div class="filter-group">
          <span class="filter-label">会写</span>
          <button
            v-for="item in TRI"
            :key="`write-${item.value}`"
            type="button"
            class="filter-btn"
            :class="{ 'is-active': writeFilter === item.value }"
            @click="writeFilter = item.value"
          >{{ item.label }}</button>
        </div>
        <button type="button" class="filter-btn" :class="{ 'is-active': wrongOnly }" @click="wrongOnly = !wrongOnly">只看错题本</button>
      </div>

      <p class="pick-hint">点字选入任务（左上角✓为已选）；卡片上方右侧绿点是已会写、蓝点是已会读。</p>
      <div class="pick-head">
        <span>候选 {{ candidates.length }} 个字，已选 <strong>{{ selected.size }}</strong> 个</span>
        <span class="pick-actions">
          <button type="button" class="link-btn" @click="selected = new Set(candidates.map((item) => item.char))">全选</button>
          <button type="button" class="link-btn" @click="selected = new Set()">清空</button>
        </span>
      </div>
      <div v-if="candidates.length === 0" class="pick-empty">这个条件下没有字，放宽范围或筛选再试试。</div>
      <div v-else class="pick-grid">
        <button
          v-for="item in candidates"
          :key="item.char"
          type="button"
          class="pick-chip"
          :class="[{ 'is-picked': selected.has(item.char), 'is-known': item.known, 'is-written': item.written }, `is-${item.level}`]"
          :aria-pressed="selected.has(item.char)"
          :aria-label="`${item.char}，${item.level === 'write' ? '要求会写' : '认读字'}${item.known ? '，已会读' : ''}${item.written ? '，已会写' : ''}${selected.has(item.char) ? '，已选入任务' : ''}`"
          @click="toggleChar(item.char)"
        >
          <span v-if="selected.has(item.char)" class="pick-check" aria-hidden="true">✓</span>
          <span v-if="item.written" class="pick-flag is-write" title="已会写" aria-hidden="true"></span>
          <span v-if="item.known" class="pick-flag is-read" title="已会读" aria-hidden="true"></span>
          <span class="pick-pinyin">{{ item.pinyin ?? autoPinyin(item.char) }}</span>
          <span class="pick-char">{{ item.char }}</span>
          <span class="pick-level">{{ item.level === 'write' ? '会写' : '认读' }}</span>
        </button>
      </div>
    </section>

    <section class="card block">
      <h2 class="block-title">第二步 · 选择学习时长</h2>
      <div class="durations">
        <button type="button" class="duration-btn" :class="{ 'is-active': !customMinutes && minutes === 15 }" @click="minutes = 15; customMinutes = ''">15 分钟</button>
        <button type="button" class="duration-btn" :class="{ 'is-active': !customMinutes && minutes === 20 }" @click="minutes = 20; customMinutes = ''">20 分钟</button>
        <label class="custom-duration">
          <span>自定义</span>
          <input v-model="customMinutes" type="number" min="1" max="240" step="1" inputmode="numeric" placeholder="分钟" />
        </label>
      </div>
      <p class="block-hint">这次大约学 {{ effectiveMinutes || 0 }} 分钟。切到其他应用时暂停计时，回来继续。</p>
    </section>

    <div v-if="error" class="form-error">{{ error }}</div>
    <div class="setup-foot">
      <button type="button" class="btn btn-primary start-btn" :disabled="selected.size === 0" @click="start">开始任务</button>
    </div>
  </div>
</template>

<style scoped>
.setup { display: grid; gap: var(--space-7); }
.setup-head { margin-bottom: 2px; }
.setup-title { margin: 0; font-size: var(--fs-22); font-weight: 700; }
.setup-sub { margin: 4px 0 0; font-size: var(--fs-14); color: var(--muted); }
.block { display: grid; gap: var(--space-6); padding: 18px 20px; }
.block-title { margin: 0; font-size: var(--fs-16); font-weight: 600; }
.block-hint { margin: 0; font-size: var(--fs-14); color: var(--muted); }
.books { display: flex; flex-wrap: wrap; gap: var(--space-5); }
.scope-field, .scope-panel-head, .filter-groups, .filter-group { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); }
.scope-field { gap: var(--space-4); }
.scope-label, .filter-label { font-size: var(--fs-14); color: var(--muted); }
.scope-toggle { flex: 1; min-width: 0; min-height: 42px; display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: 0 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); font-size: var(--fs-16); text-align: left; }
.scope-caret { color: var(--muted); transition: transform 160ms ease; }
.scope-caret.is-open { transform: rotate(180deg); }
.scope-panel { display: grid; gap: var(--space-4); padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; }
.link-btn { min-height: 30px; padding: 0 4px; border: 0; background: transparent; color: var(--accent); font-size: var(--fs-14); }
.scope-options { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--space-2) var(--space-6); max-height: 240px; overflow-y: auto; }
.scope-option { display: flex; align-items: center; gap: var(--space-3); min-width: 0; font-size: var(--fs-14); }
.scope-option input { accent-color: var(--accent); }
.scope-option-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.scope-option-count { font-size: var(--fs-13); color: var(--muted); }
.filter-btn { min-height: 36px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); font-size: var(--fs-14); color: var(--muted); }
.filter-btn.is-active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.pick-hint { margin: 0; font-size: var(--fs-13); color: var(--muted); }
.pick-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-3); font-size: var(--fs-14); color: var(--muted); }
.pick-actions { display: inline-flex; gap: var(--space-5); }
.pick-empty { padding: 16px; text-align: center; color: var(--muted); font-size: var(--fs-14); }
.pick-grid { display: grid; grid-template-columns: repeat(auto-fill, 64px); gap: var(--space-3); }
.pick-chip { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 64px; min-height: 84px; padding: 6px 0; border: 2px solid var(--line); border-radius: 12px; background: var(--card); }
/* 选入任务用绿色勾选表示，不用红色（红色看起来像报错） */
.pick-chip.is-picked { border-color: var(--green); background: var(--green-soft); }
.pick-check { position: absolute; top: -7px; left: -6px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--green); color: var(--on-accent); font-size: var(--fs-13); font-weight: 700; line-height: 1; }
/* 状态点放在卡片上方，和左上角✓对称，避免压住拼音 */
.pick-flag { position: absolute; top: -5px; width: 9px; height: 9px; border-radius: 50%; border: 1px solid var(--bg); }
.pick-flag.is-read { right: 19px; background: var(--read); }
.pick-flag.is-write { right: 6px; background: var(--green); }
.pick-pinyin { font-size: var(--fs-11); line-height: 1.2; color: var(--muted); }
.pick-char { font-family: var(--kai); font-size: var(--fs-30); line-height: 1.2; }
.pick-level { margin-top: 2px; padding: 0 6px; border-radius: 999px; font-size: var(--fs-11); line-height: 16px; }
.pick-chip.is-write .pick-level { background: var(--accent-soft); color: var(--accent); }
.pick-chip.is-recognize .pick-level { background: var(--green-soft); color: var(--green); }
.durations { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-4); }
.duration-btn { min-height: var(--tap-lg); padding: 0 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); font-size: var(--fs-16); color: var(--muted); }
.duration-btn.is-active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.custom-duration { display: inline-flex; align-items: center; gap: var(--space-3); font-size: var(--fs-14); color: var(--muted); }
.custom-duration input { width: 90px; min-height: var(--tap-lg); padding: 0 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); font-size: var(--fs-16); }
.form-error { padding: 10px 14px; border-radius: 12px; background: var(--amber-soft, var(--accent-soft)); color: var(--accent); font-size: var(--fs-14); }
.setup-foot { display: flex; justify-content: flex-end; }
.start-btn { min-height: 48px; padding: 0 28px; font-size: var(--fs-17); }
.empty { padding: 24px; text-align: center; }
.empty p { margin: 0 0 16px; }
@media (max-width: 639px) {
  .block { gap: var(--space-5); padding: 14px 14px 16px; }
  .scope-options { grid-template-columns: 1fr; }
  .pick-grid { grid-template-columns: repeat(auto-fill, 58px); gap: var(--space-2); }
  .pick-chip { width: 58px; }
}
</style>
