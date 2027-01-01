import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'Login',
      component: () => import('@/views/Login.vue'),
      meta: { requiresAuth: false },
    },
    {
      path: '/',
      name: 'Dashboard',
      component: () => import('@/views/Dashboard.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/organizations',
      name: 'Organizations',
      component: () => import('@/views/Organizations/Index.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/organizations/:id',
      name: 'OrganizationView',
      component: () => import('@/views/Organizations/View.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/declarants',
      name: 'Declarants',
      component: () => import('@/views/Declarants/Index.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/declarants/:id',
      name: 'DeclarantView',
      component: () => import('@/views/Declarants/View.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/defaulters',
      name: 'Defaulters',
      component: () => import('@/views/Defaulters.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/declarations',
      name: 'Declarations',
      component: () => import('@/views/Declarations/Index.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/settings',
      name: 'Settings',
      component: () => import('@/views/Settings.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin'] },
    },
  ],
});

router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore();

  if (!authStore.isAuthenticated && to.meta.requiresAuth) {
    return next({ name: 'Login' });
  }

  if (authStore.isAuthenticated && to.name === 'Login') {
    return next({ name: 'Dashboard' });
  }

  // Check role permissions
  if (to.meta.roles) {
    const allowedRoles = to.meta.roles as string[];
    if (!allowedRoles.includes(authStore.userRole)) {
      return next({ name: 'Dashboard' });
    }
  }

  next();
});

export default router;