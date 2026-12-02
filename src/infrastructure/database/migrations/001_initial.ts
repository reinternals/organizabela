import type { Migration } from './types';

/**
 * Esquema inicial (spec §8). Convenções:
 * - IDs: UUID v4 em TEXT.
 * - Instantes: ISO-8601 UTC em TEXT. Dias: 'YYYY-MM-DD'. Horários: 'HH:mm'.
 * - Booleanos: INTEGER 0/1 com CHECK.
 * - JSON: TEXT (preferences, recurrence_rule, configuration, proposed_changes...).
 * Extensões em relação à spec estão documentadas em DATABASE.md.
 */
const sql = /* sql */ `
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  email TEXT,
  timezone TEXT NOT NULL,
  wake_time TEXT NOT NULL CHECK (wake_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  day_end_time TEXT NOT NULL CHECK (day_end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  preferences TEXT NOT NULL DEFAULT '{}',
  onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  color TEXT NOT NULL,
  icon TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, name)
);
CREATE INDEX ix_categories_user ON categories(user_id);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'paused', 'completed', 'cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  planned_date TEXT,
  scheduled_start TEXT,
  scheduled_end TEXT,
  estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 1440),
  deadline TEXT,
  recurrence_rule TEXT,
  series_id TEXT,
  is_habit INTEGER NOT NULL DEFAULT 0 CHECK (is_habit IN (0, 1)),
  is_fixed INTEGER NOT NULL DEFAULT 0 CHECK (is_fixed IN (0, 1)),
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (scheduled_end IS NULL OR scheduled_start IS NOT NULL),
  CHECK (scheduled_end IS NULL OR scheduled_end > scheduled_start),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);
CREATE INDEX ix_tasks_user_status ON tasks(user_id, status);
CREATE INDEX ix_tasks_user_planned ON tasks(user_id, planned_date);
CREATE INDEX ix_tasks_user_start ON tasks(user_id, scheduled_start);
CREATE INDEX ix_tasks_series ON tasks(series_id);
CREATE INDEX ix_tasks_completed ON tasks(user_id, completed_at);

CREATE TABLE task_history (
  id TEXT PRIMARY KEY NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'created', 'updated', 'status_changed', 'rescheduled', 'completed', 'reopened',
    'cancelled', 'time_logged', 'suggestion_applied'
  )),
  old_value TEXT,
  new_value TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_task_history_task ON task_history(task_id, created_at);

CREATE TABLE time_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  session_type TEXT NOT NULL CHECK (session_type IN (
    'manual', 'pomodoro_focus', 'pomodoro_short_break', 'pomodoro_long_break'
  )),
  status TEXT NOT NULL CHECK (status IN ('running', 'paused', 'ended')),
  started_at TEXT NOT NULL,
  paused_at TEXT,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  planned_seconds INTEGER CHECK (planned_seconds IS NULL OR planned_seconds > 0),
  pomodoro_cycle INTEGER CHECK (pomodoro_cycle IS NULL OR pomodoro_cycle >= 1),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((status = 'ended') = (ended_at IS NOT NULL)),
  CHECK ((status = 'paused') = (paused_at IS NOT NULL)),
  CHECK (session_type NOT IN ('manual', 'pomodoro_focus') OR task_id IS NOT NULL)
);
-- Regra crítica (spec §6.5): no máximo UMA sessão em execução por usuária.
CREATE UNIQUE INDEX ux_time_sessions_one_running ON time_sessions(user_id) WHERE status = 'running';
-- No máximo uma sessão aberta (em execução ou pausada) por tarefa.
CREATE UNIQUE INDEX ux_time_sessions_one_open_per_task ON time_sessions(task_id)
  WHERE status IN ('running', 'paused') AND task_id IS NOT NULL;
CREATE INDEX ix_time_sessions_task ON time_sessions(task_id);
CREATE INDEX ix_time_sessions_user_started ON time_sessions(user_id, started_at);

-- Trechos contínuos de trabalho de cada sessão (fonte da verdade do tempo).
CREATE TABLE time_session_segments (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES time_sessions(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX ux_segments_one_open ON time_session_segments(session_id) WHERE ended_at IS NULL;
CREATE INDEX ix_segments_session ON time_session_segments(session_id);
CREATE INDEX ix_segments_range ON time_session_segments(started_at, ended_at);

CREATE TABLE routines (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  recurrence_type TEXT NOT NULL CHECK (recurrence_type IN ('daily', 'weekly')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  start_date TEXT,
  end_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX ix_routines_user ON routines(user_id);

CREATE TABLE routine_items (
  id TEXT PRIMARY KEY NOT NULL,
  routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  kind TEXT NOT NULL DEFAULT 'activity'
    CHECK (kind IN ('activity', 'rest', 'meal', 'commitment', 'habit')),
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  weekday INTEGER CHECK (weekday IS NULL OR weekday BETWEEN 0 AND 6),
  start_time TEXT NOT NULL CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  end_time TEXT NOT NULL CHECK (end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  is_fixed INTEGER NOT NULL DEFAULT 0 CHECK (is_fixed IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (end_time > start_time)
);
CREATE INDEX ix_routine_items_routine ON routine_items(routine_id, weekday);

CREATE TABLE goals (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  start_date TEXT,
  deadline TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'archived')),
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (deadline IS NULL OR start_date IS NULL OR deadline >= start_date)
);
CREATE INDEX ix_goals_user_status ON goals(user_id, status);

CREATE TABLE goal_steps (
  id TEXT PRIMARY KEY NOT NULL,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description TEXT,
  order_index INTEGER NOT NULL CHECK (order_index >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);
CREATE INDEX ix_goal_steps_goal ON goal_steps(goal_id, order_index);

CREATE TABLE goal_step_tasks (
  goal_step_id TEXT NOT NULL REFERENCES goal_steps(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (goal_step_id, task_id)
);
CREATE INDEX ix_goal_step_tasks_task ON goal_step_tasks(task_id);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (
    'task_reminder', 'task_start', 'task_overdue', 'habit_reminder',
    'daily_review', 'weekly_review', 'pomodoro_phase'
  )),
  channel TEXT NOT NULL CHECK (channel IN ('local', 'push', 'telegram', 'whatsapp')),
  scheduled_at TEXT NOT NULL,
  sent_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'sent', 'cancelled', 'failed', 'skipped')),
  message TEXT NOT NULL,
  external_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX ix_notifications_task ON notifications(task_id, status);
CREATE INDEX ix_notifications_user_kind ON notifications(user_id, kind, status);

CREATE TABLE integrations (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('supabase', 'external_ai', 'telegram', 'whatsapp')),
  external_user_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  configuration TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, provider)
);

CREATE TABLE ai_suggestions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  suggestion_type TEXT NOT NULL,
  title TEXT NOT NULL,
  explanation TEXT NOT NULL,
  reason TEXT NOT NULL,
  impact TEXT NOT NULL,
  affected_task_ids TEXT NOT NULL DEFAULT '[]',
  proposed_changes TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local', 'external_ai')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'snoozed', 'expired')),
  fingerprint TEXT NOT NULL,
  snoozed_until TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  applied_at TEXT
);
CREATE INDEX ix_ai_suggestions_user_status ON ai_suggestions(user_id, status);
CREATE INDEX ix_ai_suggestions_fingerprint ON ai_suggestions(user_id, fingerprint);

CREATE TABLE daily_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  review_date TEXT NOT NULL,
  completed_tasks INTEGER NOT NULL DEFAULT 0 CHECK (completed_tasks >= 0),
  pending_tasks INTEGER NOT NULL DEFAULT 0 CHECK (pending_tasks >= 0),
  notes TEXT,
  mood_rating INTEGER CHECK (mood_rating IS NULL OR mood_rating BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, review_date)
);

-- Fila de alterações locais para sincronização futura (modo híbrido/conectado).
CREATE TABLE sync_outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('insert', 'update', 'delete')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  synced_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
CREATE INDEX ix_sync_outbox_pending ON sync_outbox(synced_at, seq);
`;

