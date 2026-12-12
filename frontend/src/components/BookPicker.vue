<script setup lang="ts">
import { ref } from 'vue'
import { store, storeActions } from '../store'

const switching = ref(false)

async function onSwitch(event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement
  if (select.value === store.bookId) return
  // 选完后移开焦点，之后按左右方向键不会再换一册课本
  select.blur()
  switching.value = true
  try {
    await storeActions.selectBook(select.value)
  } finally {
    switching.value = false
  }
}
</script>

<template>
  <label v-if="store.books.length === 1" class="book-label">{{ store.book?.title }}</label>
  <select v-else class="book-select" :value="store.bookId ?? ''" aria-label="选择课本" :disabled="switching" @change="onSwitch">
    <option v-for="book in store.books" :key="book.id" :value="book.id">{{ book.title }}</option>
  </select>
</template>
