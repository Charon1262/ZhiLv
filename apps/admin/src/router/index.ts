import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import AdminLayout from '@/layouts/AdminLayout.vue';

/**
 * 后台路由按原型 admin.html 的 6 个面板规划，
 * 权限点（content.poi.update 等）在 M18 落地时接入路由守卫。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: AdminLayout,
    children: [
      { path: '', redirect: '/dashboard' },
      { path: 'dashboard', name: 'dashboard', component: () => import('@/views/DashboardView.vue') },
      { path: 'content', name: 'content', component: () => import('@/views/ContentView.vue') },
      { path: 'tags', name: 'tags', component: () => import('@/views/TagsView.vue') },
      { path: 'tips', name: 'tips', component: () => import('@/views/TipsView.vue') },
      { path: 'links', name: 'links', component: () => import('@/views/LinksView.vue') },
      { path: 'users', name: 'users', component: () => import('@/views/UsersView.vue') },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