/** Tabelas sincronizáveis e a expressão SQL que identifica a linha. */
export const SYNCABLE_TABLES: { table: string; key: string }[] = [
  { table: 'users', key: 'id' },
  { table: 'categories', key: 'id' },
  { table: 'tasks', key: 'id' },
  { table: 'task_history', key: 'id' },
  { table: 'time_sessions', key: 'id' },
  { table: 'time_session_segments', key: 'id' },
  { table: 'routines', key: 'id' },
  { table: 'routine_items', key: 'id' },
  { table: 'goals', key: 'id' },
  { table: 'goal_steps', key: 'id' },
  { table: 'goal_step_tasks', key: "goal_step_id || ':' || task_id" },
  { table: 'ai_suggestions', key: 'id' },
  { table: 'daily_reviews', key: 'id' },
];

function outboxTriggers(): string {
  return SYNCABLE_TABLES.map(({ table, key }) => {
    const newKey = key.replace(/(goal_step_id|task_id|id)/g, 'NEW.$1');
    const oldKey = key.replace(/(goal_step_id|task_id|id)/g, 'OLD.$1');
    return `
CREATE TRIGGER trg_${table}_outbox_insert AFTER INSERT ON ${table}
BEGIN INSERT INTO sync_outbox (entity, entity_id, operation) VALUES ('${table}', ${newKey}, 'insert'); END;
CREATE TRIGGER trg_${table}_outbox_update AFTER UPDATE ON ${table}
BEGIN INSERT INTO sync_outbox (entity, entity_id, operation) VALUES ('${table}', ${newKey}, 'update'); END;
CREATE TRIGGER trg_${table}_outbox_delete AFTER DELETE ON ${table}
BEGIN INSERT INTO sync_outbox (entity, entity_id, operation) VALUES ('${table}', ${oldKey}, 'delete'); END;`;
  }).join('\n');
}

export const migration001: Migration = {
  version: 1,
  name: 'initial_schema',
  up: async (tx) => {
    await tx.exec(sql);
    await tx.exec(outboxTriggers());
  },
};
