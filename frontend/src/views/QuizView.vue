<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import QuizStroke from '../components/QuizStroke.vue'
import { fetchWrongBook } from '../api'
import { buildQuestions, MAX_STROKE_MISTAKES, quizPinyin, QUIZ_TYPES, REQUIRED_STREAK } from '../quiz'
import type { QuizChar, QuizQuestion } from '../quiz'
import { speak } from '../speech'
import { store, storeActions } from '../store'
import type { CharEntry, QuizType, WrongEntry } from '../types'

type Phase = 'setup' | 'playing' | 'result'

const BOOK = 'book'
const WRONG = 'wrong'
const COUNTS = [5, 10, 20]

const router = useRouter()

const phase = ref<Phase>('setup')
const scope = ref<string>(router.currentRoute.value.query.scope === 'wrong' ? WRONG : BOOK)
const types = ref<QuizType[]>(['listen', 'pinyin', 'stroke'])
const count = ref(10)

const questions = ref<QuizQuestion[]>([])
const index = ref(0)
/** 选中的候选项 */
const choice = ref<string | null>(null)
/** 这一题的对错，还没答时为 null */
const judged = ref<boolean | null>(null)
/** 描红题因为没有笔顺数据而作废 */
const cancelled = ref(false)
/** 这一题答完后关于错题本的说明 */
const note = ref('')
const error = ref('')

const summary = ref({ correct: 0, total: 0, added: [] as string[], removed: [] as string[] })

function toQuizChars(entries: readonly CharEntry[]): QuizChar[] {
  return entries.map((entry) => {
    // 同一个字可能在一课里只要认识、在另一课里要求会写，按整册汇总的结果（会写优先）来出题
    const level = store.book?.allChars.find((item) => item.char === entry.char)?.level ?? entry.level
    return { char: entry.char, pinyin: quizPinyin(entry.char, entry.pinyin), level }
  })
}

const bookChars = computed<QuizChar[]>(() => toQuizChars(store.book?.allChars ?? []))

const lessonOptions = computed(() => (store.book?.units ?? []).flatMap((unit) => unit.lessons))

const question = computed(() => questions.value[index.value])
const isLast = computed(() => index.value >= questions.value.length - 1)
const typeLabel = computed(() => QUIZ_TYPES.find((item) => item.value === question.value?.type)?.label ?? '')

function start(): void {
  error.value = ''
  let pool: QuizChar[]
  if (scope.value === BOOK) {
    pool = bookChars.value
  } else {
    const lesson = lessonOptions.value.find((item) => item.id === scope.value)
    pool = lesson ? toQuizChars(lesson.chars) : []
  }

  // 从错题本出题是异步的，其余范围在这里直接生成
  if (scope.value === WRONG) {
    void startFromWrongBook()
    return
  }
  begin(pool)
}

