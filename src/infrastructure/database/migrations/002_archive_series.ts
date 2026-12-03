import type { SqlExecutor } from '../SqlDatabase';
import type { Migration } from './types';

/**
 * Versão 2 — arquivamento automático e séries recorrentes materializadas.
 *
 * Mudanças apenas aditivas (nenhum dado é apagado ou reescrito de forma destrutiva):
 * - tasks.archived_at: tarefa arquivada quando o dia terminou sem conclusão (status preservado).
 * - tasks.occurrence_date / occurrence_index: dia original e posição da ocorrência na série.
 * - task_series: âncora e "gerado até" de cada série, para gerar ocorrências futuras sem duplicar
 *   e sem recriar ocorrências excluídas pela usuária.
 */
const sql = /* sql */ `
ALTER TABLE tasks ADD COLUMN archived_at TEXT;
ALTER TABLE tasks ADD COLUMN occurrence_date TEXT;
ALTER TABLE tasks ADD COLUMN occurrence_index INTEGER CHECK (occurrence_index IS NULL OR occurrence_index >= 1);

CREATE TABLE task_series (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  anchor_date TEXT NOT NULL,
  generated_through TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (generated_through >= anchor_date)
);
CREATE INDEX ix_task_series_user ON task_series(user_id);
CREATE INDEX ix_tasks_series_occurrence ON tasks(series_id, occurrence_date);
CREATE INDEX ix_tasks_user_archived ON tasks(user_id, archived_at);

CREATE TRIGGER trg_task_series_outbox_insert AFTER INSERT ON task_series
BEGIN INSERT INTO sync_outbox (entity, entity_id, operation) VALUES ('task_series', NEW.id, 'insert'); END;
CREATE TRIGGER trg_task_series_outbox_update AFTER UPDATE ON task_series
BEGIN INSERT INTO sync_outbox (entity, entity_id, operation) VALUES ('task_series', NEW.id, 'update'); END;
CREATE TRIGGER trg_task_series_outbox_delete AFTER DELETE ON task_series
BEGIN INSERT INTO sync_outbox (entity, entity_id, operation) VALUES ('task_series', OLD.id, 'delete'); END;
`;

/**
 * Completa dados de séries criadas antes da versão 2 (ou vindas de backups antigos):
 * dia/posição de cada ocorrência e o estado da série. Idempotente.
 */
export async function repairSeriesData(tx: SqlExecutor, nowIso: string): Promise<void> {
  await tx.run(
    `UPDATE tasks SET occurrence_date = planned_date
     WHERE series_id IS NOT NULL AND occurrence_date IS NULL AND planned_date IS NOT NULL`,
  );
  await tx.run(
    `UPDATE tasks SET occurrence_index = (
       SELECT COUNT(*) FROM tasks t2
       WHERE t2.series_id = tasks.series_id AND t2.occurrence_date IS NOT NULL
         AND (t2.occurrence_date < tasks.occurrence_date
              OR (t2.occurrence_date = tasks.occurrence_date AND t2.rowid <= tasks.rowid))
     )
     WHERE series_id IS NOT NULL AND occurrence_date IS NOT NULL AND occurrence_index IS NULL`,
  );
  await tx.run(
    `INSERT INTO task_series (id, user_id, anchor_date, generated_through, created_at, updated_at)
     SELECT series_id, MIN(user_id), MIN(occurrence_date), MAX(occurrence_date), ?, ?
     FROM tasks
     WHERE series_id IS NOT NULL AND occurrence_date IS NOT NULL
       AND series_id NOT IN (SELECT id FROM task_series)
     GROUP BY series_id`,
    [nowIso, nowIso],
  );
}

export const migration002: Migration = {
  version: 2,
  name: 'archive_and_series',
  up: async (tx) => {
    await tx.exec(sql);
    await repairSeriesData(tx, new Date().toISOString());
  },
};
