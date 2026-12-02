import { DatabaseSync } from 'node:sqlite';

import {
  CONNECTION_PRAGMAS,
  SerializedDatabase,
  type SqlDatabase,
  type SqlDriver,
  type SqlValue,
} from '@/infrastructure/database/SqlDatabase';

/** Driver SQLite real para testes em Node (mesmo motor SQLite usado no aparelho). */
class NodeSqliteDriver implements SqlDriver {
  constructor(private readonly db: DatabaseSync) {}

  async exec(sql: string) {
    this.db.exec(sql);
  }

  async run(sql: string, params: readonly SqlValue[] = []) {
    const result = this.db.prepare(sql).run(...(params as SqlValue[]));
    return { changes: Number(result.changes) };
  }

  async get<T>(sql: string, params: readonly SqlValue[] = []) {
    const row = this.db.prepare(sql).get(...(params as SqlValue[]));
    return (row ? { ...row } : null) as T | null;
  }

  async all<T>(sql: string, params: readonly SqlValue[] = []) {
    return this.db.prepare(sql).all(...(params as SqlValue[])).map((r) => ({ ...r })) as T[];
  }

  async close() {
    this.db.close();
  }
}

/** Abre um banco em memória ou em arquivo (para testes de reinicialização). */
export function openNodeDatabase(path = ':memory:'): SqlDatabase {
  const db = new DatabaseSync(path);
  db.exec(CONNECTION_PRAGMAS.replace('PRAGMA journal_mode = WAL;', path === ':memory:' ? '' : 'PRAGMA journal_mode = WAL;'));
  return new SerializedDatabase(new NodeSqliteDriver(db));
}
