<script setup lang="ts">
import { autoPinyin } from '../pinyin'
import type { CharEntry } from '../types'

// wrap：在手机上也排成多行（字库页），否则在窄屏上横向滚动（学字页）
defineProps<{ chars: readonly CharEntry[]; modelValue: string | null; wrong: readonly string[]; wrap?: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
</script>

<template>
  <div class="char-grid" :class="{ 'is-wrap': wrap }" role="listbox" aria-label="生字列表">
    <button
      v-for="item in chars"
      :key="item.char"
      type="button"
      class="char-chip"
      :class="[`is-${item.status}`, `is-${item.level}`, { 'is-active': item.char === modelValue, 'is-wrong': wrong.includes(item.char) }]"
      role="option"
      :aria-selected="item.char === modelValue"
      :aria-label="`${item.char}，${item.level === 'write' ? '要求会写' : '只要认识'}${wrong.includes(item.char) ? '，在错题本里' : ''}`"
      @click="emit('update:modelValue', item.char)"
    >
      <span v-if="wrong.includes(item.char)" class="char-chip-wrong" aria-hidden="true">错</span>
      <span class="char-chip-pinyin">{{ item.pinyin ?? autoPinyin(item.char) }}</span>
      <span class="char-chip-char">{{ item.char }}</span>
      <span class="char-chip-level">{{ item.level === 'write' ? '会写' : '认读' }}</span>
    </button>
  </div>
</template>

<style scoped>
.char-grid {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 8px 2px 8px 6px;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
}

.char-grid.is-wrap {
  display: grid;
  grid-template-columns: repeat(auto-fill, 64px);
  gap: 8px;
  overflow: visible;
}

.char-chip {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 64px;
  padding: 6px 0 6px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  transition: border-color 0.15s, background-color 0.15s;
}

.char-chip:hover {
  border-color: #cfc8b8;
}

.char-chip.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.char-chip-pinyin {
  font-size: 12px;
  line-height: 1.2;
  color: var(--muted);
}

.char-chip-char {
  font-family: var(--kai);
  font-size: 32px;
  line-height: 1.15;
}

.char-chip.is-learning .char-chip-char,
.char-chip.is-learned .char-chip-char {
  color: var(--accent);
}

.char-chip-wrong {
  position: absolute;
  top: -5px;
  left: -5px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--amber);
  color: #fff;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.char-chip-level {
  margin-top: 2px;
  padding: 0 6px;
  border-radius: 999px;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
}

.char-chip.is-write .char-chip-level {
  background: var(--accent-soft);
  color: var(--accent);
}

.char-chip.is-active.is-write .char-chip-level {
  background: var(--accent);
  color: var(--on-accent);
}

.char-chip.is-recognize .char-chip-level {
  background: var(--green-soft);
  color: var(--green);
}

.char-chip.is-learning::after,
.char-chip.is-learned::after {
  content: '';
  position: absolute;
  right: 6px;
  top: 6px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.char-chip.is-learning::after {
  background: var(--amber);
}

.char-chip.is-learned::after {
  background: var(--green);
}

@media (min-width: 900px) {
  .char-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, 64px);
    gap: 8px;
    overflow: visible;
  }
}
</style>
