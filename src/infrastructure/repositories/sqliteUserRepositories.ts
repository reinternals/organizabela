import { normalizePreferences } from '@/domain/user/defaults';
import type {
  CategoryRepository,
  DailyReviewRepository,
  IntegrationRepository,
  SyncOutboxRepository,
  UserRepository,
} from '@/domain/ports';
import type { Category, DailyReview, Integration, IntegrationProvider, User } from '@/domain/types';

import { fromBool, parseJson, toBool, type SqlExecutor } from '../database/SqlDatabase';

type Row = Record<string, any>;

const toUser = (r: Row): User => ({
  id: r.id,
  name: r.name,
  email: r.email ?? null,
  timezone: r.timezone,
  wakeTime: r.wake_time,
  dayEndTime: r.day_end_time,
  preferences: normalizePreferences(parseJson(r.preferences, {})),
  onboardingCompleted: toBool(r.onboarding_completed),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteUserRepository implements UserRepository {
  constructor(private readonly db: SqlExecutor) {}

  async getCurrent() {
    const r = await this.db.get<Row>('SELECT * FROM users ORDER BY created_at LIMIT 1');
    return r ? toUser(r) : null;
  }

  async getById(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM users WHERE id = ?', [id]);
    return r ? toUser(r) : null;
  }

  async insert(u: User) {
    await this.db.run(
      `INSERT INTO users (id, name, email, timezone, wake_time, day_end_time, preferences, onboarding_completed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [u.id, u.name, u.email, u.timezone, u.wakeTime, u.dayEndTime, JSON.stringify(u.preferences), fromBool(u.onboardingCompleted), u.createdAt, u.updatedAt],
    );
  }

  async update(u: User) {
    await this.db.run(
      `UPDATE users SET name = ?, email = ?, timezone = ?, wake_time = ?, day_end_time = ?, preferences = ?,
       onboarding_completed = ?, updated_at = ? WHERE id = ?`,
      [u.name, u.email, u.timezone, u.wakeTime, u.dayEndTime, JSON.stringify(u.preferences), fromBool(u.onboardingCompleted), u.updatedAt, u.id],
    );
  }

  async deleteAll() {
    await this.db.run('DELETE FROM users');
  }
}

const toCategory = (r: Row): Category => ({
  id: r.id,
  userId: r.user_id,
  name: r.name,
  color: r.color,
  icon: r.icon,
  isActive: toBool(r.is_active),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteCategoryRepository implements CategoryRepository {
  constructor(private readonly db: SqlExecutor) {}

  async listByUser(userId: string, includeInactive = false) {
    const rows = await this.db.all<Row>(
      `SELECT * FROM categories WHERE user_id = ? ${includeInactive ? '' : 'AND is_active = 1'} ORDER BY created_at, name`,
      [userId],
    );
    return rows.map(toCategory);
  }

  async getById(id: string) {
    const r = await this.db.get<Row>('SELECT * FROM categories WHERE id = ?', [id]);
    return r ? toCategory(r) : null;
  }

  async insert(c: Category) {
    await this.db.run(
      'INSERT INTO categories (id, user_id, name, color, icon, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [c.id, c.userId, c.name, c.color, c.icon, fromBool(c.isActive), c.createdAt, c.updatedAt],
    );
  }

  async update(c: Category) {
    await this.db.run('UPDATE categories SET name = ?, color = ?, icon = ?, is_active = ?, updated_at = ? WHERE id = ?', [
      c.name,
      c.color,
      c.icon,
      fromBool(c.isActive),
      c.updatedAt,
      c.id,
    ]);
  }
}

const toReview = (r: Row): DailyReview => ({
  id: r.id,
  userId: r.user_id,
  reviewDate: r.review_date,
  completedTasks: r.completed_tasks,
  pendingTasks: r.pending_tasks,
  notes: r.notes ?? null,
  moodRating: r.mood_rating ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteDailyReviewRepository implements DailyReviewRepository {
  constructor(private readonly db: SqlExecutor) {}

  async getByDate(userId: string, date: string) {
    const r = await this.db.get<Row>('SELECT * FROM daily_reviews WHERE user_id = ? AND review_date = ?', [userId, date]);
    return r ? toReview(r) : null;
  }

  async upsert(v: DailyReview) {
    await this.db.run(
      `INSERT INTO daily_reviews (id, user_id, review_date, completed_tasks, pending_tasks, notes, mood_rating, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, review_date) DO UPDATE SET
         completed_tasks = excluded.completed_tasks, pending_tasks = excluded.pending_tasks,
         notes = excluded.notes, mood_rating = excluded.mood_rating, updated_at = excluded.updated_at`,
      [v.id, v.userId, v.reviewDate, v.completedTasks, v.pendingTasks, v.notes, v.moodRating, v.createdAt, v.updatedAt],
    );
  }

  async listBetween(userId: string, from: string, to: string) {
    const rows = await this.db.all<Row>(
      'SELECT * FROM daily_reviews WHERE user_id = ? AND review_date BETWEEN ? AND ? ORDER BY review_date',
      [userId, from, to],
    );
    return rows.map(toReview);
  }
}

const toIntegration = (r: Row): Integration => ({
  id: r.id,
  userId: r.user_id,
  provider: r.provider,
  externalUserId: r.external_user_id ?? null,
  isActive: toBool(r.is_active),
  configuration: parseJson(r.configuration, {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SQLiteIntegrationRepository implements IntegrationRepository {
  constructor(private readonly db: SqlExecutor) {}

  async get(userId: string, provider: IntegrationProvider) {
    const r = await this.db.get<Row>('SELECT * FROM integrations WHERE user_id = ? AND provider = ?', [userId, provider]);
    return r ? toIntegration(r) : null;
  }

  async upsert(i: Integration) {
    await this.db.run(
      `INSERT INTO integrations (id, user_id, provider, external_user_id, is_active, configuration, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, provider) DO UPDATE SET external_user_id = excluded.external_user_id,
         is_active = excluded.is_active, configuration = excluded.configuration, updated_at = excluded.updated_at`,
      [i.id, i.userId, i.provider, i.externalUserId, fromBool(i.isActive), JSON.stringify(i.configuration), i.createdAt, i.updatedAt],
    );
  }
}

export class SQLiteSyncOutboxRepository implements SyncOutboxRepository {
  constructor(private readonly db: SqlExecutor) {}

  async pendingCount() {
    const r = await this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox WHERE synced_at IS NULL');
    return r?.n ?? 0;
  }

  async listPending(limit: number) {
    const rows = await this.db.all<Row>(
      'SELECT seq, entity, entity_id, operation FROM sync_outbox WHERE synced_at IS NULL ORDER BY seq LIMIT ?',
      [limit],
    );
    return rows.map((r) => ({ seq: r.seq, entity: r.entity, entityId: r.entity_id, operation: r.operation }));
  }

  async markSynced(seqs: number[], at: string) {
    if (seqs.length === 0) return;
    await this.db.run(`UPDATE sync_outbox SET synced_at = ? WHERE seq IN (${seqs.map(() => '?').join(',')})`, [at, ...seqs]);
  }

  async markFailed(seqs: number[], error: string) {
    if (seqs.length === 0) return;
    await this.db.run(
      `UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE seq IN (${seqs.map(() => '?').join(',')})`,
      [error.slice(0, 500), ...seqs],
    );
  }
}
