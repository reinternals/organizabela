import type { TimeSessionRepository, WorkSegment } from '@/domain/ports';
import type { TimeSegment, TimeSession } from '@/domain/types';

import type { SqlExecutor } from '../database/SqlDatabase';

type Row = Record<string, any>;

/** Seleciona a sessão junto com o início do trecho aberto (se houver). */
const SELECT = `SELECT s.*, (SELECT g.started_at FROM time_session_segments g
  WHERE g.session_id = s.id AND g.ended_at IS NULL) AS open_segment_started_at FROM time_sessions s`;

const toSession = (r: Row): TimeSession => ({
  id: r.id,
  userId: r.user_id,
  taskId: r.task_id ?? null,
  type: r.session_type,
  status: r.status,
  startedAt: r.started_at,
  pausedAt: r.paused_at ?? null,
  endedAt: r.ended_at ?? null,
  durationSeconds: r.duration_seconds,
  plannedSeconds: r.planned_seconds ?? null,
  pomodoroCycle: r.pomodoro_cycle ?? null,
  notes: r.notes ?? null,
  openSegmentStartedAt: r.open_segment_started_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toSegment = (r: Row): TimeSegment => ({
  id: r.id,
  sessionId: r.session_id,
  startedAt: r.started_at,
  endedAt: r.ended_at ?? null,
});

export class SQLiteTimeSessionRepository implements TimeSessionRepository {
  constructor(private readonly db: SqlExecutor) {}

  async getById(id: string) {
    const r = await this.db.get<Row>(`${SELECT} WHERE s.id = ?`, [id]);
    return r ? toSession(r) : null;
  }

  async getRunning(userId: string) {
    const r = await this.db.get<Row>(`${SELECT} WHERE s.user_id = ? AND s.status = 'running'`, [userId]);
    return r ? toSession(r) : null;
  }

  async getOpenForTask(taskId: string) {
    const r = await this.db.get<Row>(`${SELECT} WHERE s.task_id = ? AND s.status IN ('running', 'paused')`, [taskId]);
    return r ? toSession(r) : null;
  }

  async listOpen(userId: string) {
    const rows = await this.db.all<Row>(
      `${SELECT} WHERE s.user_id = ? AND s.status IN ('running', 'paused') ORDER BY s.status = 'running' DESC, s.updated_at DESC`,
      [userId],
    );
    return rows.map(toSession);
  }

  async listByTask(taskId: string) {
    const rows = await this.db.all<Row>(`${SELECT} WHERE s.task_id = ? ORDER BY s.started_at DESC`, [taskId]);
    return rows.map(toSession);
  }

  async getLatestPomodoro(userId: string) {
    const r = await this.db.get<Row>(
      `${SELECT} WHERE s.user_id = ? AND s.session_type LIKE 'pomodoro_%' ORDER BY s.started_at DESC, s.created_at DESC LIMIT 1`,
      [userId],
    );
    return r ? toSession(r) : null;
  }

  async insert(s: TimeSession) {
    await this.db.run(
      `INSERT INTO time_sessions (id, user_id, task_id, session_type, status, started_at, paused_at, ended_at,
        duration_seconds, planned_seconds, pomodoro_cycle, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.id, s.userId, s.taskId, s.type, s.status, s.startedAt, s.pausedAt, s.endedAt, s.durationSeconds,
        s.plannedSeconds, s.pomodoroCycle, s.notes, s.createdAt, s.updatedAt],
    );
  }

  async update(s: TimeSession) {
    await this.db.run(
      `UPDATE time_sessions SET status = ?, paused_at = ?, ended_at = ?, duration_seconds = ?, planned_seconds = ?,
        pomodoro_cycle = ?, notes = ?, updated_at = ? WHERE id = ?`,
      [s.status, s.pausedAt, s.endedAt, s.durationSeconds, s.plannedSeconds, s.pomodoroCycle, s.notes, s.updatedAt, s.id],
    );
  }

  async openSegment(g: TimeSegment) {
    await this.db.run('INSERT INTO time_session_segments (id, session_id, started_at, ended_at) VALUES (?, ?, ?, ?)', [
      g.id,
      g.sessionId,
      g.startedAt,
      g.endedAt,
    ]);
  }

  async closeOpenSegment(sessionId: string, endedAt: string) {
    const open = await this.db.get<Row>(
      'SELECT * FROM time_session_segments WHERE session_id = ? AND ended_at IS NULL',
      [sessionId],
    );
    if (!open) return null;
    // Nunca termina antes de começar (relógio ajustado para trás).
    const end = endedAt < open.started_at ? open.started_at : endedAt;
    await this.db.run('UPDATE time_session_segments SET ended_at = ? WHERE id = ?', [end, open.id]);
    return toSegment({ ...open, ended_at: end });
  }

  async listSegments(sessionId: string) {
    const rows = await this.db.all<Row>(
      'SELECT * FROM time_session_segments WHERE session_id = ? ORDER BY started_at',
      [sessionId],
    );
    return rows.map(toSegment);
  }

  async listWorkSegmentsBetween(userId: string, from: string, to: string): Promise<WorkSegment[]> {
    const rows = await this.db.all<Row>(
      `SELECT g.session_id, g.started_at, g.ended_at, s.task_id, t.category_id
       FROM time_session_segments g
       JOIN time_sessions s ON s.id = g.session_id
       LEFT JOIN tasks t ON t.id = s.task_id
       WHERE s.user_id = ? AND s.session_type IN ('manual', 'pomodoro_focus')
         AND g.started_at < ? AND (g.ended_at IS NULL OR g.ended_at > ?)
       ORDER BY g.started_at`,
      [userId, to, from],
    );
    return rows.map((r) => ({
      sessionId: r.session_id,
      taskId: r.task_id,
      categoryId: r.category_id ?? null,
      startedAt: r.started_at,
      endedAt: r.ended_at ?? null,
    }));
  }

  async closedWorkSecondsByTask(taskIds: string[]) {
    const out = new Map<string, number>();
    if (taskIds.length === 0) return out;
    const rows = await this.db.all<Row>(
      `SELECT task_id, SUM(duration_seconds) AS total FROM time_sessions
       WHERE task_id IN (${taskIds.map(() => '?').join(',')}) AND session_type IN ('manual', 'pomodoro_focus')
       GROUP BY task_id`,
      taskIds,
    );
    for (const r of rows) out.set(r.task_id, r.total ?? 0);
    return out;
  }
}
