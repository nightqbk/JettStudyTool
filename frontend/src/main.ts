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
    { path: '/wrongbook/print', name: 'wrongbook-print', component: () => import('./views/WrongPrintView.vue') },
    { path: '/history', name: 'history', component: () => import('./views/HistoryView.vue') },
    { path: '/task', name: 'task', component: () => import('./views/TaskSetupView.vue') },
    { path: '/task/run', name: 'task-run', component: () => import('./views/TaskRunView.vue') },
    { path: '/task/result', name: 'task-result', component: () => import('./views/TaskResultView.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
  ],
})

void storeActions.load()

createApp(App).use(router).mount('#app')
