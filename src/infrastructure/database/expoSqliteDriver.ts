import * as SQLite from 'expo-sqlite';

import {
  CONNECTION_PRAGMAS,
  SerializedDatabase,
  type SqlDatabase,
  type SqlDriver,
  type SqlValue,
} from './SqlDatabase';

export const DATABASE_NAME = 'isabela.db';

class ExpoSqliteDriver implements SqlDriver {
  constructor(private readonly db: SQLite.SQLiteDatabase) {}

  exec(sql: string) {
    return this.db.execAsync(sql);
  }

  async run(sql: string, params: readonly SqlValue[] = []) {
    const result = await this.db.runAsync(sql, params as SqlValue[]);
    return { changes: result.changes };
  }

  get<T>(sql: string, params: readonly SqlValue[] = []) {
    return this.db.getFirstAsync<T>(sql, params as SqlValue[]);
  }

  all<T>(sql: string, params: readonly SqlValue[] = []) {
    return this.db.getAllAsync<T>(sql, params as SqlValue[]);
  }

  close() {
    return this.db.closeAsync();
  }
}

/** Abre o banco local do aparelho, com chaves estrangeiras ligadas. */
export async function openExpoDatabase(name = DATABASE_NAME): Promise<SqlDatabase> {
  const raw = await SQLite.openDatabaseAsync(name);
  await raw.execAsync(CONNECTION_PRAGMAS);
  return new SerializedDatabase(new ExpoSqliteDriver(raw));
}
