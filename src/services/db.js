// Database service - SQLite via tauri-plugin-sql
import { invoke } from '@tauri-apps/api/core';
import * as crypto from 'crypto-js';

class DatabaseService {
  static #instance = null;
  #initialized = false;

  constructor() {}

  static getInstance() {
    if (!DatabaseService.#instance) {
      DatabaseService.#instance = new DatabaseService();
    }
    return DatabaseService.#instance;
  }

  async init() {
    if (this.#initialized) return;
    // The database is initialized by Tauri plugin on app startup
    this.#initialized = true;
  }

  async execute(sql, params = []) {
    try {
      const result = await invoke('plugin:sql|execute', {
        db: 'sqlite:ccb.db',
        sql,
        params,
      });
      return result;
    } catch (error) {
      console.error('Database execute error:', error, 'SQL:', sql, 'Params:', params);
      throw error;
    }
  }

  async select(sql, params = []) {
    try {
      const result = await invoke('plugin:sql|select', {
        db: 'sqlite:ccb.db',
        sql,
        params,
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

  // Transaction support - execute multiple statements in a transaction
  async transaction(statements) {
    await this.execute('BEGIN TRANSACTION', []);
    try {
      for (const stmt of statements) {
        await this.execute(stmt.sql, stmt.params);
      }
      await this.execute('COMMIT', []);
    } catch (error) {
      await this.execute('ROLLBACK', []);
      throw error;
    }
  }

  // Helper to generate UUID v4
  static generateId() {
    return globalThis.crypto.randomUUID();
  }

  // Helper to get current ISO datetime string
  static nowISO() {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }

  // Helper to get current ISO date string
  static todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  // Helper to add years to a date string
  static addYears(dateStr, years) {
    const date = new Date(dateStr + 'T00:00:00');
    date.setFullYear(date.getFullYear() + years);
    return date.toISOString().slice(0, 10);
  }
}

export const db = DatabaseService.getInstance();