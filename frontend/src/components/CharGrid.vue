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
      :class="[{ 'is-known': item.known, 'is-written': item.written, 'is-active': item.char === modelValue, 'is-wrong': wrong.includes(item.char) }, `is-${item.level}`]"
      role="option"
      :aria-selected="item.char === modelValue"
      :aria-label="`${item.char}，${item.level === 'write' ? '要求会写' : '只要认识'}${item.known ? '，已会读' : ''}${item.written ? '，已会写' : ''}${wrong.includes(item.char) ? '，在错题本里' : ''}`"
      @click="emit('update:modelValue', item.char)"
    >
      <span v-if="wrong.includes(item.char)" class="char-chip-wrong" aria-hidden="true">错</span>
      <span v-if="item.written" class="char-chip-flag is-write" title="已会写" aria-hidden="true"></span>
      <span v-if="item.known" class="char-chip-flag is-read" title="已会读" aria-hidden="true"></span>
      <span class="char-chip-pinyin">{{ item.pinyin ?? autoPinyin(item.char) }}</span>
      <span class="char-chip-char">{{ item.char }}</span>
      <span class="char-chip-level">{{ item.level === 'write' ? '会写' : '认读' }}</span>
    </button>
  </div>
</template>

<style scoped>
.char-grid {
  display: flex;
  gap: var(--space-3);
  overflow-x: auto;
  padding: 8px 2px 8px 6px;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
}

.char-grid.is-wrap {
  display: grid;
  grid-template-columns: repeat(auto-fill, 64px);
  gap: var(--space-3);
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
  border-color: var(--line-hover);
}

.char-chip.is-active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.char-chip-pinyin {
  font-size: var(--fs-12);
  line-height: 1.2;
  color: var(--muted);
}

.char-chip-char {
  font-family: var(--kai);
  font-size: var(--fs-32);
  line-height: 1.15;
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
  color: var(--on-accent);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: var(--fs-12);
  font-weight: 600;
  line-height: 1;
}

.char-chip-level {
  margin-top: 2px;
  padding: 0 6px;
  border-radius: 999px;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: var(--fs-11);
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

/* 状态点放在卡片上方，和左上角“错”标同一行，避免压住拼音 */
.char-chip-flag {
  position: absolute;
  top: -5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1px solid var(--bg);
}

.char-chip-flag.is-read {
  right: 19px;
  background: var(--read);
}

.char-chip-flag.is-write {
  right: 7px;
  background: var(--green);
}

@media (min-width: 900px) {
  .char-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, 64px);
    gap: var(--space-3);
    overflow: visible;
  }
}
</style>
