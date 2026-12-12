<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { saveChar } from '../api'
import { autoPinyin } from '../pinyin'
import type { CharDetail } from '../types'

const props = defineProps<{ detail: CharDetail }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'saved', value: CharDetail): void
}>()

const pinyin = ref(props.detail.pinyin ?? '')
const wordsText = ref(props.detail.words.join('\n'))
const sentencesText = ref(props.detail.sentences.join('\n'))
const saving = ref(false)
const error = ref('')
const suggestedPinyin = autoPinyin(props.detail.char)

function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

async function submit(): Promise<void> {
  saving.value = true
  error.value = ''
  try {
    const sentences = splitLines(sentencesText.value)
    const words = splitLines(wordsText.value).filter((word) => word.includes(props.detail.char))
    if (words.length !== splitLines(wordsText.value).length) {
      error.value = `每个词语里都要有“${props.detail.char}”这个字`
      return
    }
    const result = await saveChar(props.detail.char, { pinyin: pinyin.value.trim() || null, sentences, words })
    emit('saved', { ...props.detail, pinyin: result.pinyin, sentences: result.sentences, words: result.words })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    saving.value = false
  }
}

// 打开后光标放在拼音框里，按 Esc 随时可以关闭（即使点到了面板的空白处）
const pinyinInput = ref<HTMLInputElement | null>(null)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  pinyinInput.value?.focus()
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="sheet-backdrop" @click.self="emit('close')">
    <form class="sheet" role="dialog" aria-modal="true" aria-label="编辑生字" @submit.prevent="submit">
      <h2 class="sheet-title">编辑“{{ detail.char }}”</h2>

      <label class="field">
        <span class="field-label">拼音</span>
        <input ref="pinyinInput" v-model="pinyin" class="field-input" type="text" :placeholder="`留空则自动注音：${suggestedPinyin}`" maxlength="12" />
      </label>

      <label class="field">
        <span class="field-label">词语（每行一个，都要含这个字）</span>
        <textarea v-model="wordsText" class="field-input" rows="3"></textarea>
      </label>

      <label class="field">
        <span class="field-label">例句（每行一句）</span>
        <textarea v-model="sentencesText" class="field-input" rows="6"></textarea>
      </label>

      <p v-if="error" class="sheet-error">保存失败：{{ error }}</p>

      <div class="sheet-actions">
        <button type="button" class="btn" @click="emit('close')">取消</button>
        <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 16px;
  background: var(--scrim-strong);
}

.sheet {
  width: 100%;
  max-width: 460px;
  max-height: 100%;
  overflow-y: auto;
  padding: 20px;
  border-radius: 18px;
  background: var(--card);
  box-shadow: var(--shadow);
}

.sheet-title {
  margin: 0 0 16px;
  font-size: var(--fs-18);
  font-weight: 600;
}

.field {
  display: block;
  margin-bottom: 16px;
}

.field-label {
  display: block;
  margin-bottom: 6px;
  font-size: var(--fs-14);
  color: var(--muted);
}

.field-input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--input-bg);
  font-size: var(--fs-16);
}

.field-input:focus {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

textarea.field-input {
  resize: vertical;
  line-height: 1.7;
}

.sheet-error {
  margin: 0 0 12px;
  color: var(--accent);
  font-size: var(--fs-14);
}

.sheet-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-5);
}
</style>
