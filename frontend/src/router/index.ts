import {createRouter, createWebHashHistory} from 'vue-router'

import ProjectManagement from '../views/ProjectManagement.vue'
import PersonalNotes from '../views/PersonalNotes.vue'
import KnowledgeBase from '../views/KnowledgeBase.vue'
import Settings from '../views/Settings.vue'

const routes = [
  {path: '/', redirect: '/projects'},
  {path: '/projects', name: 'projects', component: ProjectManagement, meta: {title: '待办', icon: 'kanban'}},
  {path: '/notes', name: 'notes', component: PersonalNotes, meta: {title: '日志', icon: 'book-open'}},
  {path: '/knowledge', name: 'knowledge', component: KnowledgeBase, meta: {title: '知识', icon: 'brain'}},
  {path: '/settings', name: 'settings', component: Settings, meta: {title: '设置', icon: 'settings'}},
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

export default router
