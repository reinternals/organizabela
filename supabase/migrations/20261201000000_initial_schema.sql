-- ---------------------------------------------------------------------------
-- Isabela — esquema remoto OPCIONAL (Supabase/PostgreSQL)
--
-- Espelha o esquema local (src/infrastructure/database/migrations/001_initial.ts)
-- para sincronização futura. O app NÃO depende deste banco: o SQLite local é a
-- fonte principal. Todas as tabelas têm RLS: cada usuária só enxerga seus dados.
--
-- Diferenças em relação ao SQLite:
-- - users.id referencia auth.users(id) (autenticação remota do Supabase).
-- - Instantes em timestamptz; dias em date; horários em time; JSON em jsonb.
-- - sync_outbox não existe aqui (é uma fila local do aparelho).
-- ---------------------------------------------------------------------------

create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  email text,
  timezone text not null,
  wake_time time not null,
  day_end_time time not null,
  preferences jsonb not null default '{}'::jsonb,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  color text not null,
  icon text not null,
  is_active boolean not null default true,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (user_id, name)
);

create table public.tasks (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 200),
  description text,
  status text not null check (status in ('pending', 'in_progress', 'paused', 'completed', 'cancelled')),
  priority text not null check (priority in ('low', 'medium', 'high', 'urgent')),
  planned_date date,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes between 1 and 1440),
  deadline date,
  recurrence_rule jsonb,
  series_id uuid,
  is_habit boolean not null default false,
  is_fixed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (scheduled_end is null or scheduled_start is not null),
  check (scheduled_end is null or scheduled_end > scheduled_start),
  check ((status = 'completed') = (completed_at is not null))
);
create index ix_tasks_user_status on public.tasks(user_id, status);
create index ix_tasks_user_planned on public.tasks(user_id, planned_date);

create table public.task_history (
  id uuid primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  event_type text not null,
  old_value text,
  new_value text,
  created_at timestamptz not null
);
create index ix_task_history_task on public.task_history(task_id, created_at);

create table public.time_sessions (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  session_type text not null check (session_type in ('manual', 'pomodoro_focus', 'pomodoro_short_break', 'pomodoro_long_break')),
  status text not null check (status in ('running', 'paused', 'ended')),
  started_at timestamptz not null,
  paused_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  planned_seconds integer,
  pomodoro_cycle integer,
  notes text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create unique index ux_time_sessions_one_running on public.time_sessions(user_id) where status = 'running';

create table public.time_session_segments (
  id uuid primary key,
  session_id uuid not null references public.time_sessions(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  check (ended_at is null or ended_at >= started_at)
);

create table public.routines (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  recurrence_type text not null check (recurrence_type in ('daily', 'weekly')),
  active boolean not null default true,
  start_date date,
  end_date date,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.routine_items (
  id uuid primary key,
  routine_id uuid not null references public.routines(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  kind text not null check (kind in ('activity', 'rest', 'meal', 'commitment', 'habit')),
  category_id uuid references public.categories(id) on delete set null,
  weekday smallint check (weekday is null or weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  is_fixed boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  check (end_time > start_time)
);

create table public.goals (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  description text,
  category_id uuid references public.categories(id) on delete set null,
  priority text not null check (priority in ('low', 'medium', 'high', 'urgent')),
  start_date date,
  deadline date,
  status text not null check (status in ('active', 'paused', 'completed', 'archived')),
  completed_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.goal_steps (
  id uuid primary key,
  goal_id uuid not null references public.goals(id) on delete cascade,
  title text not null,
  description text,
  order_index integer not null,
  status text not null check (status in ('pending', 'completed')),
  completed_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.goal_step_tasks (
  goal_step_id uuid not null references public.goal_steps(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  created_at timestamptz not null,
  primary key (goal_step_id, task_id)
);

create table public.notifications (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  kind text not null,
  channel text not null check (channel in ('local', 'push', 'telegram', 'whatsapp')),
  scheduled_at timestamptz not null,
  sent_at timestamptz,
  status text not null check (status in ('scheduled', 'sent', 'cancelled', 'failed', 'skipped')),
  message text not null,
  external_id text,
  error text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table public.integrations (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('supabase', 'external_ai', 'telegram', 'whatsapp')),
  external_user_id text,
  is_active boolean not null default false,
  configuration jsonb not null default '{}'::jsonb, -- nunca armazenar segredos aqui
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (user_id, provider)
);

create table public.ai_suggestions (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  suggestion_type text not null,
  title text not null,
  explanation text not null,
  reason text not null,
  impact text not null,
  affected_task_ids jsonb not null default '[]'::jsonb,
  proposed_changes jsonb not null default '[]'::jsonb,
  source text not null check (source in ('local', 'external_ai')),
  status text not null check (status in ('pending', 'accepted', 'rejected', 'snoozed', 'expired')),
  fingerprint text not null,
  snoozed_until timestamptz,
  created_at timestamptz not null,
  decided_at timestamptz,
  applied_at timestamptz
);

create table public.daily_reviews (
  id uuid primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  review_date date not null,
  completed_tasks integer not null default 0,
  pending_tasks integer not null default 0,
  notes text,
  mood_rating smallint check (mood_rating is null or mood_rating between 1 and 5),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (user_id, review_date)
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.categories enable row level security;
alter table public.tasks enable row level security;
alter table public.task_history enable row level security;
alter table public.time_sessions enable row level security;
alter table public.time_session_segments enable row level security;
alter table public.routines enable row level security;
alter table public.routine_items enable row level security;
alter table public.goals enable row level security;
alter table public.goal_steps enable row level security;
alter table public.goal_step_tasks enable row level security;
alter table public.notifications enable row level security;
alter table public.integrations enable row level security;
alter table public.ai_suggestions enable row level security;
alter table public.daily_reviews enable row level security;

create policy "own profile" on public.users
  for all using (id = auth.uid()) with check (id = auth.uid());

-- Tabelas com user_id direto
do $$
declare t text;
begin
  foreach t in array array['categories', 'tasks', 'time_sessions', 'routines', 'goals', 'notifications', 'integrations', 'ai_suggestions', 'daily_reviews']
  loop
    execute format(
      'create policy "own rows" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Tabelas filhas: a posse vem da tabela pai
create policy "own task history" on public.task_history for all
  using (exists (select 1 from public.tasks t where t.id = task_id and t.user_id = auth.uid()))
  with check (exists (select 1 from public.tasks t where t.id = task_id and t.user_id = auth.uid()));

create policy "own segments" on public.time_session_segments for all
  using (exists (select 1 from public.time_sessions s where s.id = session_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.time_sessions s where s.id = session_id and s.user_id = auth.uid()));

create policy "own routine items" on public.routine_items for all
  using (exists (select 1 from public.routines r where r.id = routine_id and r.user_id = auth.uid()))
  with check (exists (select 1 from public.routines r where r.id = routine_id and r.user_id = auth.uid()));

create policy "own goal steps" on public.goal_steps for all
  using (exists (select 1 from public.goals g where g.id = goal_id and g.user_id = auth.uid()))
  with check (exists (select 1 from public.goals g where g.id = goal_id and g.user_id = auth.uid()));

create policy "own step links" on public.goal_step_tasks for all
  using (exists (
    select 1 from public.goal_steps s join public.goals g on g.id = s.goal_id
    where s.id = goal_step_id and g.user_id = auth.uid()))
  with check (exists (
    select 1 from public.goal_steps s join public.goals g on g.id = s.goal_id
    where s.id = goal_step_id and g.user_id = auth.uid()));
