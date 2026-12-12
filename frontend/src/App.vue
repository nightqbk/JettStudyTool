<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { addLearner } from './api'
import { currentLearner, store, storeActions } from './store'
import { studyMenuOpen } from './ui'

const route = useRoute()
const learner = currentLearner
const switching = ref(false)

// 点了导航里的任何一项就收起手机上的菜单
watch(
  () => route.fullPath,
  () => {
    studyMenuOpen.value = false
  },
)

const learnerName = computed(() => learner.value?.name ?? '请先添加孩子')
/** 学字页和限时任务运行页整页高度固定为屏幕高度，字卡占满剩余空间，不出现滚动条 */
const fitScreen = computed(() => route.name === 'study' || route.name === 'task-run')

async function onSwitch(event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement
  const id = Number(select.value)
  if (!id || id === store.learnerId) return
  // 选完后移开焦点，之后按左右方向键不会再切换孩子
  select.blur()
  switching.value = true
  try {
    await storeActions.selectLearner(id)
  } finally {
    switching.value = false
  }
}
</script>

<template>
  <div class="app" :class="{ 'is-fit': fitScreen, 'is-study': fitScreen, 'is-menu-open': fitScreen && studyMenuOpen }">
    <div v-if="fitScreen && studyMenuOpen" class="menu-backdrop" aria-hidden="true" @click="studyMenuOpen = false"></div>
    <header class="app-bar">
      <RouterLink to="/" class="brand">
        <span class="brand-mark" aria-hidden="true">字</span>
        <span class="brand-name">识字小工具</span>
      </RouterLink>
      <nav class="app-nav" aria-label="主导航">
        <RouterLink to="/" class="app-nav-link" :class="{ 'is-active': route.name === 'study' }">学字</RouterLink>
        <RouterLink to="/chars" class="app-nav-link" :class="{ 'is-active': route.name === 'chars' }">字库</RouterLink>
        <RouterLink to="/quiz" class="app-nav-link" :class="{ 'is-active': route.name === 'quiz' }">测验</RouterLink>
        <RouterLink to="/wrongbook" class="app-nav-link" :class="{ 'is-active': route.name === 'wrongbook' }">
          错题本<span v-if="store.wrongChars.length" class="app-nav-count">{{ store.wrongChars.length }}</span>
        </RouterLink>
        <RouterLink to="/history" class="app-nav-link" :class="{ 'is-active': route.name === 'history' }">记录</RouterLink>
        <RouterLink to="/task" class="app-nav-link" :class="{ 'is-active': ['task', 'task-run', 'task-result'].includes(String(route.name)) }">任务</RouterLink>
        <RouterLink to="/settings" class="app-nav-link" :class="{ 'is-active': route.name === 'settings' }">设置</RouterLink>
      </nav>
      <label class="learner-switch">
        <span class="sr-only">当前孩子</span>
        <select :value="store.learnerId ?? ''" :disabled="switching || store.learners.length === 0" @change="onSwitch">
          <option v-if="store.learners.length === 0" value="">还没有孩子</option>
          <option v-for="item in store.learners" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </label>
      <button
        v-if="fitScreen"
        type="button"
        class="menu-toggle"
        :aria-expanded="studyMenuOpen"
        @click="studyMenuOpen = !studyMenuOpen"
      >
        {{ studyMenuOpen ? '收起' : '菜单' }}
      </button>
    </header>

    <main class="app-main">
      <div v-if="store.error" class="app-error">加载失败：{{ store.error }}，请刷新重试。</div>
      <RouterView v-else />
    </main>
  </div>
</template>

<style scoped>
.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.app-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: var(--space-5);
  padding: 8px 16px;
  padding-top: calc(8px + env(safe-area-inset-top));
  background: var(--bg-glass);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--line);
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-right: auto;
  color: var(--ink);
  text-decoration: none;
  font-weight: 600;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--accent);
  color: var(--on-accent);
  font-family: var(--kai);
  font-size: var(--fs-20);
}

.brand-name {
  font-size: var(--fs-17);
}

.app-nav {
  display: flex;
  gap: var(--space-1);
}

.app-nav-link {
  padding: 6px 12px;
  border-radius: 999px;
  color: var(--muted);
  text-decoration: none;
  font-size: var(--fs-15);
  font-weight: 500;
}

.app-nav-link.is-active {
  background: var(--accent-soft);
  color: var(--accent);
}

.app-nav-count {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--on-accent);
  font-size: var(--fs-12);
  font-weight: 600;
  line-height: 1;
}

.learner-switch select {
  min-height: 38px;
  padding: 0 30px 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  font-size: var(--fs-15);
}

/* 学字页手机上的菜单开关，默认隐藏（只在窄屏显示） */
.menu-toggle {
  display: none;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--card);
  font-size: var(--fs-14);
  color: var(--muted);
}

.menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
  background: var(--scrim);
}

.app-main {
  flex: 1;
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 16px;
}

.app-error {
  padding: 16px;
  border-radius: var(--radius);
  background: var(--accent-soft);
  color: var(--accent);
}

/* 学字页：整页高度等于屏幕高度，内容区自己滚动（只有屏幕太矮放不下时才会滚动） */
.app.is-fit {
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.app.is-fit .app-main {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 12px 16px;
  overflow-y: auto;
}

@media (max-width: 639px) {
  .app.is-fit .app-main {
    padding: 8px 12px;
  }
}

@media (max-width: 480px) {
  .brand-name {
    display: none;
  }
}

/* 窄屏放不下四个入口和切换孩子，改到设置页里切换 */
@media (max-width: 640px) {
  .brand {
    display: none;
  }

  .app-nav {
    margin-right: auto;
  }

  .app-nav-link {
    padding: 6px 9px;
  }

  .learner-switch {
    display: none;
  }

  /* 学字时先收起导航和选择项，让出空间给字卡；点“菜单”再展开 */
  .app.is-study .app-nav,
  .app.is-study .learner-switch {
    display: none;
  }

  .app.is-study .menu-toggle {
    display: inline-flex;
    align-items: center;
    margin-left: auto;
  }

  .app.is-study.is-menu-open .app-bar {
    z-index: 30;
    flex-wrap: wrap;
    box-shadow: var(--shadow-menu);
  }

  .app.is-study.is-menu-open .app-nav {
    display: flex;
    order: 2;
    width: 100%;
    flex-wrap: wrap;
    margin-right: 0;
  }

  .app.is-study.is-menu-open .learner-switch {
    display: block;
    order: 3;
  }
}

@media (min-width: 641px) {
  .menu-backdrop {
    display: none;
  }
}

/* 打印错题练习纸时隐藏全站顶栏和错误提示，只留打印内容 */
@media print {
  .app-bar,
  .app-error {
    display: none !important;
  }

  .app,
  .app-main {
    display: block;
    max-width: none;
    padding: 0;
    margin: 0;
  }
}
</style>
