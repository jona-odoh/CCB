// Audit logging service
import { db } from './db';
import { useAuthStore } from '@/stores/auth';

export async function logAudit(entry) {
  try {
    const authStore = useAuthStore.getState?.() || { user: null };
    const userId = authStore.user?.id || null;
    const userName = authStore.user?.full_name || 'System';

    await db.execute(
      `INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        db.generateId(),
        userId,
        userName,
        entry.action,
        entry.entity || null,
        entry.entityId || null,
        entry.details ? JSON.stringify(entry.details) : null,
        db.nowISO(),
      ]
    );
  } catch (error) {
    // Don't throw - audit logging failures shouldn't break the main flow
    console.error('Audit log failed:', error);
  }
}

// Convenience functions
export const audit = {
  login: (userId, userName) =>
    logAudit({ action: 'login', entity: 'user', entityId: userId, details: { userName } }),

  create: (entity, entityId, details) =>
    logAudit({ action: 'create', entity, entityId, details }),

  update: (entity, entityId, details) =>
    logAudit({ action: 'update', entity, entityId, details }),

  delete: (entity, entityId, details) =>
    logAudit({ action: 'delete', entity, entityId, details }),

  printSlip: (declarationId, slipNumber, declarantName) =>
    logAudit({
      action: 'print_slip',
      entity: 'declaration',
      entityId: declarationId,
      details: { slipNumber, declarantName },
    }),

  import: (entity, count, details) =>
    logAudit({ action: 'import', entity, details: { count, ...details } }),
};