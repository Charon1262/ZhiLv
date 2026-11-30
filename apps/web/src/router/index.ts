import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';
import MobileLayout from '@/layouts/MobileLayout.vue';
import { useSessionStore } from '@/stores/session';

/**
 * 路由按原型 mobile.html 的 13 屏规划。
 * 公开：首页（未登录可浏览）、登录页；其余需登录。
 */
const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
  {
    path: '/',
    component: MobileLayout,
    children: [
      { path: '', redirect: '/home' },
      { path: 'home', name: 'home', component: () => import('@/views/HomeView.vue') },
      {
        path: 'plan',
        name: 'plan',
        component: () => import('@/views/PlanView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'trips',
        name: 'trips',
        component: () => import('@/views/TripsView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'profile',
        name: 'profile',
        component: () => import('@/views/ProfileView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'plan/chat',
        name: 'plan-chat',
        component: () => import('@/views/ChatView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'plan/import',
        name: 'plan-import',
        component: () => import('@/views/ImportView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'trips/:id',
        name: 'trip-detail',
        component: () => import('@/views/TripDetailView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'destinations/:id',
        name: 'destination-detail',
        component: () => import('@/views/DestinationDetailView.vue'),
      },
      {
        path: 'pois/:id',
        name: 'poi-detail',
        component: () => import('@/views/PoiDetailView.vue'),
      },
      {
        path: 'favorites',
        name: 'favorites',
        component: () => import('@/views/FavoritesView.vue'),
        meta: { requiresAuth: true },
      },
      {
        path: 'preferences',
        name: 'preferences',
        component: () => import('@/views/PreferencesView.vue'),
        meta: { requiresAuth: true },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue') },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach((to) => {
  const session = useSessionStore();
  if (to.meta.requiresAuth && !session.isLoggedIn) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (to.path === '/login' && session.isLoggedIn) {
    return { path: '/home' };
  }
  return true;
});

export default router;
