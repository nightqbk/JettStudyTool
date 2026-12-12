import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import { storeActions } from './store'
import './style.css'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'study', component: () => import('./views/StudyView.vue') },
    { path: '/chars', name: 'chars', component: () => import('./views/CharLibraryView.vue') },
    { path: '/quiz', name: 'quiz', component: () => import('./views/QuizView.vue') },
    { path: '/wrongbook', name: 'wrongbook', component: () => import('./views/WrongBookView.vue') },
    { path: '/history', name: 'history', component: () => import('./views/HistoryView.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
  ],
})

void storeActions.load()

createApp(App).use(router).mount('#app')
