// Database service - SQLite via tauri-plugin-sql
import { invoke } from '@tauri-apps/api/core';
import * as crypto from 'crypto-js';

class DatabaseService {
  static #instance = null;
  #loadPromise = null;

  constructor() {}

  static getInstance() {
    if (!DatabaseService.#instance) {
      DatabaseService.#instance = new DatabaseService();
    }
    return DatabaseService.#instance;
  }

  async #ensureLoaded() {
    if (!this.#loadPromise) {
      this.#loadPromise = invoke('plugin:sql|load', { db: 'sqlite:ccb.db' });
    }
    try {
      await this.#loadPromise;
    } catch (error) {
      // Reset promise so it can retry on next call
      this.#loadPromise = null;
      throw error;
    }
  }

  async execute(sql, params = []) {
    await this.#ensureLoaded();
    try {
      const result = await invoke('plugin:sql|execute', {
        db: 'sqlite:ccb.db',
        query: sql,
        values: params,
      });
      return result;
    } catch (error) {
      console.error('Database execute error:', error, 'SQL:', sql, 'Params:', params);
      throw error;
    }
  }

  async select(sql, params = []) {
    await this.#ensureLoaded();
    try {
      const result = await invoke('plugin:sql|select', {
        db: 'sqlite:ccb.db',
        query: sql,
        values: params,
      });
      return result || [];
    } catch (error) {
      console.error('Database select error:', error, 'SQL:', sql, 'Params:', params);
      throw error;
    }
  }

  async selectOne(sql, params = []) {
    const rows = await this.select(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  // Atomic transaction on a single SQLite connection via Rust sqlx command
  async transaction(statements) {
    await this.#ensureLoaded();
    try {
      const normalized = statements.map((stmt) => ({
        sql: stmt.sql,
        params: (stmt.params || []).map((v) => (v === undefined ? null : v)),
      }));
      return await invoke('execute_transaction', { statements: normalized });
    } catch (error) {
      console.error('Database transaction error:', error);
      throw error;
    }
  }

  // Instance methods delegating to statics (for db.xxx() calls across the app)
  generateId() {
    return DatabaseService.generateId();
  }

  nowISO() {
    return DatabaseService.nowISO();
  }

  todayISO() {
    return DatabaseService.todayISO();
  }

  addYears(dateStr, years) {
    return DatabaseService.addYears(dateStr, years);
  }

  // Static helpers (kept for any direct DatabaseService.xxx() calls)
  static generateId() {
    return globalThis.crypto.randomUUID();
  }

  static nowISO() {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }

  static todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  static addYears(dateStr, years) {
    const date = new Date(dateStr + 'T00:00:00');
    date.setFullYear(date.getFullYear() + years);
    return date.toISOString().slice(0, 10);
  }
}

export const db = DatabaseService.getInstance();