async function startFromWrongBook(): Promise<void> {
  if (store.learnerId === null) return
  try {
    const entries: WrongEntry[] = await fetchWrongBook(store.learnerId)
    if (entries.length === 0) {
      error.value = '错题本还是空的，先选别的范围练一练吧。'
      return
    }
    // 错题本里的字可能不在当前这一册，按错题本里记的类型来出题
    begin(
      entries.map((entry) => ({
        char: entry.char,
        pinyin: quizPinyin(entry.char, entry.pinyin),
        level: store.book?.allChars.find((item) => item.char === entry.char)?.level ?? entry.level,
      })),
    )
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function begin(pool: QuizChar[]): void {
  // 描红题只出要求会写的字
  if (types.value.length === 1 && types.value[0] === 'stroke' && !pool.some((item) => item.level === 'write')) {
    error.value = '这个范围里没有要求会写的字，出不了描红题。请换一个范围，或者加上别的题型。'
    return
  }
  // 干扰项从本册生字和这次的考生字里挑，范围太小（比如只有一课）时也有足够的选择
  const merged = new Map<string, QuizChar>()
  for (const item of [...pool, ...bookChars.value]) merged.set(item.char, item)
  const list = buildQuestions(pool, [...merged.values()], types.value, count.value)
  if (list.length === 0) {
    error.value = '这个范围里没有可以考的字，请换一个范围或题型。'
    return
  }
  questions.value = list
  summary.value = { correct: 0, total: 0, added: [], removed: [] }
  phase.value = 'playing'
  enterQuestion(0)
}

function enterQuestion(indexValue: number): void {
  index.value = indexValue
  resetQuestion()
  // 听音题自动读一遍，读不出来可以点按钮重听
  if (questions.value[indexValue]?.type === 'listen') void nextTick(play)
}

function resetQuestion(): void {
  choice.value = null
  judged.value = null
  cancelled.value = false
  note.value = ''
  error.value = ''
}

watch(index, (value) => {
  resetQuestion()
  if (questions.value[value]?.type === 'listen') void nextTick(play)
})

function play(): void {
  if (question.value) speak(question.value.char)
}

/** 作答并把结果记到服务器，同时更新错题本。 */
async function finish(correct: boolean): Promise<void> {
  if (judged.value !== null || !question.value) return
  const current = question.value
  judged.value = correct
  summary.value.total++
  if (correct) summary.value.correct++
  if (store.learnerId === null) return

  const wasInWrongBook = store.wrongChars.includes(current.char)
  try {
    const result = await storeActions.answer(store.learnerId, current.char, correct)
    if (result.inWrongBook && !wasInWrongBook) {
      summary.value.added.push(current.char)
      note.value = '这个字已经加进错题本，以后会多考几次。'
    } else if (!result.inWrongBook && wasInWrongBook) {
      summary.value.removed.push(current.char)
      note.value = `连续答对 ${REQUIRED_STREAK} 次，这个字已经移出错题本！`
    } else if (result.inWrongBook) {
      note.value = correct
        ? `再答对 ${REQUIRED_STREAK - result.correctStreak} 次，就能移出错题本。`
        : `这个字还在错题本里，要连续答对 ${REQUIRED_STREAK} 次才能移出。`
    }
  } catch (cause) {
    error.value = `答题结果没有保存：${cause instanceof Error ? cause.message : String(cause)}`
  }
}

/** 这一题的正确答案：听音题是字，选拼音题是拼音。 */
const expected = computed(() => (question.value?.type === 'listen' ? question.value.char : question.value?.pinyin ?? ''))

function choose(option: string): void {
  if (judged.value !== null || !question.value) return
  choice.value = option
  void finish(option === expected.value)
}

/** 答完后标出选对的和选错的选项。 */
function optionClass(option: string): Record<string, boolean> {
  if (judged.value === null) return {}
  return { 'is-right': option === expected.value, 'is-wrong': option === choice.value && option !== expected.value }
}

function onStrokeDone(mistakes: number): void {
  void finish(mistakes <= MAX_STROKE_MISTAKES)
}

/** 孩子自己点了“还不会写”，按答错处理。 */
function onStrokeGiveUp(): void {
  void finish(false)
}

function onStrokeMissing(): void {
  cancelled.value = true
}

function next(): void {
  if (isLast.value) {
    phase.value = 'result'
  } else {
    index.value++
  }
}

/** 中途结束：已经答过的题仍然算数。 */
function quit(): void {
  phase.value = summary.value.total > 0 ? 'result' : 'setup'
}

function restart(): void {
  phase.value = 'setup'
}

/** 结果页上直接再练一遍错题本。 */
function practiceWrongBook(): void {
  scope.value = WRONG
  phase.value = 'setup'
  start()
}
</script>

<template>
  <div class="quiz">
    <div v-if="!store.ready" class="empty card">正在加载…</div>

    <div v-else-if="store.learners.length === 0 || !store.book" class="empty card">
      <p>还没有可以测验的生字，请先添加孩子并导入课本。</p>
      <RouterLink to="/settings" class="btn btn-primary">去设置</RouterLink>
    </div>

    <section v-else-if="phase === 'setup'" class="card setup">
      <h2 class="quiz-title">测验</h2>
      <p class="quiz-lead">选好范围和题型就可以开始了。答错的字会自动收进错题本。</p>

      <label class="field">
        <span class="field-label">考哪些字</span>
        <select v-model="scope" class="field-select">
          <option :value="BOOK">本册全部生字（{{ bookChars.length }} 个）</option>
          <option :value="WRONG">错题本（{{ store.wrongChars.length }} 个）</option>
          <optgroup v-for="unit in store.book.units" :key="unit.title" :label="unit.title">
            <option v-for="lesson in unit.lessons" :key="lesson.id" :value="lesson.id">{{ lesson.title }}（{{ lesson.chars.length }} 个）</option>
          </optgroup>
        </select>
      </label>

      <fieldset class="field">
        <legend class="field-label">题型</legend>
        <label v-for="item in QUIZ_TYPES" :key="item.value" class="type-item">
          <input v-model="types" type="checkbox" :value="item.value" />
          <span>
            <strong>{{ item.label }}</strong>
            <span class="type-hint">{{ item.hint }}</span>
          </span>
        </label>
      </fieldset>

      <fieldset class="field">
        <legend class="field-label">题数</legend>
        <label v-for="item in COUNTS" :key="item" class="count-item">
          <input v-model="count" type="radio" :value="item" />
          {{ item }} 题
        </label>
      </fieldset>

      <p v-if="error" class="quiz-error">{{ error }}</p>
      <button type="button" class="btn btn-primary btn-start" @click="start">开始测验</button>
    </section>

    <section v-else-if="phase === 'playing' && question" class="card play">
      <header class="play-head">
        <span class="play-progress">第 {{ index + 1 }} / {{ questions.length }} 题</span>
        <span class="type-tag">{{ typeLabel }}</span>
        <button type="button" class="btn btn-quit" @click="quit">结束</button>
      </header>

      <div v-if="question.type !== 'stroke' || (judged === null && !cancelled)" class="question">
        <template v-if="question.type === 'listen'">
          <p class="prompt">听一听，选出你听到的字</p>
          <button type="button" class="listen" aria-label="再听一次" @click="play">
            <svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true">
              <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
              <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <span>点我再听一次</span>
          </button>
          <div class="options">
            <button v-for="option in question.options" :key="option" type="button" class="option is-char" :class="optionClass(option)" :disabled="judged !== null" @click="choose(option)">
              {{ option }}
            </button>
          </div>
        </template>

        <template v-else-if="question.type === 'pinyin'">
          <p class="prompt">选出这个字的拼音</p>
          <div class="shown-char">{{ question.char }}</div>
          <div class="options">
            <button v-for="option in question.options" :key="option" type="button" class="option is-pinyin" :class="optionClass(option)" :disabled="judged !== null" @click="choose(option)">
              {{ option }}
            </button>
          </div>
        </template>

        <QuizStroke v-else :key="question.char" :char="question.char" @done="onStrokeDone" @giveup="onStrokeGiveUp" @missing="onStrokeMissing" />
      </div>

      <div v-if="judged !== null" class="feedback" :class="judged ? 'is-right' : 'is-wrong'" role="status">
        <p class="feedback-title">{{ judged ? '答对了！' : '不对哦，再记一记' }}</p>
        <p class="feedback-answer">
          <span class="feedback-char">{{ question.char }}</span>
          <span class="feedback-pinyin">{{ question.pinyin }}</span>
        </p>
        <p v-if="note" class="feedback-note">{{ note }}</p>
        <button type="button" class="btn btn-primary" @click="next">{{ isLast ? '看结果' : '下一题' }}</button>
      </div>

      <div v-else-if="cancelled" class="feedback">
        <button type="button" class="btn btn-primary" @click="next">{{ isLast ? '看结果' : '下一题' }}</button>
      </div>

      <p v-if="error" class="quiz-error">{{ error }}</p>
    </section>

    <section v-else class="card result">
      <h2 class="quiz-title">这次测验</h2>
      <p class="result-score">一共答了 {{ summary.total }} 题，答对 {{ summary.correct }} 题</p>
      <p v-if="summary.total > 0 && summary.correct === summary.total" class="result-cheer">全对，真棒！</p>

      <p v-if="summary.added.length" class="result-line">
        新加入错题本：
        <span v-for="char in summary.added" :key="char" class="result-char is-new">{{ char }}</span>
      </p>
      <p v-if="summary.removed.length" class="result-line">
        已经移出错题本：
        <span v-for="char in summary.removed" :key="char" class="result-char is-out">{{ char }}</span>
      </p>
      <p class="result-line">错题本里现在有 {{ store.wrongChars.length }} 个字。</p>

      <div class="result-actions">
        <button type="button" class="btn btn-primary" @click="restart">再练一次</button>
        <button v-if="store.wrongChars.length" type="button" class="btn" @click="practiceWrongBook">练习错题本</button>
        <RouterLink to="/wrongbook" class="btn">查看错题本</RouterLink>
      </div>
    </section>
  </div>
</template>

<style scoped>
.quiz {
  display: grid;
  gap: var(--space-7);
  max-width: 720px;
  margin: 0 auto;
}

.card {
  padding: 20px;
}

.empty {
  padding: 24px;
  text-align: center;
}

.empty p {
  margin: 0 0 16px;
}

.quiz-title {
  margin: 0 0 4px;
  font-size: var(--fs-20);
  font-weight: 600;
}

.quiz-lead {
  margin: 0 0 16px;
  color: var(--muted);
  font-size: var(--fs-15);
}

.field {
  margin: 0 0 16px;
  padding: 0;
  border: 0;
}

.field-label {
  display: block;
  margin-bottom: 8px;
  color: var(--muted);
  font-size: var(--fs-14);
}

.field-select {
  width: 100%;
  min-height: var(--tap-lg);
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--input-bg);
  font-size: var(--fs-16);
}

.type-item {
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-16);
  cursor: pointer;
}

