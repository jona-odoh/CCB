// Auth store - Pinia
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { db } from '@/services/db';
import * as crypto from 'crypto-js';

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null);
  const isLoading = ref(false);
  const error = ref(null);
  let initPromise = null;

  const isAuthenticated = computed(() => !!user.value);
  const userRole = computed(() => user.value?.role || '');
  const mustChangePassword = computed(() => Number(user.value?.must_change_password) === 1);
  const isDirector = computed(() => user.value?.role === 'director');
  const isAdmin = computed(() => ['director', 'admin'].includes(user.value?.role || ''));
  const isRegistry = computed(() => ['director', 'admin', 'registry'].includes(user.value?.role || ''));
  const isVerification = computed(() => ['director', 'admin', 'verification'].includes(user.value?.role || ''));
  const isViewer = computed(() => user.value?.role === 'viewer');

  function hashPassword(password) {
    return crypto.SHA256(password).toString(crypto.enc.Hex);
  }

  async function initAuth() {
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const stored = localStorage.getItem('ccb_auth_user');
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          // Verify user still exists and is active
          const dbUser = await db.selectOne(
            `SELECT id, full_name, username, role, phone, is_active, COALESCE(must_change_password, 0) as must_change_password FROM users WHERE id = ? AND is_active = 1`,
            [parsed.id]
          );
          if (dbUser) {
            user.value = {
              id: dbUser.id,
              full_name: dbUser.full_name,
              username: dbUser.username,
              role: dbUser.role,
              phone: dbUser.phone,
              must_change_password: dbUser.must_change_password,
            };
            localStorage.setItem('ccb_auth_user', JSON.stringify(user.value));
          } else {
            logout();
          }
        } catch (err) {
          console.error('initAuth error:', err);
          logout();
        }
      }
    })();

    return initPromise;
  }

  async function login(username, password) {
    isLoading.value = true;
    error.value = null;

    try {
      const hashed = hashPassword(password);
      const dbUser = await db.selectOne(
        `SELECT id, full_name, username, role, phone, is_active, COALESCE(must_change_password, 0) as must_change_password FROM users WHERE username = ? AND password_hash = ?`,
        [username, hashed]
      );

      if (!dbUser) {
        error.value = 'Invalid username or password';
        return false;
      }

      if (!dbUser.is_active) {
        error.value = 'Account is deactivated';
        return false;
      }

      // Update last_login_at
      await db.execute(
        `UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`,
        [db.nowISO(), db.nowISO(), dbUser.id]
      );

      user.value = {
        id: dbUser.id,
        full_name: dbUser.full_name,
        username: dbUser.username,
        role: dbUser.role,
        phone: dbUser.phone,
        must_change_password: dbUser.must_change_password,
      };

      localStorage.setItem('ccb_auth_user', JSON.stringify(user.value));

      // Log audit
      await db.execute(
        `INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, 'login', 'user', ?, ?, ?)`,
        [db.generateId(), dbUser.id, dbUser.full_name, dbUser.id, JSON.stringify({ username }), db.nowISO()]
      );

      return true;
    } catch (err) {
      console.error('Login error:', err);
      error.value = String(err?.message || err);
      return false;
    } finally {
      isLoading.value = false;
    }
  }

  function logout() {
    user.value = null;
    localStorage.removeItem('ccb_auth_user');
    initPromise = null;
  }

  async function changePassword(currentPassword, newPassword) {
    if (!user.value) return { success: false, error: 'Not authenticated' };

    const hashedCurrent = hashPassword(currentPassword);
    const dbUser = await db.selectOne(
      `SELECT password_hash FROM users WHERE id = ?`,
      [user.value.id]
    );

    if (!dbUser || dbUser.password_hash !== hashedCurrent) {
      return { success: false, error: 'Current password is incorrect' };
    }

    const hashedNew = hashPassword(newPassword);
    await db.execute(
      `UPDATE users SET password_hash = ?, updated_at = ?, must_change_password = 0 WHERE id = ?`,
      [hashedNew, db.nowISO(), user.value.id]
    );

    // Update settings flag
    await db.execute(
      `UPDATE settings SET value = '0' WHERE key = 'must_change_password'`,
      []
    );

    user.value = { ...user.value, must_change_password: 0 };
    localStorage.setItem('ccb_auth_user', JSON.stringify(user.value));

    return { success: true };
  }

  async function resetUserPassword(userId, newPassword) {
    const hashed = hashPassword(newPassword);
    const result = await db.execute(
      `UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?`,
      [hashed, db.nowISO(), userId]
    );
    return { success: result.rows_affected > 0 };
  }

  return {
    user,
    isLoading,
    error,
    isAuthenticated,
    userRole,
    mustChangePassword,
    isDirector,
    isAdmin,
    isRegistry,
    isVerification,
    isViewer,
    initAuth,
    login,
    logout,
    changePassword,
    resetUserPassword,
  };
}, {
  persist: true,
});