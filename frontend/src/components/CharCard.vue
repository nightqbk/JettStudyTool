<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import HanziWriter from 'hanzi-writer'
import { autoPinyin, wordPinyin } from '../pinyin'
import { REQUIRED_STREAK } from '../quiz'
import { speak } from '../speech'
import { store, storeActions } from '../store'
import { formatDayTime } from '../time'
import type { CharDetail, CharLevel } from '../types'
import CharEditor from './CharEditor.vue'

const props = defineProps<{
  detail: CharDetail
  level: CharLevel
  position: number
  total: number
  /** 随机学习时，最后一个字的“下一个”变成“再来一轮” */
  random: boolean
  /** 这个字在哪一单元的哪一课，例如“第一单元 识字 · 识字1 天地人” */
  where: string
}>()
const emit = defineEmits<{
  (e: 'updated', value: CharDetail): void
  (e: 'step', delta: 1 | -1): void
  (e: 'reshuffle'): void
  /** 编辑面板打开或关闭时通知外层：打开期间不能用键盘切换生字 */
  (e: 'editing', value: boolean): void
}>()

const target = ref<HTMLDivElement | null>(null)
const missing = ref(false)
const tracing = ref(false)
const finished = ref(false)
const editing = ref(false)
const busy = ref(false)

let writer: HanziWriter | null = null
let mountedSize = 0
let resizeTimer: number | undefined
let finishTimer: number | undefined
let observer: ResizeObserver | null = null

const pinyin = computed(() => props.detail.pinyin ?? autoPinyin(props.detail.char))

const studyLabel = computed(() => (props.detail.studyCount === 0 ? '第一次学' : `已学 ${props.detail.studyCount} 次`))

/** 最近一次学习的时间，还没学过时为空 */
const lastStudy = computed(() => (props.detail.lastStudiedAt ? `上次 ${formatDayTime(props.detail.lastStudiedAt)}` : ''))

// 提示语盖在田字格下边，不占高度；平时不显示，字卡的高度就不会跳动
const note = computed(() => {
  if (missing.value) return '没有笔顺数据'
  if (finished.value) return '写对了，真棒！'
  if (tracing.value) return '按笔顺写一写'
  return ''
})

function setEditing(value: boolean): void {
  editing.value = value
  emit('editing', value)
}

/** 田字格是正方形，边长取格子里剩下的宽度和高度中较小的那个。 */
function boardSize(): number {
  const element = target.value
  const width = element?.clientWidth ?? 300
  const height = element?.clientHeight ?? width
  return Math.max(100, Math.min(width, height))
}

function mount(): void {
  const element = target.value
  if (!element) return
  // hanzi-writer 每次都会往格子里再放一张新的田字格，重新绘制前要先清掉上一张，否则会越叠越多
  element.replaceChildren()
  const size = boardSize()
  missing.value = false
  tracing.value = false
  finished.value = false
  mountedSize = size
  writer = HanziWriter.create(element, props.detail.char, {
    width: size,
    height: size,
    padding: Math.round(size * 0.08),
    strokeColor: '#1f2328',
    outlineColor: '#d8d1c3',
    highlightColor: '#f0b429',
    drawingColor: '#2f6feb',
    drawingWidth: Math.round(size * 0.014),
    showCharacter: true,
    showOutline: true,
    charDataLoader: (char, onLoad, onError) => {
      fetch(`/api/hanzi/${encodeURIComponent(char)}.json`)
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error('no data'))))
        .then(onLoad)
        .catch(onError)
    },
    onLoadCharDataError: () => {
      missing.value = true
    },
  })
}

function unmount(): void {
  window.clearTimeout(resizeTimer)
  window.clearTimeout(finishTimer)
  observer?.disconnect()
  writer = null
  if (target.value) target.value.replaceChildren()
}

function play(): void {
  speak(props.detail.char)
}

function animate(): void {
  if (!writer || tracing.value) return
  writer.animateCharacter()
}

function startTracing(): void {
  if (!writer) return
  tracing.value = true
  finished.value = false
  writer.hideCharacter()
  writer.quiz({
    showHintAfterMisses: 2,
    onComplete: (result) => {
      if (!tracing.value || 'canceled' in result) return
      finished.value = true
      window.clearTimeout(finishTimer)
      finishTimer = window.setTimeout(stopTracing, 1600)
    },
  })
}

function stopTracing(): void {
  if (!writer || !tracing.value) return
  writer.cancelQuiz()
  writer.showCharacter()
  tracing.value = false
  finished.value = false
}

function parts(sentence: string): string[] {
  return sentence.split(props.detail.char)
}

