import { z } from 'zod';

import { DomainError } from '@/core/errors';

import type { SqlDatabase, SqlValue } from '../database/SqlDatabase';
import { currentSchemaVersion } from '../database/migrations';
import { repairSeriesData } from '../database/migrations/002_archive_series';

/** Ordem de inserção respeitando chaves estrangeiras (exclusão na ordem inversa). */
export const BACKUP_TABLES = [
  'users',
  'categories',
  'tasks',
  'task_series',
  'task_history',
  'time_sessions',
  'time_session_segments',
  'routines',
  'routine_items',
  'goals',
  'goal_steps',
  'goal_step_tasks',
  'notifications',
  'integrations',
  'ai_suggestions',
  'daily_reviews',
] as const;

export const BACKUP_FORMAT = 'isabela-backup';

const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])))),
});

export type BackupFile = z.infer<typeof backupSchema>;

/**
 * Backup, restauração, exportação e exclusão de dados (spec §9).
 * Opera diretamente nas tabelas para preservar IDs, histórico e sessões exatamente.
 */
export class BackupService {
  constructor(private readonly db: SqlDatabase) {}

  async export(nowIso: string): Promise<BackupFile> {
    const tables: BackupFile['tables'] = {};
    for (const table of BACKUP_TABLES) {
      tables[table] = await this.db.all<Record<string, SqlValue>>(`SELECT * FROM ${table}`);
    }
    return { format: BACKUP_FORMAT, schemaVersion: await currentSchemaVersion(this.db), exportedAt: nowIso, tables };
  }

  /** Substitui todos os dados pelos do backup, em uma única transação (tudo ou nada). */
  async restore(raw: unknown): Promise<{ rows: number }> {
    const parsed = backupSchema.safeParse(typeof raw === 'string' ? safeJson(raw) : raw);
    if (!parsed.success) throw new DomainError('validation', 'Arquivo de backup inválido ou corrompido.');
    const backup = parsed.data;
    const version = await currentSchemaVersion(this.db);
    if (backup.schemaVersion > version) {
      throw new DomainError('validation', 'Este backup foi criado por uma versão mais nova do app. Atualize o app para restaurá-lo.');
    }

    return this.db.transaction(async (tx) => {
      for (const table of [...BACKUP_TABLES].reverse()) await tx.run(`DELETE FROM ${table}`);
      let rows = 0;
      for (const table of BACKUP_TABLES) {
        const columns = new Set(
          (await tx.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name),
        );
        for (const row of backup.tables[table] ?? []) {
          const keys = Object.keys(row).filter((k) => columns.has(k));
          if (keys.length === 0) continue;
          await tx.run(
            `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            keys.map((k) => row[k] ?? null),
          );
          rows++;
        }
      }
      // Backups de versões anteriores não têm dia/posição das ocorrências nem o estado das séries.
      await repairSeriesData(tx, new Date().toISOString());
      return { rows };
    });
  }

  /** Exclui todos os dados do aparelho (perfil, tarefas, histórico, fila de sincronização). */
  async deleteAll(): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of [...BACKUP_TABLES].reverse()) await tx.run(`DELETE FROM ${table}`);
      await tx.run('DELETE FROM sync_outbox');
    });
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
