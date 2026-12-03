import type { DateKey } from '@/core/dates';

import type {
  Category,
  DailyReview,
  Goal,
  GoalStep,
  GoalStepTaskLink,
  Integration,
  IntegrationProvider,
  Iso,
  NotificationKind,
  NotificationRecord,
  Routine,
  RoutineItem,
  Suggestion,
  SuggestionStatus,
  Task,
  TaskHistoryEntry,
  TaskSeries,
  TaskStatus,
  TimeSegment,
  TimeSession,
  User,
} from './types';

/*
 * Contratos de persistência (spec §3.4). As telas nunca usam estas interfaces diretamente:
 * elas chamam serviços de aplicação, que recebem implementações injetadas.
 */

export interface UserRepository {
  getCurrent(): Promise<User | null>;
  getById(id: string): Promise<User | null>;
  insert(user: User): Promise<void>;
  update(user: User): Promise<void>;
  deleteAll(): Promise<void>;
}

export interface CategoryRepository {
  listByUser(userId: string, includeInactive?: boolean): Promise<Category[]>;
  getById(id: string): Promise<Category | null>;
  insert(category: Category): Promise<void>;
  update(category: Category): Promise<void>;
}

export interface TaskQuery {
  userId: string;
  statuses?: TaskStatus[];
  /** planned_date dentro do intervalo (inclusive). */
  plannedFrom?: DateKey;
  plannedTo?: DateKey;
  /** planned_date estritamente anterior a este dia. */
  plannedBefore?: DateKey;
  /** Somente tarefas sem dia planejado. */
  unplannedOnly?: boolean;
  categoryId?: string;
  isHabit?: boolean;
  seriesId?: string;
  /** Texto livre no título. */
  search?: string;
  /** Arquivadas: excluídas por padrão. */
  archived?: 'exclude' | 'only' | 'include';
  /** Dia original da ocorrência dentro do intervalo (inclusive). */
  occurrenceFrom?: DateKey;
  occurrenceTo?: DateKey;
  orderBy?: 'planned' | 'archived_desc';
}

export interface TaskRepository {
  getById(id: string): Promise<Task | null>;
  getByIds(ids: string[]): Promise<Task[]>;
  find(query: TaskQuery): Promise<Task[]>;
  /** Concluídas com completed_at em [from, to). */
  findCompletedBetween(userId: string, from: Iso, to: Iso): Promise<Task[]>;
  /** Ocorrência mais recente (dia original) de cada série da usuária, inclusive arquivadas/concluídas. */
  findSeriesHeads(userId: string): Promise<Task[]>;
  /** Abertas, não arquivadas, com dia planejado até `date` (inclusive): candidatas ao arquivamento. */
  findExpiredCandidates(userId: string, date: DateKey): Promise<Task[]>;
  insert(task: Task): Promise<void>;
  update(task: Task): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface TaskSeriesRepository {
  get(id: string): Promise<TaskSeries | null>;
  getByIds(ids: string[]): Promise<TaskSeries[]>;
  upsert(series: TaskSeries): Promise<void>;
}

export interface TaskHistoryRepository {
  add(entry: TaskHistoryEntry): Promise<void>;
  listByTask(taskId: string): Promise<TaskHistoryEntry[]>;
}

export interface TimeSessionRepository {
  getById(id: string): Promise<TimeSession | null>;
  /** Sessão em execução da usuária (no máximo uma). */
  getRunning(userId: string): Promise<TimeSession | null>;
  /** Sessão aberta (em execução ou pausada) de uma tarefa. */
  getOpenForTask(taskId: string): Promise<TimeSession | null>;
  listOpen(userId: string): Promise<TimeSession[]>;
  listByTask(taskId: string): Promise<TimeSession[]>;
  /** Última sessão de Pomodoro da usuária (qualquer status). */
  getLatestPomodoro(userId: string): Promise<TimeSession | null>;
  insert(session: TimeSession): Promise<void>;
  update(session: TimeSession): Promise<void>;