.type-item + .type-item {
  margin-top: 6px;
}

.type-item input {
  width: 20px;
  height: 20px;
  margin-top: 3px;
  accent-color: var(--accent);
}

.type-hint {
  display: block;
  color: var(--muted);
  font-size: var(--fs-13);
}

.count-item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  margin-right: 18px;
  font-size: var(--fs-16);
  cursor: pointer;
}

.count-item input {
  width: 20px;
  height: 20px;
  accent-color: var(--accent);
}

.quiz-error {
  margin: 0 0 12px;
  color: var(--accent);
  font-size: var(--fs-14);
}

.btn-start {
  width: 100%;
  min-height: var(--tap-xl);
  font-size: var(--fs-18);
}

.play-head {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  margin-bottom: 16px;
}

.play-progress {
  font-size: var(--fs-15);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.type-tag {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: var(--fs-13);
  font-weight: 600;
}

.btn-quit {
  margin-left: auto;
  min-height: 36px;
  padding: 0 14px;
  font-size: var(--fs-14);
}

.question {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.prompt {
  margin: 0 0 12px;
  font-size: var(--fs-18);
  font-weight: 500;
  text-align: center;
}

.listen {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  margin-bottom: 20px;
  padding: 14px 32px;
  border: 0;
  border-radius: 18px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: var(--fs-14);
}

.listen:active {
  transform: scale(0.97);
}

.shown-char {
  margin-bottom: 16px;
  font-family: var(--kai);
  font-size: min(34vw, 150px);
  line-height: 1.1;
}

.options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-5);
  width: 100%;
}

