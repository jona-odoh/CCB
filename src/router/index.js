import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'Login',
      component: () => import('@/views/Login.vue'),
      meta: { requiresAuth: false, layout: 'blank' },
    },
    {
      path: '/change-password',
      name: 'ForceChangePassword',
      component: () => import('@/views/ForceChangePassword.vue'),
      meta: { requiresAuth: true, layout: 'blank' },
    },
    {
      path: '/setup',
      name: 'Setup',
      component: () => import('@/views/Setup.vue'),
      meta: { requiresAuth: true, layout: 'blank' },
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
      meta: { requiresAuth: true, roles: ['director', 'admin', 'registry', 'verification', 'viewer'] },
    },
    {
      path: '/organizations/:id',
      name: 'OrganizationView',
      component: () => import('@/views/Organizations/View.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'registry', 'verification', 'viewer'] },
    },
    {
      path: '/declarants',
      name: 'Declarants',
      component: () => import('@/views/Declarants/Index.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'registry', 'verification', 'viewer'] },
    },
    {
      path: '/declarants/:id',
      name: 'DeclarantView',
      component: () => import('@/views/Declarants/View.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'registry', 'verification', 'viewer'] },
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
      meta: { requiresAuth: true, roles: ['director', 'admin', 'registry', 'viewer'] },
    },
    {
      path: '/declaration-due',
      name: 'DeclarationDue',
      component: () => import('@/views/DeclarationDue.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'registry', 'verification', 'viewer'] },
    },
    {
      path: '/asset-verification',
      name: 'AssetVerification',
      component: () => import('@/views/AssetVerification.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'verification', 'viewer'] },
    },
    {
      path: '/verification-due',
      redirect: '/declaration-due',
    },
    {
      path: '/visits',
      name: 'Visits',
      component: () => import('@/views/Visits.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'verification', 'viewer'] },
    },
    {
      path: '/activities',
      name: 'Activities',
      component: () => import('@/views/Activities.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin', 'verification', 'viewer'] },
    },
    {
      path: '/reports',
      name: 'Reports',
      component: () => import('@/views/Reports.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/manual',
      name: 'Manual',
      component: () => import('@/views/Manual.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/settings',
      name: 'Settings',
      component: () => import('@/views/Settings.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin'] },
    },
    {
      path: '/license',
      name: 'License',
      component: () => import('@/views/License.vue'),
      meta: { requiresAuth: true, roles: ['director', 'admin'] },
    },
  ],
});

router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore();

  // Always await auth initialization first (cached promise, runs once)
  await authStore.initAuth();

  if (!authStore.isAuthenticated && to.meta.requiresAuth) {
    return next({ name: 'Login' });
  }

  if (authStore.isAuthenticated && to.name === 'Login') {
    if (authStore.mustChangePassword) {
      return next({ name: 'ForceChangePassword' });
    }
    return next({ name: 'Dashboard' });
  }

  // Force password change on first login before accessing dashboard or setup
  if (authStore.isAuthenticated && authStore.mustChangePassword && to.name !== 'ForceChangePassword') {
    return next({ name: 'ForceChangePassword' });
  }
  if (authStore.isAuthenticated && !authStore.mustChangePassword && to.name === 'ForceChangePassword') {
    return next({ name: 'Dashboard' });
  }

  // Check if first-time setup is needed (for authenticated users not on setup/change-password page)
  if (authStore.isAuthenticated && to.name !== 'Setup' && to.name !== 'ForceChangePassword' && to.meta.requiresAuth) {
    const settingsStore = useSettingsStore();
    await settingsStore.loadSettings();
    if (!settingsStore.stateName) {
      return next({ name: 'Setup' });
    }
  }

  // Check role permissions
  if (to.meta.roles) {
    const allowedRoles = to.meta.roles;
    if (!allowedRoles.includes(authStore.userRole)) {
      return next({ name: 'Dashboard' });
    }
  }

  next();
});

export default router;