  openSegment(segment: TimeSegment): Promise<void>;
  closeOpenSegment(sessionId: string, endedAt: Iso): Promise<TimeSegment | null>;
  listSegments(sessionId: string): Promise<TimeSegment[]>;
  /** Segmentos de trabalho que intersectam [from, to), com tipo e tarefa da sessão. */
  listWorkSegmentsBetween(userId: string, from: Iso, to: Iso): Promise<WorkSegment[]>;
  /** Segundos de trabalho fechados por tarefa (segmentos já encerrados). */
  closedWorkSecondsByTask(taskIds: string[]): Promise<Map<string, number>>;
}

export interface WorkSegment {
  sessionId: string;
  taskId: string;
  categoryId: string | null;
  startedAt: Iso;
  endedAt: Iso | null;
}

export interface RoutineRepository {
  listByUser(userId: string): Promise<Routine[]>;
  getById(id: string): Promise<Routine | null>;
  insert(routine: Routine): Promise<void>;
  update(routine: Routine): Promise<void>;
  delete(id: string): Promise<void>;
  listItems(routineId: string): Promise<RoutineItem[]>;
  /** Itens ativos de rotinas ativas da usuária. */
  listActiveItems(userId: string): Promise<(RoutineItem & { routine: Routine })[]>;
  getItem(id: string): Promise<RoutineItem | null>;
  insertItem(item: RoutineItem): Promise<void>;
  updateItem(item: RoutineItem): Promise<void>;
  deleteItem(id: string): Promise<void>;
}

export interface GoalRepository {
  listByUser(userId: string): Promise<Goal[]>;
  getById(id: string): Promise<Goal | null>;
  insert(goal: Goal): Promise<void>;
  update(goal: Goal): Promise<void>;
  delete(id: string): Promise<void>;
  listSteps(goalId: string): Promise<GoalStep[]>;
  getStep(id: string): Promise<GoalStep | null>;
  insertStep(step: GoalStep): Promise<void>;
  updateStep(step: GoalStep): Promise<void>;
  deleteStep(id: string): Promise<void>;
  linkTask(link: GoalStepTaskLink, createdAt: Iso): Promise<void>;
  unlinkTask(link: GoalStepTaskLink): Promise<void>;
  listLinks(goalId: string): Promise<GoalStepTaskLink[]>;
  /** Objetivos (id) aos quais a tarefa está vinculada. */
  goalIdsForTask(taskId: string): Promise<string[]>;
}

export interface NotificationRepository {
  insert(record: NotificationRecord): Promise<void>;
  update(record: NotificationRecord): Promise<void>;
  listScheduledForTask(taskId: string): Promise<NotificationRecord[]>;
  listScheduledByKind(userId: string, kind: NotificationKind): Promise<NotificationRecord[]>;
  listRecent(userId: string, limit: number): Promise<NotificationRecord[]>;
}

export interface SuggestionRepository {
  listByStatus(userId: string, statuses: SuggestionStatus[]): Promise<Suggestion[]>;
  getById(id: string): Promise<Suggestion | null>;
  findByFingerprint(userId: string, fingerprint: string): Promise<Suggestion[]>;
  insert(suggestion: Suggestion): Promise<void>;
  update(suggestion: Suggestion): Promise<void>;
}

export interface DailyReviewRepository {
  getByDate(userId: string, date: DateKey): Promise<DailyReview | null>;
  upsert(review: DailyReview): Promise<void>;
  listBetween(userId: string, from: DateKey, to: DateKey): Promise<DailyReview[]>;
}

export interface IntegrationRepository {
  get(userId: string, provider: IntegrationProvider): Promise<Integration | null>;
  upsert(integration: Integration): Promise<void>;
}

export interface SyncOutboxRepository {
  pendingCount(): Promise<number>;
  listPending(limit: number): Promise<{ seq: number; entity: string; entityId: string; operation: string }[]>;
  markSynced(seqs: number[], at: Iso): Promise<void>;
  markFailed(seqs: number[], error: string): Promise<void>;
}

/** Conjunto de repositórios ligado a um executor (banco ou transação). */
export interface Repositories {
  users: UserRepository;
  categories: CategoryRepository;
  tasks: TaskRepository;
  taskHistory: TaskHistoryRepository;
  series: TaskSeriesRepository;
  sessions: TimeSessionRepository;
  routines: RoutineRepository;
  goals: GoalRepository;
  notifications: NotificationRepository;
  suggestions: SuggestionRepository;
  dailyReviews: DailyReviewRepository;
  integrations: IntegrationRepository;
  outbox: SyncOutboxRepository;
}

/** Executa operações atômicas envolvendo vários repositórios. */
export interface UnitOfWork {
  /** Repositórios fora de transação (leituras e escritas simples). */
  readonly repos: Repositories;
  run<T>(fn: (repos: Repositories) => Promise<T>): Promise<T>;
}
