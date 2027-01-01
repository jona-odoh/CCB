// Database service - SQLite via tauri-plugin-sql
import { invoke } from '@tauri-apps/api/core';

export interface QueryResult {
  rows: any[];
  rows_affected: number;
  last_insert_id?: number;
}

export interface DatabaseRow {
  [key: string]: any;
}

class DatabaseService {
  private static instance: DatabaseService;
  private initialized = false;

  private constructor() {}

  static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    // The database is initialized by Tauri plugin on app startup
    this.initialized = true;
  }

  async execute(sql: string, params: any[] = []): Promise<QueryResult> {
    try {
      const result = await invoke('plugin:sql|execute', {
        db: 'sqlite:ccb.db',
        sql,
        params,
      });
      return result as QueryResult;
    } catch (error) {
      console.error('Database execute error:', error, 'SQL:', sql, 'Params:', params);
      throw error;
    }
  }

  async select(sql: string, params: any[] = []): Promise<DatabaseRow[]> {
    try {
      const result = await invoke('plugin:sql|select', {
        db: 'sqlite:ccb.db',
        sql,
        params,
      });
      return (result as DatabaseRow[]) || [];
    } catch (error) {
      console.error('Database select error:', error, 'SQL:', sql, 'Params:', params);
      throw error;
    }
  }

  async selectOne(sql: string, params: any[] = []): Promise<DatabaseRow | null> {
    const rows = await this.select(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  // Transaction support - execute multiple statements in a transaction
  async transaction(statements: { sql: string; params: any[] }[]): Promise<void> {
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
  generateId(): string {
    return crypto.randomUUID();
  }

  // Helper to get current ISO datetime string
  nowISO(): string {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }

  // Helper to get current ISO date string
  todayISO(): string {
    return new Date().toISOString().slice(0, 10);
  }

  // Helper to add years to a date string
  addYears(dateStr: string, years: number): string {
    const date = new Date(dateStr + 'T00:00:00');
    date.setFullYear(date.getFullYear() + years);
    return date.toISOString().slice(0, 10);
  }
}

export const db = DatabaseService.getInstance();