/** 点“认识”：标记孩子认识这个字；已经标记过的，再点一次取消。 */
async function toggleKnown(): Promise<void> {
  if (busy.value || store.learnerId === null) return
  const previous = props.detail
  const known = !previous.known
  busy.value = true
  emit('updated', { ...previous, known })
  try {
    await storeActions.setKnown(store.learnerId, previous.char, known)
  } catch {
    emit('updated', previous)
  } finally {
    busy.value = false
  }
}

async function toggleWrong(): Promise<void> {
  if (busy.value || store.learnerId === null) return
  const previous = props.detail
  busy.value = true
  emit('updated', { ...previous, inWrongBook: !previous.inWrongBook, correctStreak: 0 })
  try {
    const result = await storeActions.setWrong(store.learnerId, previous.char, !previous.inWrongBook)
    emit('updated', { ...previous, inWrongBook: result.inWrongBook, correctStreak: result.correctStreak })
  } catch {
    emit('updated', previous)
  } finally {
    busy.value = false
  }
}

// 屏幕宽度变化（如手机横竖屏切换）后按新尺寸重新绘制，描红过程中不打断
function onResize(): void {
  window.clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => {
    if (tracing.value || !writer || !target.value) return
    if (Math.abs(boardSize() - mountedSize) > 2) mount()
  }, 250)
}

onMounted(() => {
  mount()
  if (target.value) {
    observer = new ResizeObserver(onResize)
    observer.observe(target.value)
  }
})

onBeforeUnmount(() => {
  unmount()
  // 字卡换了（例如换了学习范围）时编辑面板会跟着消失，要通知外层恢复键盘切换
  emit('editing', false)
})
</script>

<template>
  <section class="card char-card">
    <header class="card-head">
      <div class="pinyin-big">{{ pinyin }}</div>
      <span class="level-badge" :class="`is-${level}`">{{ level === 'write' ? '要求会写' : '只要认识' }}</span>
      <span class="study-count">{{ studyLabel }}</span>
      <button type="button" class="btn card-edit" @click="setEditing(true)">编辑</button>
      <p class="where">
        <span class="where-lesson">{{ where }}</span>
        <span v-if="lastStudy" class="where-last">{{ lastStudy }}</span>
      </p>
    </header>

    <div class="board-wrap">
      <div class="board-box">
        <div class="board" :class="{ 'is-empty': missing }">
          <div ref="target" class="board-target"></div>
          <span v-if="missing" class="board-fallback">{{ detail.char }}</span>
          <p v-if="note" class="board-note" :class="{ 'is-ok': finished }">{{ note }}</p>
        </div>
      </div>
    </div>

    <div class="actions">
      <button type="button" class="btn btn-primary" @click="play">读一读</button>
      <button type="button" class="btn" :disabled="missing || tracing" @click="animate">笔顺动画</button>
      <button type="button" class="btn" :class="{ 'is-on': tracing }" :disabled="missing" @click="tracing ? stopTracing() : startTracing()">
        {{ tracing ? '退出描红' : '描红练习' }}
      </button>
    </div>

    <div class="marks">
      <button
        type="button"
        class="mark-btn is-known"
        :class="{ 'is-on': detail.known }"
        :disabled="busy"
        :title="detail.known ? '已经标记为认识，点这里取消' : '孩子已经认识这个字了？点这里标记'"
        @click="toggleKnown"
      >
        {{ detail.known ? '已认识' : '认识' }}
      </button>
      <button
        type="button"
        class="mark-btn is-wrong"
        :class="{ 'is-on': detail.inWrongBook }"
        :disabled="busy"
        :title="detail.inWrongBook ? '连续答对 3 次会自动移出错题本，点这里可以手动移出' : '这个字有点难？点这里加入错题本'"
        @click="toggleWrong"
      >
        {{ detail.inWrongBook ? `错题本 · 答对 ${detail.correctStreak} / ${REQUIRED_STREAK}` : '加入错题本' }}
      </button>
    </div>

    <div class="words">
      <h3 class="section-title">词语</h3>
      <p v-if="detail.words.length === 0" class="side-empty">还没有词语，点“编辑”可以添加。</p>
      <div v-else class="word-list">
        <button
          v-for="word in detail.words"
          :key="word"
          type="button"
          class="word"
          :aria-label="`朗读词语：${word}`"
          @click="speak(word)"
        >
          <span class="word-pinyin">{{ wordPinyin(word, detail.char, detail.pinyin) }}</span>
          <span class="word-text">
            <template v-for="(part, i) in parts(word)" :key="i"><mark v-if="i > 0" class="sentence-mark">{{ detail.char }}</mark>{{ part }}</template>
          </span>
        </button>
      </div>
    </div>

    <div class="sentences">
      <h3 class="section-title">例句</h3>
      <p v-if="detail.sentences.length === 0" class="side-empty">还没有例句，点“编辑”可以添加。</p>
      <div v-for="sentence in detail.sentences" :key="sentence" class="sentence">
        <p class="sentence-text">
          <template v-for="(part, i) in parts(sentence)" :key="i"><mark v-if="i > 0" class="sentence-mark">{{ detail.char }}</mark>{{ part }}</template>
        </p>
        <button type="button" class="btn btn-icon" :aria-label="`朗读例句：${sentence}`" @click="speak(sentence)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
            <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </div>

    <footer class="card-foot">
      <button type="button" class="btn" :disabled="position <= 1" @click="emit('step', -1)">上一个</button>
      <span class="card-count">
        {{ position }} / {{ total }}<span class="key-hint">（键盘 ← → 切换）</span>
      </span>
      <button v-if="random && position >= total" type="button" class="btn btn-primary" @click="emit('reshuffle')">再来一轮</button>
      <button v-else type="button" class="btn" :disabled="position >= total" @click="emit('step', 1)">下一个</button>
    </footer>

    <CharEditor v-if="editing" :detail="detail" @close="setEditing(false)" @saved="setEditing(false); emit('updated', $event)" />
  </section>
