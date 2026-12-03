import type { TaskHistoryRepository, TaskQuery, TaskRepository, TaskSeriesRepository } from '@/domain/ports';
import type { RecurrenceRule, Task, TaskHistoryEntry, TaskSeries } from '@/domain/types';

import { fromBool, parseJson, toBool, type SqlExecutor, type SqlValue } from '../database/SqlDatabase';

type Row = Record<string, any>;

export const toTask = (r: Row): Task => ({
  id: r.id,
  userId: r.user_id,
  categoryId: r.category_id ?? null,
  title: r.title,
  description: r.description ?? null,
  status: r.status,
  priority: r.priority,
  plannedDate: r.planned_date ?? null,
  scheduledStart: r.scheduled_start ?? null,
  scheduledEnd: r.scheduled_end ?? null,
  estimatedMinutes: r.estimated_minutes ?? null,
  deadline: r.deadline ?? null,
  recurrence: parseJson<RecurrenceRule | null>(r.recurrence_rule, null),
  seriesId: r.series_id ?? null,
  isHabit: toBool(r.is_habit),
  isFixed: toBool(r.is_fixed),
  completedAt: r.completed_at ?? null,
  archivedAt: r.archived_at ?? null,
  occurrenceDate: r.occurrence_date ?? null,
  occurrenceIndex: r.occurrence_index ?? null,
  occurrenceSlot: r.occurrence_slot ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const COLUMNS = [
  'id', 'user_id', 'category_id', 'title', 'description', 'status', 'priority', 'planned_date',
  'scheduled_start', 'scheduled_end', 'estimated_minutes', 'deadline', 'recurrence_rule', 'series_id',
  'is_habit', 'is_fixed', 'completed_at', 'archived_at', 'occurrence_date', 'occurrence_index', 'occurrence_slot', 'created_at', 'updated_at',
];

function values(t: Task): SqlValue[] {
  return [
    t.id, t.userId, t.categoryId, t.title, t.description, t.status, t.priority, t.plannedDate,
    t.scheduledStart, t.scheduledEnd, t.estimatedMinutes, t.deadline,
    t.recurrence ? JSON.stringify(t.recurrence) : null, t.seriesId,
    fromBool(t.isHabit), fromBool(t.isFixed), t.completedAt, t.archivedAt, t.occurrenceDate, t.occurrenceIndex, t.occurrenceSlot,
    t.createdAt, t.updatedAt,
  ];
}

export class SQLiteTaskRepository implements TaskRepository {
  constructor(private readonly db: SqlExecutor) {}

  async getById(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM tasks WHERE id = ?', [id]);
    return r ? toTask(r) : null;
  }

  async getByIds(ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await this.db.all<Row>(`SELECT * FROM tasks WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    return rows.map(toTask);
  }

  async find(q: TaskQuery) {
    const where: string[] = ['user_id = ?'];
    const params: SqlValue[] = [q.userId];
    // Arquivadas ficam fora das listagens comuns; só aparecem quando pedidas.
    const archived = q.archived ?? 'exclude';
    if (archived === 'exclude') where.push('archived_at IS NULL');
    else if (archived === 'only') where.push('archived_at IS NOT NULL');
    if (q.statuses && q.statuses.length > 0) {
      where.push(`status IN (${q.statuses.map(() => '?').join(',')})`);
      params.push(...q.statuses);
    }
    if (q.plannedFrom) {
      where.push('planned_date >= ?');
      params.push(q.plannedFrom);
    }
    if (q.plannedTo) {
      where.push('planned_date <= ?');
      params.push(q.plannedTo);
    }
    if (q.plannedBefore) {
      where.push('planned_date < ?');
      params.push(q.plannedBefore);
    }
    if (q.unplannedOnly) where.push('planned_date IS NULL');
    if (q.categoryId) {
      where.push('category_id = ?');
      params.push(q.categoryId);
    }
    if (q.isHabit !== undefined) {
      where.push('is_habit = ?');
      params.push(fromBool(q.isHabit));
    }
    if (q.seriesId) {
      where.push('series_id = ?');
      params.push(q.seriesId);
    }
    if (q.occurrenceFrom) {
      where.push('occurrence_date >= ?');
      params.push(q.occurrenceFrom);
    }
    if (q.occurrenceTo) {
      where.push('occurrence_date <= ?');
      params.push(q.occurrenceTo);
    }
    if (q.search && q.search.trim()) {
      where.push('title LIKE ?');
      params.push(`%${q.search.trim().replace(/[%_]/g, '')}%`);
    }
    const order = q.orderBy === 'archived_desc'
      ? 'archived_at DESC, planned_date DESC, scheduled_start'
      : 'planned_date IS NULL, planned_date, scheduled_start IS NULL, scheduled_start, created_at';
    const rows = await this.db.all<Row>(`SELECT * FROM tasks WHERE ${where.join(' AND ')} ORDER BY ${order}`, params);
    return rows.map(toTask);
  }

  async findSeriesHeads(userId: string) {
    // Ocorrência mais recente (pelo dia original) de cada série: modelo para gerar as próximas.
    const rows = await this.db.all<Row>(
      `SELECT t.* FROM tasks t
       WHERE t.user_id = ? AND t.series_id IS NOT NULL AND t.occurrence_date IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM tasks t2 WHERE t2.series_id = t.series_id AND t2.occurrence_date IS NOT NULL
             AND (t2.occurrence_date > t.occurrence_date
                  OR (t2.occurrence_date = t.occurrence_date AND COALESCE(t2.occurrence_slot, '') > COALESCE(t.occurrence_slot, ''))
                  OR (t2.occurrence_date = t.occurrence_date AND COALESCE(t2.occurrence_slot, '') = COALESCE(t.occurrence_slot, '') AND t2.rowid > t.rowid))
         )`,
      [userId],
    );
    return rows.map(toTask);
  }

  async findExpiredCandidates(userId: string, beforeDate: string) {
    const rows = await this.db.all<Row>(
      `SELECT * FROM tasks WHERE user_id = ? AND archived_at IS NULL
         AND status IN ('pending', 'in_progress', 'paused') AND planned_date IS NOT NULL AND planned_date <= ?
       ORDER BY planned_date`,
      [userId, beforeDate],
    );
    return rows.map(toTask);
  }

  async findCompletedBetween(userId: string, from: string, to: string) {
    const rows = await this.db.all<Row>(
      `SELECT * FROM tasks WHERE user_id = ? AND status = 'completed' AND completed_at >= ? AND completed_at < ?
       ORDER BY completed_at`,
      [userId, from, to],
    );
    return rows.map(toTask);
  }

  async insert(t: Task) {
    await this.db.run(
      `INSERT INTO tasks (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`,
      values(t),
    );
  }

  async update(t: Task) {
    const [id, ...rest] = values(t);
    const cols = COLUMNS.slice(1);
    await this.db.run(`UPDATE tasks SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...rest, id!]);
  }

  async delete(id: string) {
    await this.db.run('DELETE FROM tasks WHERE id = ?', [id]);
  }
}

const toHistory = (r: Row): TaskHistoryEntry => ({
  id: r.id,
  taskId: r.task_id,
  eventType: r.event_type,
  oldValue: r.old_value ?? null,
  newValue: r.new_value ?? null,
  createdAt: r.created_at,
});

export class SQLiteTaskHistoryRepository implements TaskHistoryRepository {
  constructor(private readonly db: SqlExecutor) {}

  async add(e: TaskHistoryEntry) {
    await this.db.run(
      'INSERT INTO task_history (id, task_id, event_type, old_value, new_value, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [e.id, e.taskId, e.eventType, e.oldValue, e.newValue, e.createdAt],
    );
  }

  async listByTask(taskId: string) {
    const rows = await this.db.all<Row>('SELECT * FROM task_history WHERE task_id = ? ORDER BY created_at, rowid', [taskId]);
    return rows.map(toHistory);
  }
}

const toSeries = (r: Row): TaskSeries => ({
  id: r.id,
  userId: r.user_id,
  anchorDate: r.anchor_date,
  generatedThrough: r.generated_through,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteTaskSeriesRepository implements TaskSeriesRepository {
  constructor(private readonly db: SqlExecutor) {}

  async get(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM task_series WHERE id = ?', [id]);
    return r ? toSeries(r) : null;
  }

  async getByIds(ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await this.db.all<Row>(`SELECT * FROM task_series WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    return rows.map(toSeries);
  }

  async upsert(s: TaskSeries) {
    await this.db.run(
      `INSERT INTO task_series (id, user_id, anchor_date, generated_through, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET anchor_date = excluded.anchor_date,
         generated_through = excluded.generated_through, updated_at = excluded.updated_at`,
      [s.id, s.userId, s.anchorDate, s.generatedThrough, s.createdAt, s.updatedAt],
    );
  }
}
