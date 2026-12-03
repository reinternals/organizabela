import type { Repositories, UnitOfWork } from '@/domain/ports';

import type { SqlDatabase, SqlExecutor } from '../database/SqlDatabase';
import {
  SQLiteGoalRepository,
  SQLiteNotificationRepository,
  SQLiteRoutineRepository,
  SQLiteSuggestionRepository,
} from './sqlitePlanningRepositories';
import { SQLiteTaskHistoryRepository, SQLiteTaskRepository, SQLiteTaskSeriesRepository } from './sqliteTaskRepositories';
import { SQLiteTimeSessionRepository } from './sqliteTimeSessionRepository';
import {
  SQLiteCategoryRepository,
  SQLiteDailyReviewRepository,
  SQLiteIntegrationRepository,
  SQLiteSyncOutboxRepository,
  SQLiteUserRepository,
} from './sqliteUserRepositories';

export function createSQLiteRepositories(db: SqlExecutor): Repositories {
  return {
    users: new SQLiteUserRepository(db),
    categories: new SQLiteCategoryRepository(db),
    tasks: new SQLiteTaskRepository(db),
    taskHistory: new SQLiteTaskHistoryRepository(db),
    series: new SQLiteTaskSeriesRepository(db),
    sessions: new SQLiteTimeSessionRepository(db),
    routines: new SQLiteRoutineRepository(db),
    goals: new SQLiteGoalRepository(db),
    notifications: new SQLiteNotificationRepository(db),
    suggestions: new SQLiteSuggestionRepository(db),
    dailyReviews: new SQLiteDailyReviewRepository(db),
    integrations: new SQLiteIntegrationRepository(db),
    outbox: new SQLiteSyncOutboxRepository(db),
  };
}

/** Unidade de trabalho sobre SQLite: `run` executa tudo em uma única transação. */
export class SQLiteUnitOfWork implements UnitOfWork {
  readonly repos: Repositories;

  constructor(private readonly db: SqlDatabase) {
    this.repos = createSQLiteRepositories(db);
  }

  run<T>(fn: (repos: Repositories) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => fn(createSQLiteRepositories(tx)));
  }
}
