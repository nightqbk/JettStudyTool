<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import HanziWriter, { type CharacterJson } from 'hanzi-writer'
import { autoPinyin, wordPinyin } from '../pinyin'
import { REQUIRED_STREAK } from '../quiz'
import { speak } from '../speech'
import { store, storeActions } from '../store'
import { cachedStroke, loadStroke } from '../strokeCache'
import { strokeColors } from '../theme'
import { formatDayTime } from '../time'
import type { CharDetail, CharLevel } from '../types'
import CharEditor from './CharEditor.vue'

/**
 * 拼音默认不显示。开关在同一页面内记住：换字卡时组件会重建，但这里的状态不会重置。
 */
const showPinyin = ref(readPinyinPreference())
function readPinyinPreference(): boolean {
  try {
    return localStorage.getItem('jett.showPinyin') === '1'
  } catch {
    return false
  }
}
function togglePinyin(): void {
  showPinyin.value = !showPinyin.value
  try {
    localStorage.setItem('jett.showPinyin', showPinyin.value ? '1' : '0')
  } catch {
    // 隐私模式下存储不可用时，开关仍然有效，只是下次打开页面会重置
  }
}

const props = defineProps<{
  detail: CharDetail
  level: CharLevel
  position: number
  total: number
  /** 随机学习时，最后一个字的“下一个”变成“再来一轮” */
  random: boolean
  /** 这个字在哪一单元的哪一课，例如“第一单元 识字 · 识字1 天地人” */
  where: string
  /** 手机菜单里可以隐藏底部的翻页行 */
  showPager: boolean
}>()
const emit = defineEmits<{
  (e: 'updated', value: CharDetail): void
  (e: 'step', delta: 1 | -1): void
  (e: 'reshuffle'): void
  /** 编辑面板打开或关闭时通知外层：打开期间不能用键盘切换生字 */
  (e: 'editing', value: boolean): void
  /** 描红开始或结束时通知外层：描红期间不能用滑动切换生字 */
  (e: 'tracing', value: boolean): void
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

/** 笔顺编号：每个编号在田字格里的像素位置，以及动画已经写到第几笔 */
const strokePositions = ref<{ x: number; y: number }[]>([])
const shownStrokes = ref(0)
const animating = ref(false)
let strokeData: CharacterJson | null = null
let animationToken = 0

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

/**
 * 笔顺编号放在每一笔起笔附近、朝田字格外侧偏一点的位置，像字帖上的编号一样。
 * hanzi-writer 的数据坐标范围是 x:0~1024、y:-124~900，换算时用库自带的变换，
 * 避免自己猜缩放和居中方式；数字最后再限制在格子里。
 */
const DATA_CENTER_Y = 388
function strokeNumberPositions(data: CharacterJson, size: number, padding: number): { x: number; y: number }[] {
  const { x: offsetX, y: offsetY, scale } = HanziWriter.getScalingTransform(size, size, padding)
  return data.medians.map((median) => {
    const index = Math.min(median.length - 1, Math.max(0, Math.round((median.length - 1) * 0.28)))
    const point = median[index] ?? [512, DATA_CENTER_Y]
    const previous = median[Math.max(0, index - 1)] ?? point
    let nx = -(point[1] - previous[1])
    let ny = point[0] - previous[0]
    const length = Math.hypot(nx, ny) || 1
    nx /= length
    ny /= length
    // 法线朝向字的中心时翻转，编号就落在笔画外侧，不盖住笔迹
    if (nx * (512 - point[0]) + ny * (DATA_CENTER_Y - point[1]) > 0) {
      nx = -nx
      ny = -ny
    }
    const shift = 100
    const px = offsetX + (point[0] + nx * shift) * scale
    // 数据坐标的 y 轴朝上，屏幕上的 y 要反过来
    const py = size - offsetY - (point[1] + ny * shift) * scale
    return {
      x: Math.max(12, Math.min(size - 12, px)),
      y: Math.max(12, Math.min(size - 12, py)),
    }
  })
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function setEditing(value: boolean): void {
  editing.value = value
  emit('editing', value)
}

// 手机上卡片标题行的“编辑”按钮隐藏了，改由学字页菜单调用这里打开
defineExpose({ openEditor: () => setEditing(true) })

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
  const padding = Math.round(size * 0.08)
  missing.value = false
  tracing.value = false
  finished.value = false
  animationToken++
  animating.value = false
  shownStrokes.value = 0
  strokePositions.value = []
  strokeData = null
  emit('tracing', false)
  mountedSize = size
  writer = HanziWriter.create(element, props.detail.char, {
    width: size,
    height: size,
    padding,
    ...strokeColors(),
    drawingWidth: Math.round(size * 0.014),
    showCharacter: true,
    showOutline: true,
    charDataLoader: (char, onLoad, onError) => {
      const cached = cachedStroke(char)
      if (cached) {
        strokeData = cached
        strokePositions.value = strokeNumberPositions(cached, size, padding)
        onLoad(cached)
        return
      }
      void loadStroke(char).then((data) => {
        if (!data) {
          onError()
          return
        }
        strokeData = data
        strokePositions.value = strokeNumberPositions(data, size, padding)
        onLoad(data)
      })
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
  animationToken++
  animating.value = false
  shownStrokes.value = 0
  writer = null
  if (target.value) target.value.replaceChildren()
}

function play(): void {
  speak(props.detail.char)
}

/**
 * 逐笔播放笔顺：每写完一笔就在旁边标出编号，结束后编号留在格子里，方便对照完整的笔顺。
 * 用 animateStroke 而不是 animateCharacter，才能在每一笔结束时知道该显示哪个编号。
 */
async function animate(): Promise<void> {
  if (!writer || tracing.value || animating.value || !strokeData) return
  const activeWriter = writer
  const token = ++animationToken
  animating.value = true
  shownStrokes.value = 0
  try {
    await activeWriter.hideCharacter({ duration: 120 })
    const count = strokeData.medians.length
    for (let i = 0; i < count; i++) {
      if (token !== animationToken || activeWriter !== writer) return
      shownStrokes.value = i + 1
      await activeWriter.animateStroke(i)
      if (i < count - 1) await wait(170)
    }
  } finally {
    if (token === animationToken) animating.value = false
  }
}

function startTracing(): void {
  if (!writer) return
  // 描红时只留淡淡的字形轮廓，不要笔顺编号干扰练习
  animationToken++
  animating.value = false
  shownStrokes.value = 0
  tracing.value = true
  finished.value = false
  emit('tracing', true)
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
  emit('tracing', false)
}

function parts(sentence: string): string[] {
  return sentence.split(props.detail.char)
}

/** 点“会读”：标记孩子会读这个字；已经标记过的，再点一次取消。 */
async function toggleKnown(): Promise<void> {
  if (busy.value || store.learnerId === null) return
  const previous = props.detail
  const known = !previous.known
  busy.value = true
  emit('updated', { ...previous, known })
  try {
    const result = await storeActions.setMark(store.learnerId, previous.char, { known })
    emit('updated', { ...previous, ...result })
  } catch {
    emit('updated', previous)
  } finally {
    busy.value = false
  }
}

/** 点“会写”：标记孩子会写这个字；和“会读”互不联动，再点一次取消。 */
async function toggleWritten(): Promise<void> {
  if (busy.value || store.learnerId === null) return
  const previous = props.detail
  const written = !previous.written
  busy.value = true
  emit('updated', { ...previous, written })
  try {
    const result = await storeActions.setMark(store.learnerId, previous.char, { written })
    emit('updated', { ...previous, ...result })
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
  <section class="card char-card" :class="{ 'no-pager': !showPager }">
    <header class="card-head">
      <button
        type="button"
        class="pinyin-toggle"
        :class="{ 'is-on': showPinyin }"
        :aria-pressed="showPinyin"
        @click="togglePinyin"
      >
        {{ showPinyin ? '隐藏拼音' : '显示拼音' }}
      </button>
      <button type="button" class="sound-btn" aria-label="朗读这个字的读音" title="朗读这个字的读音" @click="play">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
          <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>
      <span v-if="showPinyin" class="pinyin-big">{{ pinyin }}</span>
      <span class="level-badge" :class="`is-${level}`">{{ level === 'write' ? '要求会写' : '只要认识' }}</span>
      <span class="study-count">{{ studyLabel }}</span>
      <button type="button" class="btn card-edit" @click="setEditing(true)">编辑</button>
    </header>

    <p class="where">
      <span class="where-lesson">{{ where }}</span>
      <span v-if="lastStudy" class="where-last">{{ lastStudy }}</span>
    </p>

    <div class="board-wrap">
      <div class="board-box">
        <div class="board" :class="{ 'is-empty': missing }">
          <div ref="target" class="board-target"></div>
          <div class="stroke-numbers" aria-hidden="true">
            <span
              v-for="(position, i) in strokePositions.slice(0, shownStrokes)"
              :key="i"
              class="stroke-number"
              :style="{ left: `${position.x}px`, top: `${position.y}px` }"
            >{{ i + 1 }}</span>
          </div>
          <span v-if="missing" class="board-fallback">{{ detail.char }}</span>
          <p v-if="note" class="board-note" :class="{ 'is-ok': finished }">{{ note }}</p>
        </div>
      </div>
    </div>

    <div class="actions">
      <button type="button" class="btn btn-primary" :disabled="missing || tracing || animating" @click="animate">笔顺动画</button>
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
        :title="detail.known ? '已经标记为会读，点这里取消' : '孩子已经会读这个字了？点这里标记'"
        @click="toggleKnown"
      >
        {{ detail.known ? '已会读' : '会读' }}
      </button>
      <button
        type="button"
        class="mark-btn is-written"
        :class="{ 'is-on': detail.written }"
        :disabled="busy"
        :title="detail.written ? '已经标记为会写，点这里取消' : '孩子已经会写这个字了？点这里标记'"
        @click="toggleWritten"
      >
        {{ detail.written ? '已会写' : '会写' }}
      </button>
      <button
        type="button"
        class="mark-btn is-wrong"
        :class="{ 'is-on': detail.inWrongBook }"
        :disabled="busy"
        :title="detail.inWrongBook ? '连续答对 3 次会自动移出错题本，点这里可以手动移出' : '这个字有点难？点这里加入错题本'"
        @click="toggleWrong"
      >
        {{ detail.inWrongBook ? `错题 ${detail.correctStreak}/${REQUIRED_STREAK}` : '加入错题本' }}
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

    <footer v-if="showPager" class="card-foot">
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
 * 字卡高度等于学字页可用高度。上方是拼音/出处，中间留一行空白，下面所有操作区贴住字卡底部；
 * 田字格只按宽度和视口高度取一个上限，不再随剩余空间长高，屏幕再高也只是中间留白更多。
 */
.char-card {
  --pager-row: auto;
  --board-size: min(320px, 30dvh);
  display: grid;
  height: 100%;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto auto auto minmax(0, 1fr) auto auto auto auto var(--pager-row);
  grid-template-areas:
    'info info'
    'where where'
    'board board'
    'spacer spacer'
    'actions actions'
    'marks marks'
    'words words'
    'sentences sentences'
    'foot foot';
  gap: var(--space-2);
  padding: 12px;
}

/* 手机菜单里隐藏翻页行时，网格最后一行收成 0，底部最后一项变成例句 */
.char-card.no-pager {
  --pager-row: 0px;
}

.card-head {
  grid-area: info;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  min-width: 0;
}

/* 这个字在哪一课、上次什么时候学的：所有屏幕宽度下都单独占一行 */
.where {
  grid-area: where;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 10px;
  min-width: 0;
  margin: 0;
  font-size: var(--fs-13);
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

/* 拼音开关和朗读按钮放在标题行，默认只有两个小按钮，不占太多高度 */
.pinyin-toggle {
  min-height: var(--tap-sm);
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: transparent;
  font-size: var(--fs-14);
  color: var(--muted);
  white-space: nowrap;
}

.pinyin-toggle.is-on {
  border-color: transparent;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.sound-btn {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  color: var(--accent);
}

.pinyin-big {
  font-family: var(--pinyin);
  font-size: var(--fs-26);
  line-height: 1.15;
  font-weight: 600;
  white-space: nowrap;
}

.level-badge,
.study-count {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: var(--fs-13);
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
  background: var(--chip-bg);
  color: var(--muted);
}

.card-edit {
  min-height: var(--tap-sm);
  margin-left: auto;
  padding: 0 14px;
  font-size: var(--fs-14);
}

.board-wrap {
  grid-area: board;
  display: grid;
  place-items: center;
  min-height: 0;
}

/* 田字格按上限尺寸显示，多出来的高度交给中间的留白行 */
.board-box {
  display: grid;
  place-items: center;
  width: 100%;
}

.board {
  position: relative;
  display: grid;
  place-items: center;
  width: min(100%, var(--board-size));
  aspect-ratio: 1;
  padding: 8px;
  border: 2px solid var(--grid-line);
  border-radius: 6px;
  background:
    linear-gradient(to right, transparent calc(50% - 0.5px), var(--grid-line) calc(50% - 0.5px), var(--grid-line) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    linear-gradient(to bottom, transparent calc(50% - 0.5px), var(--grid-line) calc(50% - 0.5px), var(--grid-line) calc(50% + 0.5px), transparent calc(50% + 0.5px)),
    var(--paper);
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

/* 笔顺编号盖在字帖上方，不参与触摸；播放时逐笔出现，播完后保留整套编号 */
.stroke-numbers {
  position: absolute;
  inset: 8px;
  pointer-events: none;
}

.stroke-number {
  position: absolute;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 1.5px solid var(--amber);
  border-radius: 50%;
  background: var(--paper-glass);
  box-shadow: var(--shadow-soft);
  color: var(--amber);
  font-size: var(--fs-12);
  font-weight: 700;
  line-height: 1;
  transform: translate(-50%, -50%);
}

.board-fallback {
  font-family: var(--kai);
  font-size: var(--fs-120);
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
  background: var(--paper-glass);
  box-shadow: var(--shadow-note);
  font-size: var(--fs-13);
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
  gap: var(--space-3);
}

.actions .btn {
  flex: 1 1 0;
  min-width: 0;
  min-height: var(--tap-md);
  padding: 0 10px;
  font-size: var(--fs-15);
  white-space: nowrap;
}

/* 三个标记按钮：会读（蓝色）、会写（绿色）、加入错题本（黄色），和字库/任务的状态点一致 */
.marks {
  grid-area: marks;
  display: flex;
  gap: var(--space-3);
}

.mark-btn {
  flex: 1 1 0;
  min-width: 0;
  min-height: var(--tap-md);
  padding: 4px 12px;
  border: 1px dashed var(--line);
  border-radius: 999px;
  background: transparent;
  font-size: var(--fs-14);
  line-height: 1.3;
  white-space: nowrap;
}

.mark-btn:disabled {
  opacity: 0.6;
}

/* 会读=蓝、会写=绿：与 CharGrid/TaskSetup 的绿点会写、蓝点会读保持同一套语义 */
.mark-btn.is-known {
  border-color: var(--read-line);
  color: var(--read);
}

.mark-btn.is-written {
  border-color: var(--green-line);
  color: var(--green);
}

.mark-btn.is-wrong {
  border-color: var(--amber-line);
  color: var(--amber);
}

.mark-btn.is-on {
  border-style: solid;
  font-weight: 600;
}

.mark-btn.is-known.is-on {
  background: var(--read-soft);
}

.mark-btn.is-written.is-on {
  background: var(--green-soft);
}

.mark-btn.is-wrong.is-on {
  background: var(--amber-soft);
}

.section-title {
  margin: 0 0 6px;
  font-size: var(--fs-13);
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
  gap: var(--space-3);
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
  background: var(--surface);
}

.word:hover {
  border-color: var(--line-hover);
}

.word-pinyin {
  font-family: var(--pinyin);
  font-size: var(--fs-13);
  line-height: 1.3;
  color: var(--muted);
}

.word-text {
  font-family: var(--kai);
  font-size: var(--fs-22);
  line-height: 1.3;
}

.sentences {
  grid-area: sentences;
  min-width: 0;
}

.side-empty {
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-15);
}

.sentence {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: 4px;
  padding: 3px 6px 3px 12px;
  border-radius: 10px;
  background: var(--surface);
}

.sentence-text {
  flex: 1;
  margin: 0;
  font-size: var(--fs-19);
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
  gap: var(--space-5);
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.card-foot .btn {
  min-height: var(--tap-md);
  padding: 0 16px;
  white-space: nowrap;
}

.card-count {
  font-size: var(--fs-14);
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

/* 手机屏幕窄，田字格上限也小一些，给词语和例句留出空间 */
@media (max-width: 639px) {
  .char-card {
    --board-size: min(240px, 30dvh);
    grid-template-rows: auto auto auto minmax(0, 1fr) auto auto auto auto var(--pager-row);
    gap: var(--space-1);
  }

  /* 手机上的“编辑”移到学字页菜单里，标题行不再显示 */
  .card-edit {
    display: none;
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
    padding: 4px 6px;
    font-size: var(--fs-13);
  }

  .stroke-number {
    width: 19px;
    height: 19px;
    font-size: var(--fs-11);
  }
}

@media (min-width: 640px) {
  .pinyin-big {
    font-size: var(--fs-32);
  }

  .card-edit {
    min-height: 38px;
    padding: 0 18px;
    font-size: var(--fs-15);
  }
}

/*
 * 宽屏（电脑、横屏的平板）：左上角是田字格和标题、出处、例句，中间留白，
 * 下方的标记、笔顺按钮、词语和翻页行贴住字卡底部。
 */
@media (min-width: 900px), (min-width: 640px) and (min-aspect-ratio: 1/1) {
  .char-card {
    grid-template-columns: min(46%, 460px) minmax(0, 1fr);
    grid-template-rows: auto auto auto minmax(0, 1fr) auto auto auto var(--pager-row);
    grid-template-areas:
      'board info'
      'board where'
      'board sentences'
      '.     .'
      '.     marks'
      'actions actions'
      'words words'
      'foot foot';
    gap: var(--space-2) var(--space-5);
    padding: 12px 16px;
  }

  /* 宽屏时两个标记按钮不用拉满整行 */
  .marks {
    justify-content: flex-start;
  }

  .mark-btn {
    flex: 1 1 0;
    min-width: 0;
    max-width: 180px;
  }

  /* 宽屏时“词语”两个字放在词语的左边，少占一行 */
  .words {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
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
