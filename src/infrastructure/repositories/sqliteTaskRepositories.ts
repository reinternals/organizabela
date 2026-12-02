import type { TaskHistoryRepository, TaskQuery, TaskRepository } from '@/domain/ports';
import type { RecurrenceRule, Task, TaskHistoryEntry } from '@/domain/types';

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
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const COLUMNS = [
  'id', 'user_id', 'category_id', 'title', 'description', 'status', 'priority', 'planned_date',
  'scheduled_start', 'scheduled_end', 'estimated_minutes', 'deadline', 'recurrence_rule', 'series_id',
  'is_habit', 'is_fixed', 'completed_at', 'created_at', 'updated_at',
];

function values(t: Task): SqlValue[] {
  return [
    t.id, t.userId, t.categoryId, t.title, t.description, t.status, t.priority, t.plannedDate,
    t.scheduledStart, t.scheduledEnd, t.estimatedMinutes, t.deadline,
    t.recurrence ? JSON.stringify(t.recurrence) : null, t.seriesId,
    fromBool(t.isHabit), fromBool(t.isFixed), t.completedAt, t.createdAt, t.updatedAt,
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
    if (q.search && q.search.trim()) {
      where.push('title LIKE ?');
      params.push(`%${q.search.trim().replace(/[%_]/g, '')}%`);
    }
    const rows = await this.db.all<Row>(
      `SELECT * FROM tasks WHERE ${where.join(' AND ')}
       ORDER BY planned_date IS NULL, planned_date, scheduled_start IS NULL, scheduled_start, created_at`,
      params,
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
