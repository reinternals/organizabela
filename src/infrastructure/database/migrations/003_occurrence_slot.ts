import type { Migration } from './types';

/**
 * Versão 3: tarefas recorrentes com horários por dia da semana (mesma tarefa em dias diferentes,
 * com horários próprios e até mais de uma vez no dia). Apenas aditiva.
 * - tasks.occurrence_slot: horário original da ocorrência no dia; com occurrence_date, identifica a
 *   ocorrência na série (não muda ao reagendar).
 */
export const migration003: Migration = {
  version: 3,
  name: 'occurrence_slot',
  up: async (tx) => {
    await tx.exec(`
      ALTER TABLE tasks ADD COLUMN occurrence_slot TEXT CHECK (occurrence_slot IS NULL OR occurrence_slot GLOB '[0-2][0-9]:[0-5][0-9]');
      DROP INDEX IF EXISTS ix_tasks_series_occurrence;
      CREATE INDEX ix_tasks_series_occurrence ON tasks(series_id, occurrence_date, occurrence_slot);
    `);
  },
};
