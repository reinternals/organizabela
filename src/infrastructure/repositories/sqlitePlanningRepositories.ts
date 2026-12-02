import type {
  GoalRepository,
  NotificationRepository,
  RoutineRepository,
  SuggestionRepository,
} from '@/domain/ports';
import type {
  Goal,
  GoalStep,
  GoalStepTaskLink,
  NotificationKind,
  NotificationRecord,
  Routine,
  RoutineItem,
  Suggestion,
  SuggestionStatus,
} from '@/domain/types';

import { fromBool, parseJson, toBool, type SqlExecutor } from '../database/SqlDatabase';

type Row = Record<string, any>;

// ------------------------------------------------------------------ Rotinas

const toRoutine = (r: Row): Routine => ({
  id: r.id,
  userId: r.user_id,
  name: r.name,
  recurrenceType: r.recurrence_type,
  active: toBool(r.active),
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toItem = (r: Row): RoutineItem => ({
  id: r.id,
  routineId: r.routine_id,
  taskId: r.task_id ?? null,
  title: r.title,
  kind: r.kind,
  categoryId: r.category_id ?? null,
  weekday: r.weekday ?? null,
  startTime: r.start_time,
  endTime: r.end_time,
  isFixed: toBool(r.is_fixed),
  isActive: toBool(r.is_active),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteRoutineRepository implements RoutineRepository {
  constructor(private readonly db: SqlExecutor) {}

  async listByUser(userId: string) {
    return (await this.db.all<Row>('SELECT * FROM routines WHERE user_id = ? ORDER BY created_at', [userId])).map(toRoutine);
  }

  async getById(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM routines WHERE id = ?', [id]);
    return r ? toRoutine(r) : null;
  }

  async insert(x: Routine) {
    await this.db.run(
      `INSERT INTO routines (id, user_id, name, recurrence_type, active, start_date, end_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [x.id, x.userId, x.name, x.recurrenceType, fromBool(x.active), x.startDate, x.endDate, x.createdAt, x.updatedAt],
    );
  }

  async update(x: Routine) {
    await this.db.run(
      'UPDATE routines SET name = ?, recurrence_type = ?, active = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?',
      [x.name, x.recurrenceType, fromBool(x.active), x.startDate, x.endDate, x.updatedAt, x.id],
    );
  }

  async delete(id: string) {
    await this.db.run('DELETE FROM routines WHERE id = ?', [id]);
  }

  async listItems(routineId: string) {
    const rows = await this.db.all<Row>(
      'SELECT * FROM routine_items WHERE routine_id = ? ORDER BY weekday IS NOT NULL, weekday, start_time',
      [routineId],
    );
    return rows.map(toItem);
  }

  async listActiveItems(userId: string) {
    const rows = await this.db.all<Row>(
      `SELECT i.*, r.id AS r_id, r.user_id AS r_user_id, r.name AS r_name, r.recurrence_type AS r_recurrence_type,
              r.active AS r_active, r.start_date AS r_start_date, r.end_date AS r_end_date,
              r.created_at AS r_created_at, r.updated_at AS r_updated_at
       FROM routine_items i JOIN routines r ON r.id = i.routine_id
       WHERE r.user_id = ? AND r.active = 1 AND i.is_active = 1
       ORDER BY i.start_time`,
      [userId],
    );
    return rows.map((r) => ({
      ...toItem(r),
      routine: toRoutine({
        id: r.r_id,
        user_id: r.r_user_id,
        name: r.r_name,
        recurrence_type: r.r_recurrence_type,
        active: r.r_active,
        start_date: r.r_start_date,
        end_date: r.r_end_date,
        created_at: r.r_created_at,
        updated_at: r.r_updated_at,
      }),
    }));
  }

  async getItem(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM routine_items WHERE id = ?', [id]);
    return r ? toItem(r) : null;
  }

  async insertItem(x: RoutineItem) {
    await this.db.run(
      `INSERT INTO routine_items (id, routine_id, task_id, title, kind, category_id, weekday, start_time, end_time,
        is_fixed, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [x.id, x.routineId, x.taskId, x.title, x.kind, x.categoryId, x.weekday, x.startTime, x.endTime,
        fromBool(x.isFixed), fromBool(x.isActive), x.createdAt, x.updatedAt],
    );
  }

  async updateItem(x: RoutineItem) {
    await this.db.run(
      `UPDATE routine_items SET task_id = ?, title = ?, kind = ?, category_id = ?, weekday = ?, start_time = ?, end_time = ?,
        is_fixed = ?, is_active = ?, updated_at = ? WHERE id = ?`,
      [x.taskId, x.title, x.kind, x.categoryId, x.weekday, x.startTime, x.endTime, fromBool(x.isFixed), fromBool(x.isActive), x.updatedAt, x.id],
    );
  }

  async deleteItem(id: string) {
    await this.db.run('DELETE FROM routine_items WHERE id = ?', [id]);
  }
}

// ------------------------------------------------------------------ Objetivos

const toGoal = (r: Row): Goal => ({
  id: r.id,
  userId: r.user_id,
  title: r.title,
  description: r.description ?? null,
  categoryId: r.category_id ?? null,
  priority: r.priority,
  startDate: r.start_date ?? null,
  deadline: r.deadline ?? null,
  status: r.status,
  completedAt: r.completed_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toStep = (r: Row): GoalStep => ({
  id: r.id,
  goalId: r.goal_id,
  title: r.title,
  description: r.description ?? null,
  orderIndex: r.order_index,
  status: r.status,
  completedAt: r.completed_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteGoalRepository implements GoalRepository {
  constructor(private readonly db: SqlExecutor) {}

  async listByUser(userId: string) {
    const rows = await this.db.all<Row>(
      `SELECT * FROM goals WHERE user_id = ?
       ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END,
                deadline IS NULL, deadline, created_at`,
      [userId],
    );
    return rows.map(toGoal);
  }

  async getById(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM goals WHERE id = ?', [id]);
    return r ? toGoal(r) : null;
  }

  async insert(g: Goal) {
    await this.db.run(
      `INSERT INTO goals (id, user_id, title, description, category_id, priority, start_date, deadline, status,
        completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [g.id, g.userId, g.title, g.description, g.categoryId, g.priority, g.startDate, g.deadline, g.status, g.completedAt, g.createdAt, g.updatedAt],
    );
  }

  async update(g: Goal) {
    await this.db.run(
      `UPDATE goals SET title = ?, description = ?, category_id = ?, priority = ?, start_date = ?, deadline = ?,
        status = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
      [g.title, g.description, g.categoryId, g.priority, g.startDate, g.deadline, g.status, g.completedAt, g.updatedAt, g.id],
    );
  }

  async delete(id: string) {
    await this.db.run('DELETE FROM goals WHERE id = ?', [id]);
  }

  async listSteps(goalId: string) {
    return (await this.db.all<Row>('SELECT * FROM goal_steps WHERE goal_id = ? ORDER BY order_index, created_at', [goalId])).map(toStep);
  }

  async getStep(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM goal_steps WHERE id = ?', [id]);
    return r ? toStep(r) : null;
  }

  async insertStep(s: GoalStep) {
    await this.db.run(
      `INSERT INTO goal_steps (id, goal_id, title, description, order_index, status, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.id, s.goalId, s.title, s.description, s.orderIndex, s.status, s.completedAt, s.createdAt, s.updatedAt],
    );
  }

  async updateStep(s: GoalStep) {
    await this.db.run(
      'UPDATE goal_steps SET title = ?, description = ?, order_index = ?, status = ?, completed_at = ?, updated_at = ? WHERE id = ?',
      [s.title, s.description, s.orderIndex, s.status, s.completedAt, s.updatedAt, s.id],
    );
  }

  async deleteStep(id: string) {
    await this.db.run('DELETE FROM goal_steps WHERE id = ?', [id]);
  }

  async linkTask(link: GoalStepTaskLink, createdAt: string) {
    await this.db.run(
      'INSERT OR IGNORE INTO goal_step_tasks (goal_step_id, task_id, created_at) VALUES (?, ?, ?)',
      [link.goalStepId, link.taskId, createdAt],
    );
  }

  async unlinkTask(link: GoalStepTaskLink) {
    await this.db.run('DELETE FROM goal_step_tasks WHERE goal_step_id = ? AND task_id = ?', [link.goalStepId, link.taskId]);
  }

  async listLinks(goalId: string) {
    const rows = await this.db.all<Row>(
      `SELECT l.goal_step_id, l.task_id FROM goal_step_tasks l JOIN goal_steps s ON s.id = l.goal_step_id
       WHERE s.goal_id = ?`,
      [goalId],
    );
    return rows.map((r) => ({ goalStepId: r.goal_step_id, taskId: r.task_id }));
  }

  async goalIdsForTask(taskId: string) {
    const rows = await this.db.all<Row>(
      `SELECT DISTINCT s.goal_id FROM goal_step_tasks l JOIN goal_steps s ON s.id = l.goal_step_id WHERE l.task_id = ?`,
      [taskId],
    );
    return rows.map((r) => r.goal_id as string);
  }
}

// ------------------------------------------------------------------ Notificações

const toNotification = (r: Row): NotificationRecord => ({
  id: r.id,
  userId: r.user_id,
  taskId: r.task_id ?? null,
  kind: r.kind,
  channel: r.channel,
  scheduledAt: r.scheduled_at,
  sentAt: r.sent_at ?? null,
  status: r.status,
  message: r.message,
  externalId: r.external_id ?? null,
  error: r.error ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteNotificationRepository implements NotificationRepository {
  constructor(private readonly db: SqlExecutor) {}

  async insert(n: NotificationRecord) {
    await this.db.run(
      `INSERT INTO notifications (id, user_id, task_id, kind, channel, scheduled_at, sent_at, status, message,
        external_id, error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [n.id, n.userId, n.taskId, n.kind, n.channel, n.scheduledAt, n.sentAt, n.status, n.message, n.externalId, n.error, n.createdAt, n.updatedAt],
    );
  }

  async update(n: NotificationRecord) {
    await this.db.run(
      'UPDATE notifications SET status = ?, sent_at = ?, external_id = ?, error = ?, updated_at = ? WHERE id = ?',
      [n.status, n.sentAt, n.externalId, n.error, n.updatedAt, n.id],
    );
  }

  async listScheduledForTask(taskId: string) {
    const rows = await this.db.all<Row>(
      "SELECT * FROM notifications WHERE task_id = ? AND status = 'scheduled' ORDER BY scheduled_at",
      [taskId],
    );
    return rows.map(toNotification);
  }

  async listScheduledByKind(userId: string, kind: NotificationKind) {
    const rows = await this.db.all<Row>(
      "SELECT * FROM notifications WHERE user_id = ? AND kind = ? AND status = 'scheduled' ORDER BY scheduled_at",
      [userId, kind],
    );
    return rows.map(toNotification);
  }

  async listRecent(userId: string, limit: number) {
    const rows = await this.db.all<Row>(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
      [userId, limit],
    );
    return rows.map(toNotification);
  }
}

// ------------------------------------------------------------------ Sugestões

const toSuggestion = (r: Row): Suggestion => ({
  id: r.id,
  userId: r.user_id,
  type: r.suggestion_type,
  title: r.title,
  explanation: r.explanation,
  reason: r.reason,
  impact: r.impact,
  affectedTaskIds: parseJson(r.affected_task_ids, []),
  proposedChanges: parseJson(r.proposed_changes, []),
  source: r.source,
  status: r.status,
  fingerprint: r.fingerprint,
  snoozedUntil: r.snoozed_until ?? null,
  createdAt: r.created_at,
  decidedAt: r.decided_at ?? null,
  appliedAt: r.applied_at ?? null,
});

export class SQLiteSuggestionRepository implements SuggestionRepository {
  constructor(private readonly db: SqlExecutor) {}

  async listByStatus(userId: string, statuses: SuggestionStatus[]) {
    if (statuses.length === 0) return [];
    const rows = await this.db.all<Row>(
      `SELECT * FROM ai_suggestions WHERE user_id = ? AND status IN (${statuses.map(() => '?').join(',')})
       ORDER BY created_at DESC`,
      [userId, ...statuses],
    );
    return rows.map(toSuggestion);
  }

  async getById(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM ai_suggestions WHERE id = ?', [id]);
    return r ? toSuggestion(r) : null;
  }

  async findByFingerprint(userId: string, fingerprint: string) {
    const rows = await this.db.all<Row>(
      'SELECT * FROM ai_suggestions WHERE user_id = ? AND fingerprint = ? ORDER BY created_at DESC',
      [userId, fingerprint],
    );
    return rows.map(toSuggestion);
  }

  async insert(s: Suggestion) {
    await this.db.run(
      `INSERT INTO ai_suggestions (id, user_id, suggestion_type, title, explanation, reason, impact, affected_task_ids,
        proposed_changes, source, status, fingerprint, snoozed_until, created_at, decided_at, applied_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.id, s.userId, s.type, s.title, s.explanation, s.reason, s.impact, JSON.stringify(s.affectedTaskIds),
        JSON.stringify(s.proposedChanges), s.source, s.status, s.fingerprint, s.snoozedUntil, s.createdAt, s.decidedAt, s.appliedAt],
    );
  }

  async update(s: Suggestion) {
    await this.db.run(
      `UPDATE ai_suggestions SET status = ?, proposed_changes = ?, affected_task_ids = ?, snoozed_until = ?,
        decided_at = ?, applied_at = ? WHERE id = ?`,
      [s.status, JSON.stringify(s.proposedChanges), JSON.stringify(s.affectedTaskIds), s.snoozedUntil, s.decidedAt, s.appliedAt, s.id],
    );
  }
}