.option {
  min-height: 96px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--input-bg);
  transition: border-color 0.15s, background-color 0.15s, transform 0.1s;
}

.option:hover {
  border-color: var(--line-hover);
}

.option:active {
  transform: scale(0.97);
}

.option.is-char {
  font-family: var(--kai);
  font-size: var(--fs-48);
  line-height: 1.1;
}

.option.is-pinyin {
  font-family: var(--pinyin);
  font-size: var(--fs-26);
}

.option:disabled {
  cursor: default;
  opacity: 1;
}

.option.is-right {
  border-color: var(--green);
  background: var(--green-soft);
  color: var(--green);
}

.option.is-wrong {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.feedback {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-4);
  margin-top: 4px;
}

.feedback-title {
  margin: 0;
  font-size: var(--fs-24);
  font-weight: 600;
}

.feedback.is-right .feedback-title {
  color: var(--green);
}

.feedback.is-wrong .feedback-title {
  color: var(--accent);
}

.feedback-answer {
  display: flex;
  align-items: baseline;
  gap: var(--space-5);
  margin: 0;
}

.feedback-char {
  font-family: var(--kai);
  font-size: var(--fs-64);
  line-height: 1.1;
}

.feedback-pinyin {
  font-family: var(--pinyin);
  font-size: var(--fs-26);
}

.feedback-note {
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-14);
  text-align: center;
}

.result-score {
  margin: 8px 0 0;
  font-size: var(--fs-18);
  font-weight: 600;
}

.result-cheer {
  margin: 4px 0 0;
  color: var(--green);
  font-size: var(--fs-18);
  font-weight: 600;
}

.result-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin: 12px 0 0;
  font-size: var(--fs-15);
}

.result-char {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  font-family: var(--kai);
  font-size: var(--fs-28);
}

.result-char.is-new {
  background: var(--accent-soft);
  color: var(--accent);
}

.result-char.is-out {
  background: var(--green-soft);
  color: var(--green);
}

.result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  margin-top: 20px;
}

.result-actions .btn {
  flex: 1 1 140px;
  text-decoration: none;
}

@media (min-width: 700px) {
  .options {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
