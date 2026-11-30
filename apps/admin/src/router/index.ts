import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import AdminLayout from '@/layouts/AdminLayout.vue';
import { getAdminToken } from '@/api/admin';

/**
 * 后台路由。守卫只负责导航控制，
 * 真正的身份与权限校验由后端的 AdminGuard 执行。
 */
const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/views/AdminLoginView.vue') },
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

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
});

router.beforeEach((to) => {
  const hasToken = Boolean(getAdminToken());
  if (to.path !== '/login' && !hasToken) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (to.path === '/login' && hasToken) {
    return { path: '/dashboard' };
  }
  return true;
});

export default router;
