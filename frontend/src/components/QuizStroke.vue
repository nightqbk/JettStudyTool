<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import HanziWriter from 'hanzi-writer'
import { cachedStroke, loadStroke } from '../strokeCache'

/**
 * 测验里的描红题：在田字格里按笔顺把字写出来。
 * 写完后把描错的次数交给上一页判断对错。
 */
const props = defineProps<{ char: string }>()
const emit = defineEmits<{
  (e: 'done', mistakes: number): void
  /** 孩子自己点了“还不会写” */
  (e: 'giveup'): void
  /** 这个字没有笔顺数据，这一题作废 */
  (e: 'missing'): void
}>()

const target = ref<HTMLDivElement | null>(null)
const missing = ref(false)

let writer: HanziWriter | null = null

function mount(): void {
  const element = target.value
  if (!element) return
  const size = Math.max(160, Math.min(Math.floor(element.clientWidth), 320))
  missing.value = false
  element.replaceChildren()
  writer = HanziWriter.create(element, props.char, {
    width: size,
    height: size,
    padding: Math.round(size * 0.08),
    strokeColor: '#1f2328',
    outlineColor: '#d8d1c3',
    highlightColor: '#f0b429',
    drawingColor: '#2f6feb',
    drawingWidth: Math.round(size * 0.014),
    showCharacter: false,
    showOutline: true,
    charDataLoader: (char, onLoad, onError) => {
      const cached = cachedStroke(char)
      if (cached) {
        onLoad(cached)
        return
      }
      void loadStroke(char).then((data) => {
        if (data) onLoad(data)
        else onError()
      })
    },
    onLoadCharDataError: () => {
      missing.value = true
    },
  })
  writer.quiz({
    showHintAfterMisses: 2,
    onComplete: (result) => {
      if ('canceled' in result) return
      emit('done', result.totalMistakes)
    },
  })
}

function unmount(): void {
  if (writer) writer.cancelQuiz()
  writer = null
  if (target.value) target.value.replaceChildren()
}

// 同一个组件换成别的字时重新出题
watch(() => props.char, () => {
  unmount()
  mount()
})

onMounted(mount)
onBeforeUnmount(unmount)
</script>

<template>
  <div class="stroke">
    <div class="stroke-board" :class="{ 'is-empty': missing }">
      <div ref="target" class="stroke-target"></div>
      <span v-if="missing" class="stroke-fallback">{{ char }}</span>
    </div>
    <p class="stroke-note">
      <template v-if="missing">这个字暂时没有笔顺数据，这一题不计分。</template>
      <template v-else>照着浅色的样子，在格子里按笔顺写出这个字。</template>
    </p>
    <button v-if="missing" type="button" class="btn" @click="emit('missing')">跳过这一题</button>
    <button v-else type="button" class="btn" @click="emit('giveup')">这个字我还不会写</button>
  </div>
</template>

<style scoped>
.stroke {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.stroke-board {
  position: relative;
  display: grid;
  place-items: center;
  width: min(100%, 320px);
  aspect-ratio: 1;
  padding: 12px;
  border: 2px solid var(--grid-line);
  border-radius: 6px;
  background:
    linear-gradient(to right, transparent calc(50% - 0.5px), var(--grid-line) calc(50% - 0.5px), var(--grid-line) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    linear-gradient(to bottom, transparent calc(50% - 0.5px), var(--grid-line) calc(50% - 0.5px), var(--grid-line) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    #fffdf8;
}

.stroke-target {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  touch-action: none;
  user-select: none;
}

.stroke-target :deep(svg) {
  display: block;
}

.stroke-fallback {
  font-family: var(--kai);
  font-size: 120px;
  line-height: 1;
}

.stroke-note {
  margin: 0;
  font-size: 15px;
  color: var(--muted);
  text-align: center;
}
</style>
