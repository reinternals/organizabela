import type { SqlDatabase } from '../SqlDatabase';
import { migration001 } from './001_initial';
import { migration002 } from './002_archive_series';
import { migration003 } from './003_occurrence_slot';
import type { Migration } from './types';

export const MIGRATIONS: Migration[] = [migration001, migration002, migration003];

export const LATEST_SCHEMA_VERSION = Math.max(...MIGRATIONS.map((m) => m.version));

/**
 * Aplica, em ordem, as migrations ainda não aplicadas. Cada migration roda na sua
 * própria transação: se falhar, o banco permanece na versão anterior.
 */
export async function runMigrations(db: SqlDatabase, migrations: Migration[] = MIGRATIONS): Promise<number[]> {
  await db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY NOT NULL, name TEXT NOT NULL, applied_at TEXT NOT NULL);',
  );
  const rows = await db.all<{ version: number }>('SELECT version FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.version));

  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const versions = new Set<number>();
  for (const m of sorted) {
    if (versions.has(m.version)) throw new Error(`Migration duplicada: versão ${m.version}`);
    versions.add(m.version);
  }

  const newlyApplied: number[] = [];
  for (const migration of sorted) {
    if (applied.has(migration.version)) continue;
    await db.transaction(async (tx) => {
      await migration.up(tx);
      await tx.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [
        migration.version,
        migration.name,
        new Date().toISOString(),
      ]);
    });
    newlyApplied.push(migration.version);
  }
  return newlyApplied;
}

export async function currentSchemaVersion(db: SqlDatabase): Promise<number> {
  const row = await db.get<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations');
  return row?.v ?? 0;
}