</template>

<style scoped>
/*
 * 字卡铺满屏幕剩余的高度：田字格所在的行是唯一会伸缩的行，格子的大小跟着这一行的高度走，
 * 其余各行按内容定高度。手机和竖屏的平板从上到下排成一列，宽屏时左边是田字格，右边是其余内容。
 */
.char-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto minmax(140px, 1fr) auto auto auto auto auto;
  grid-template-areas:
    'info info'
    'board board'
    'actions actions'
    'marks marks'
    'words words'
    'sentences sentences'
    'foot foot';
  gap: 6px;
  padding: 12px;
}

.card-head {
  grid-area: info;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}

/* 这个字在哪一课、上次什么时候学的：手机上单独占一行，宽屏时跟在拼音后面 */
.where {
  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  gap: 0 10px;
  margin: 0;
  font-size: 13px;
  line-height: 1.4;
  color: var(--muted);
}

/* 课文的名字太长放不下时用省略号，保证“上次”的时间能完整显示 */
.where-lesson {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.where-last {
  flex: 0 0 auto;
  white-space: nowrap;
}

.pinyin-big {
  font-family: var(--pinyin);
  font-size: 26px;
  line-height: 1.15;
  font-weight: 600;
  white-space: nowrap;
}

.level-badge,
.study-count {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
}

.level-badge.is-write {
  background: var(--accent-soft);
  color: var(--accent);
}

.level-badge.is-recognize {
  background: var(--green-soft);
  color: var(--green);
}

.study-count {
  background: #f1eee6;
  color: var(--muted);
}

.card-edit {
  min-height: 34px;
  margin-left: auto;
  padding: 0 14px;
  font-size: 14px;
}

.board-wrap {
  grid-area: board;
  display: grid;
  place-items: center;
  min-height: 0;
}

/* 田字格的大小由这个盒子剩余的宽度和高度决定 */
.board-box {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  container-type: size;
}

.board {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  max-width: 360px;
  aspect-ratio: 1;
  padding: 8px;
  border: 2px solid var(--grid-line);
  border-radius: 6px;
  background:
    linear-gradient(to right, transparent calc(50% - 0.5px), var(--grid-line) calc(50% - 0.5px), var(--grid-line) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    linear-gradient(to bottom, transparent calc(50% - 0.5px), var(--grid-line) calc(50% - 0.5px), var(--grid-line) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    #fffdf8;
}

@supports (width: 1cqh) {
  .board {
    width: min(100cqw, 100cqh, 460px);
    max-width: none;
  }
}

/*
 * 笔顺图绝对定位在田字格里：它不会把田字格撑大，田字格始终是正方形，
 * 格子变小时（比如屏幕从竖屏换成横屏）旧图也不会溢出到格子外面。
 */
.board-target {
  position: absolute;
  inset: 8px;
  display: grid;
  place-items: center;
  touch-action: none;
  user-select: none;
}

.board-target :deep(svg) {
  display: block;
  max-width: 100%;
  max-height: 100%;
}

.board-fallback {
  font-family: var(--kai);
  font-size: 120px;
  line-height: 1;
}

.board-note {
  position: absolute;
  left: 50%;
  bottom: 6px;
  max-width: calc(100% - 16px);
  margin: 0;
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(255, 253, 248, 0.94);
  box-shadow: 0 1px 4px rgba(31, 35, 40, 0.12);
  font-size: 13px;
  color: var(--muted);
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.board-note.is-ok {
  color: var(--green);
  font-weight: 600;
}

.actions {
  grid-area: actions;
  display: flex;
  gap: 8px;
}

.actions .btn {
  flex: 1 1 0;
  min-width: 0;
  min-height: 40px;
  padding: 0 10px;
  font-size: 15px;
  white-space: nowrap;
}

/* 两个标记按钮：左边“认识”（绿色），右边“加入错题本”（黄色） */
.marks {
  grid-area: marks;
  display: flex;
  gap: 8px;
}

.mark-btn {
  flex: 1 1 0;
  min-width: 0;
  min-height: 40px;
  padding: 4px 12px;
  border: 1px dashed var(--line);
  border-radius: 999px;
  background: transparent;
  font-size: 14px;
  line-height: 1.3;
  white-space: nowrap;
}

.mark-btn:disabled {
  opacity: 0.6;
}

.mark-btn.is-known {
  border-color: #7cc09a;
  color: var(--green);
}

.mark-btn.is-wrong {
  border-color: #d5b21a;
  color: var(--amber);
}

.mark-btn.is-on {
  border-style: solid;
  font-weight: 600;
}

.mark-btn.is-known.is-on {
  background: var(--green-soft);
}

.mark-btn.is-wrong.is-on {
  background: var(--amber-soft);
}

.section-title {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
}

.words {
  grid-area: words;
  min-width: 0;
}

.word-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.word {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 80px;
  min-height: 38px;
  padding: 3px 10px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fbfaf7;
}

.word:hover {
  border-color: #cfc8b8;
}

.word-pinyin {
  font-family: var(--pinyin);
  font-size: 13px;
  line-height: 1.3;
  color: var(--muted);
}

.word-text {
  font-family: var(--kai);
  font-size: 22px;
  line-height: 1.3;
}

.sentences {
  grid-area: sentences;
  min-width: 0;
}

.side-empty {
  margin: 0;
  color: var(--muted);
  font-size: 15px;
}

.sentence {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  padding: 3px 6px 3px 12px;
  border-radius: 10px;
  background: #fbfaf7;
}

.sentence-text {
  flex: 1;
  margin: 0;
  font-size: 19px;
  line-height: 1.5;
  font-family: var(--kai);
}

.sentence-mark {
  padding: 0 2px;
  border-radius: 4px;
  background: var(--mark);
  color: var(--accent);
  font-weight: 600;
}

.sentence .btn-icon {
  width: 32px;
  min-height: 32px;
  flex: 0 0 auto;
}

.card-foot {
  grid-area: foot;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.card-foot .btn {
  min-height: 40px;
  padding: 0 16px;
  white-space: nowrap;
}

.card-count {
  font-size: 14px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

/* 只有带鼠标和键盘的设备才提示按键 */
.key-hint {
  display: none;
  white-space: nowrap;
}

@media (hover: hover) and (pointer: fine) {
  .key-hint {
    display: inline;
  }
}

/* 手机上放不下按键提示 */
@media (max-width: 639px) {
  .key-hint {
    display: none;
  }
}

/* 手机上每行之间的间距更紧一些，田字格最小 120 像素，把位置让给课文、词语和例句 */
@media (max-width: 639px) {
  .char-card {
    grid-template-rows: auto minmax(120px, 1fr) auto auto auto auto auto;
    gap: 4px;
  }

  /* 手机上“词语”两个字放在词语的左边，放不下时再回到上面一行 */
  .words {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0 8px;
  }

  .words .section-title {
    margin: 0;
    white-space: nowrap;
  }

  .mark-btn {
    padding: 4px 10px;
  }
}

@media (min-width: 640px) {
  .pinyin-big {
    font-size: 32px;
  }

  .card-edit {
    min-height: 38px;
    padding: 0 18px;
    font-size: 15px;
  }
}

/*
 * 宽屏（电脑、横屏的平板）：左边从上到下是田字格、三个按钮和词语，右边是拼音、出处和例句，
 * 下面一行是“认识”和“加入错题本”。田字格占满右边各行加起来的高度，屏幕矮时它跟着变小。
 */
@media (min-width: 900px), (min-width: 640px) and (min-aspect-ratio: 1/1) {
  .char-card {
    grid-template-columns: min(46%, 460px) minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr) auto auto auto;
    grid-template-areas:
      'board info'
      'board sentences'
      'board .'
      'board marks'
      'actions actions'
      'words words'
      'foot foot';
    gap: 6px 12px;
    padding: 12px 16px;
  }

  /* 宽屏时出处直接跟在拼音和标记后面，少占一行 */
  .where {
    flex: 1 1 auto;
  }

  /* 宽屏时两个标记按钮不用拉满整行 */
  .marks {
    justify-content: flex-start;
  }

  .mark-btn {
    flex: 0 1 200px;
    min-width: 150px;
  }

  /* 宽屏时“词语”两个字放在词语的左边，少占一行 */
  .words {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  .words .section-title {
    white-space: nowrap;
  }

  .actions {
    justify-content: flex-start;
  }

  .actions .btn {
    flex: 0 0 112px;
  }

  .words {
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
}
</style>
