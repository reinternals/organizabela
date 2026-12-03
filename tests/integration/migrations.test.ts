import { currentSchemaVersion, LATEST_SCHEMA_VERSION, runMigrations } from '@/infrastructure/database/migrations';
import type { Migration } from '@/infrastructure/database/migrations/types';

import { openNodeDatabase } from '../support/nodeSqliteDatabase';

const now = '2026-12-01T12:00:00.000Z';

async function insertUser(db: ReturnType<typeof openNodeDatabase>, id = 'u1') {
  await db.run(
    `INSERT INTO users (id, name, timezone, wake_time, day_end_time, created_at, updated_at)
     VALUES (?, 'Isa', 'America/Sao_Paulo', '07:00', '22:00', ?, ?)`,
    [id, now, now],
  );
}

describe('migrations', () => {
  it('aplica o esquema em um banco vazio e é idempotente', async () => {
    const db = openNodeDatabase();
    expect(await runMigrations(db)).toEqual([1, 2, 3]);
    expect(await currentSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    expect(await runMigrations(db)).toEqual([]);

    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    const names = tables.map((t) => t.name);
    for (const expected of [
      'users', 'categories', 'routines', 'routine_items', 'tasks', 'time_sessions', 'task_history',
      'goals', 'goal_steps', 'goal_step_tasks', 'notifications', 'integrations', 'ai_suggestions', 'daily_reviews',
    ]) {
      expect(names).toContain(expected);
    }
  });

  it('mantém chaves estrangeiras ativas', async () => {
    const db = openNodeDatabase();
    await runMigrations(db);
    const fk = await db.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(fk?.foreign_keys).toBe(1);
    await expect(
      db.run(
        `INSERT INTO tasks (id, user_id, title, status, priority, created_at, updated_at)
         VALUES ('t1', 'inexistente', 'x', 'pending', 'medium', ?, ?)`,
        [now, now],
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('aplica constraints de integridade', async () => {
    const db = openNodeDatabase();
    await runMigrations(db);
    await insertUser(db);
    const insertTask = (status: string, completedAt: string | null) =>
      db.run(
        `INSERT INTO tasks (id, user_id, title, status, priority, completed_at, created_at, updated_at)
         VALUES (?, 'u1', 'Tarefa', ?, 'medium', ?, ?, ?)`,
        [`t-${status}-${completedAt}`, status, completedAt, now, now],
      );
    await expect(insertTask('done', null)).rejects.toThrow(/CHECK/);
    await expect(insertTask('completed', null)).rejects.toThrow(/CHECK/);
    await expect(insertTask('pending', now)).rejects.toThrow(/CHECK/);
    await expect(insertTask('completed', now)).resolves.toBeDefined();
  });

  it('impede duas sessões em execução para a mesma usuária', async () => {
    const db = openNodeDatabase();
    await runMigrations(db);
    await insertUser(db);
    for (const id of ['a', 'b']) {
      await db.run(
        `INSERT INTO tasks (id, user_id, title, status, priority, created_at, updated_at) VALUES (?, 'u1', ?, 'pending', 'medium', ?, ?)`,
        [id, id, now, now],
      );
    }
    const session = (id: string, task: string) =>
      db.run(
        `INSERT INTO time_sessions (id, user_id, task_id, session_type, status, started_at, created_at, updated_at)
         VALUES (?, 'u1', ?, 'manual', 'running', ?, ?, ?)`,
        [id, task, now, now, now],
      );
    await session('s1', 'a');
    await expect(session('s2', 'b')).rejects.toThrow(/UNIQUE/);
  });

  it('registra alterações na fila de sincronização via gatilhos', async () => {
    const db = openNodeDatabase();
    await runMigrations(db);
    await insertUser(db);
    await db.run("UPDATE users SET name = 'Isabela' WHERE id = 'u1'");
    const rows = await db.all<{ entity: string; operation: string }>('SELECT entity, operation FROM sync_outbox ORDER BY seq');
    expect(rows).toEqual([
      { entity: 'users', operation: 'insert' },
      { entity: 'users', operation: 'update' },
    ]);
  });

  it('desfaz uma migration que falha, sem deixar o banco pela metade', async () => {
    const db = openNodeDatabase();
    await runMigrations(db);
    const broken: Migration = {
      version: 999,
      name: 'broken',
      up: async (tx) => {
        await tx.exec('CREATE TABLE temp_ok (id TEXT)');
        await tx.exec('THIS IS NOT SQL');
      },
    };
    await expect(runMigrations(db, [broken])).rejects.toThrow();
    const t = await db.get("SELECT name FROM sqlite_master WHERE name = 'temp_ok'");
    expect(t).toBeNull();
    expect(await currentSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
  });
});
