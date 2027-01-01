// Auth store - Pinia
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { db } from '@/services/db';
import * as crypto from 'crypto-js';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<{
    id: string;
    full_name: string;
    username: string;
    role: string;
    phone: string;
  } | null>(null);
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  const isAuthenticated = computed(() => !!user.value);
  const userRole = computed(() => user.value?.role || '');
  const isDirector = computed(() => user.value?.role === 'director');
  const isAdmin = computed(() => ['director', 'admin'].includes(user.value?.role || ''));
  const isRegistry = computed(() => ['director', 'admin', 'registry'].includes(user.value?.role || ''));
  const isVerification = computed(() => ['director', 'admin', 'verification'].includes(user.value?.role || ''));
  const isViewer = computed(() => user.value?.role === 'viewer');

  function hashPassword(password: string): string {
    return crypto.SHA256(password).toString(crypto.enc.Hex);
  }

  async function initAuth(): Promise<void> {
    const stored = localStorage.getItem('ccb_auth_user');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        // Verify user still exists and is active
        const dbUser = await db.selectOne(
          `SELECT id, full_name, username, role, phone, is_active FROM users WHERE id = ? AND is_active = 1`,
          [parsed.id]
        );
        if (dbUser) {
          user.value = {
            id: dbUser.id,
            full_name: dbUser.full_name,
            username: dbUser.username,
            role: dbUser.role,
            phone: dbUser.phone,
          };
        } else {
          logout();
        }
      } catch {
        logout();
      }
    }
  }

  async function login(username: string, password: string): Promise<boolean> {
    isLoading.value = true;
    error.value = null;

    try {
      const hashed = hashPassword(password);
      const dbUser = await db.selectOne(
        `SELECT id, full_name, username, role, phone, is_active FROM users WHERE username = ? AND password_hash = ?`,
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
      error.value = 'Login failed. Please try again.';
      return false;
    } finally {
      isLoading.value = false;
    }
  }

  function logout(): void {
    user.value = null;
    localStorage.removeItem('ccb_auth_user');
  }

  async function changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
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
      `UPDATE settings SET value = '0', updated_at = ? WHERE key = 'must_change_password'`,
      [db.nowISO()]
    );

    return { success: true };
  }

  async function resetUserPassword(userId: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
    const hashed = hashPassword(newPassword);
    const result = await db.execute(
      `UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`,
      [hashed, db.nowISO(), userId]
    );
    return { success: result.rows_affected > 0 };
  }

  function getMustChangePassword(): boolean {
    return localStorage.getItem('ccb_must_change_password') === '1';
  }

  function setMustChangePassword(value: boolean): void {
    localStorage.setItem('ccb_must_change_password', value ? '1' : '0');
  }

  return {
    user,
    isLoading,
    error,
    isAuthenticated,
    userRole,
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
    getMustChangePassword,
    setMustChangePassword,
  };
}, {
  persist: true,
});