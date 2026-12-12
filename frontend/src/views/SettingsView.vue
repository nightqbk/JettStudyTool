<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { addLearner, fetchMeta, importTextbook } from '../api'
import { store, storeActions } from '../store'
import { clearStrokeCache } from '../strokeCache'
import type { AppMeta } from '../types'

const newName = ref('')
const adding = ref(false)
const switching = ref(false)
const error = ref('')
const meta = ref<AppMeta | null>(null)
const addresses = ref<string[]>([])

async function submit(): Promise<void> {
  const name = newName.value.trim()
  if (!name || adding.value) return
  adding.value = true
  error.value = ''
  try {
    const learner = await addLearner(name)
    newName.value = ''
    await storeActions.selectLearner(learner.id)
    await storeActions.load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    adding.value = false
  }
}

onMounted(async () => {
  try {
    meta.value = await fetchMeta()
    const response = await fetch('/api/network')
    if (response.ok) addresses.value = ((await response.json())?.addresses ?? []) as string[]
  } catch {
    addresses.value = []
  }
})

const visitUrls = computed(() => addresses.value.map((address) => `http://${address}:5180`))

const importing = ref(false)
const importMessage = ref('')

/** 把 data/characters.json 里的课本和生字重新导入数据库，家长改过的拼音和例句会保留。 */
async function importSource(): Promise<void> {
  if (importing.value) return
  importing.value = true
  error.value = ''
  importMessage.value = ''
  try {
    const stats = await importTextbook()
    clearStrokeCache()
    await storeActions.load()
    meta.value = await fetchMeta()
    importMessage.value = `导入完成：${stats.bookCount} 册课本，${stats.lessonCount} 篇课文，${stats.charCount} 个生字，其中 ${stats.writeCount} 个要求会写。`
  } catch (cause) {
    importMessage.value = `导入失败：${cause instanceof Error ? cause.message : String(cause)}`
  } finally {
    importing.value = false
  }
}

async function switchLearner(id: number): Promise<void> {
  if (id === store.learnerId) return
  switching.value = true
  error.value = ''
  try {
    await storeActions.selectLearner(id)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    switching.value = false
  }
}
</script>

<template>
  <div class="settings">
    <section class="card panel">
      <h2 class="panel-title">孩子</h2>
      <p class="panel-text">每个孩子有自己的学习记录和错题本。</p>

      <ul class="learner-list">
        <li v-for="item in store.learners" :key="item.id" class="learner-item">
          <span class="learner-name">{{ item.name }}</span>
          <span v-if="item.id === store.learnerId" class="learner-current">当前</span>
          <button v-else type="button" class="btn btn-switch" :disabled="switching" @click="switchLearner(item.id)">切换到这个孩子</button>
        </li>
      </ul>

      <form class="add-form" @submit.prevent="submit">
        <input v-model="newName" class="add-input" type="text" maxlength="12" placeholder="孩子的名字" />
        <button type="submit" class="btn btn-primary" :disabled="adding || !newName.trim()">{{ adding ? '添加中…' : '添加' }}</button>
      </form>
      <p v-if="error" class="panel-error">{{ error }}</p>
    </section>

    <section class="card panel">
      <h2 class="panel-title">家里的其他设备怎么访问</h2>
      <ol class="panel-steps">
        <li>让电脑和手机或平板连上同一个 Wi-Fi。</li>
        <li>在手机或平板的浏览器里打开下面的地址。</li>
        <li>打不开时，检查 Windows 防火墙是否允许本程序访问网络。</li>
      </ol>
      <ul v-if="visitUrls.length" class="url-list">
        <li v-for="url in visitUrls" :key="url"><code>{{ url }}</code></li>
      </ul>
      <p v-else class="panel-text">暂时取不到这台电脑的局域网地址，请在本机打开的页面地址栏里查看。</p>
    </section>

    <section class="card panel">
      <h2 class="panel-title">课本和生字</h2>
      <ul v-if="store.books.length" class="book-list">
        <li v-for="book in store.books" :key="book.id">
          <strong>{{ book.title }}</strong>
          <span>共 {{ book.charCount }} 个生字，其中 {{ book.writeCount }} 个要求会写。</span>
        </li>
      </ul>
      <p v-else class="panel-text">数据库里还没有课本，请把生字表文件 data/characters.json 准备好，再点下面的“重新导入”。</p>
      <p v-if="meta && !meta.verified" class="panel-warning">
        生字表按 2024 修订版课本从网络资料整理，还没有对照纸质课本核对。如果发现和课本不一致，请告诉我们。
      </p>
      <p class="panel-text">一年级下册的例句还没有写。在字卡上点“编辑”，可以校正多音字的拼音，也可以增改例句。</p>

      <div class="import-box">
        <p class="panel-text">
          课本和生字都保存在数据库文件 data/app.db 里。改了 data/characters.json 之后，要在这里重新导入才会生效；家长改过的拼音和例句会保留。
        </p>
        <p v-if="meta?.sourceChanged" class="panel-warning">data/characters.json 在上次导入之后改过了，需要重新导入。</p>
        <p v-if="importMessage" class="panel-message">{{ importMessage }}</p>
        <button type="button" class="btn" :disabled="importing" @click="importSource">{{ importing ? '正在导入…' : '重新导入生字表' }}</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.settings {
  display: grid;
  gap: var(--space-7);
  max-width: 720px;
}

.panel {
  padding: 20px;
}

.panel-title {
  margin: 0 0 8px;
  font-size: var(--fs-18);
  font-weight: 600;
}

.panel-text {
  margin: 8px 0;
  color: var(--muted);
  font-size: var(--fs-15);
}

.book-list {
  margin: 8px 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-3);
  font-size: var(--fs-15);
}

.book-list li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-4);
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface);
}

.panel-warning {
  margin: 10px 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: var(--fs-15);
}

.panel-message {
  margin: 10px 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--green-soft);
  color: var(--green);
  font-size: var(--fs-15);
}

.import-box {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.btn-switch {
  margin-left: auto;
  min-height: var(--tap-sm);
  padding: 0 12px;
  font-size: var(--fs-14);
}

.panel-error {
  margin: 10px 0 0;
  color: var(--accent);
  font-size: var(--fs-14);
}

.panel-steps {
  margin: 8px 0;
  padding-left: 20px;
  color: var(--muted);
  font-size: var(--fs-15);
}

.url-list {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.url-list code {
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--chip-bg);
  font-size: var(--fs-16);
}

.learner-list {
  margin: 12px 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-3);
}

.learner-item {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-17);
}

.learner-current {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--green-soft);
  color: var(--green);
  font-size: var(--fs-13);
}

.add-form {
  display: flex;
  gap: var(--space-4);
}

.add-input {
  flex: 1;
  min-width: 0;
  min-height: var(--tap-lg);
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--input-bg);
  font-size: var(--fs-16);
}
</style>
