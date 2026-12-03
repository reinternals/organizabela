import type { DateKey, TimeOfDay } from '@/core/dates';

/** Instante ISO-8601 UTC. */
export type Iso = string;

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];
export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
};
export const PRIORITY_WEIGHT: Record<Priority, number> = { low: 1, medium: 2, high: 3, urgent: 4 };

// ---------------------------------------------------------------- Perfil

export interface PomodoroConfig {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  /** Pausa longa após N focos. */
  cyclesBeforeLongBreak: number;
}

export interface NotificationPreferences {
  enabled: boolean;
  /** Minutos de antecedência do lembrete de tarefa agendada (0 = desligado). */
  taskReminderMinutesBefore: number;
  taskStart: boolean;
  taskOverdue: boolean;
  habitReminders: boolean;
  dailyReview: { enabled: boolean; time: TimeOfDay };
  weeklyReview: { enabled: boolean; weekday: number; time: TimeOfDay };
}

export interface UserPreferences {
  /** Dias ativos da semana (0 = domingo). */
  workDays: number[];
  weekStartsOn: 0 | 1;
  pomodoro: PomodoroConfig;
  notifications: NotificationPreferences;
  /** Exibe sugestões do assistente no Início. */
  showAssistantOnDashboard: boolean;
  /** Personalização visual (cores escolhidas pela usuária; ausentes = paleta padrão). */
  appearance: AppearancePreferences;
}

export interface AppearancePreferences {
  colors: Partial<Record<ThemeColorKey, string>>;
}

/** Cores personalizáveis (tokens semânticos). */
export type ThemeColorKey =
  | 'background'
  | 'surfaceAlt'
  | 'surface'
  | 'primary'
  | 'primarySoft'
  | 'accent'
  | 'accentDeep'
  | 'text'
  | 'textMuted'
  | 'textOnPrimary'
  | 'border'
  | 'tabBar'
  | 'tabActive'
  | 'tabInactive';

export interface User {
  id: string;
  name: string;
  email: string | null;
  timezone: string;
  wakeTime: TimeOfDay;
  dayEndTime: TimeOfDay;
  preferences: UserPreferences;
  onboardingCompleted: boolean;
  createdAt: Iso;
  updatedAt: Iso;
}

export interface Category {
  id: string;
  userId: string;
  name: string;
  color: string;
  icon: string;
  isActive: boolean;
  createdAt: Iso;
  updatedAt: Iso;
}

// ---------------------------------------------------------------- Tarefas

export type TaskStatus = 'pending' | 'in_progress' | 'paused' | 'completed' | 'cancelled';
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  pending: 'Pendente',
  in_progress: 'Em andamento',
  paused: 'Pausada',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly';

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  /** A cada N dias/semanas/meses (>= 1). */
  interval: number;
  /** Para freq 'weekly': dias da semana (0 = domingo). */
  byWeekday?: number[];
  /** Último dia possível (inclusive). */
  until?: DateKey | null;
  /**
   * Horários por dia da semana (somente 'weekly'): a MESMA tarefa acontece em dias diferentes
   * com horários/durações próprios (ex.: ter e sáb 17:05, dom 15:05) e até mais de uma vez no dia.
   * Ausente = todas as ocorrências usam o horário da tarefa.
   */
  slots?: RecurrenceSlot[];
}

export interface RecurrenceSlot {
  weekday: number;
  /** Início no dia (HH:mm). Também identifica a ocorrência dentro do dia. */
  start: TimeOfDay;
  /** Duração própria deste horário (minutos). */
  minutes: number | null;
}

export interface Task {
  id: string;
  userId: string;
  categoryId: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  /** Dia planejado (pode existir sem horário). */
  plannedDate: DateKey | null;
  scheduledStart: Iso | null;
  scheduledEnd: Iso | null;
  estimatedMinutes: number | null;
  deadline: DateKey | null;
  recurrence: RecurrenceRule | null;
  /** Agrupa as ocorrências de uma tarefa recorrente. */
  seriesId: string | null;
  isHabit: boolean;
  /** Compromisso fixo: sugestões automáticas nunca o movem. */
  isFixed: boolean;
  completedAt: Iso | null;
  /**
   * Arquivada automaticamente quando o dia planejado terminou sem conclusão.
   * Não é conclusão nem cancelamento: o status original é preservado.
   */
  archivedAt: Iso | null;
  /** Dia original da ocorrência na série (não muda ao reagendar). */
  occurrenceDate: DateKey | null;
  /** Posição da ocorrência na série (1, 2, 3...). Persistida: não muda ao concluir/arquivar/reagendar. */
  occurrenceIndex: number | null;
  /** Horário original da ocorrência no dia (séries com vários horários). Não muda ao reagendar. */
  occurrenceSlot: TimeOfDay | null;
  createdAt: Iso;
  updatedAt: Iso;
}

/** Estado de geração de uma série recorrente (tabela task_series). */
export interface TaskSeries {
  /** Igual ao `seriesId` das ocorrências. */
  id: string;
  userId: string;
  /** Primeiro dia da série: âncora da regra de recorrência. */
  anchorDate: DateKey;
  /** Ocorrências já materializadas até este dia (inclusive). Excluir uma ocorrência não a recria. */
  generatedThrough: DateKey;
  createdAt: Iso;
  updatedAt: Iso;
}

export type TaskHistoryEvent =
  | 'created'
  | 'updated'
  | 'status_changed'
  | 'rescheduled'
  | 'completed'
  | 'reopened'
  | 'cancelled'
  | 'time_logged'
  | 'suggestion_applied';

export interface TaskHistoryEntry {
  id: string;
  taskId: string;
  eventType: TaskHistoryEvent;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Iso;
}

// ---------------------------------------------------------------- Tempo

export type SessionType = 'manual' | 'pomodoro_focus' | 'pomodoro_short_break' | 'pomodoro_long_break';
export type SessionStatus = 'running' | 'paused' | 'ended';

/** Tipos de sessão que contam como tempo efetivo de trabalho. */
export const WORK_SESSION_TYPES: SessionType[] = ['manual', 'pomodoro_focus'];
export const isWorkSession = (type: SessionType) => WORK_SESSION_TYPES.includes(type);
export const isPomodoroSession = (type: SessionType) => type.startsWith('pomodoro_');

export interface TimeSession {
  id: string;
  userId: string;
  taskId: string | null;
  type: SessionType;
  status: SessionStatus;
  startedAt: Iso;
  pausedAt: Iso | null;
  endedAt: Iso | null;
  /** Soma dos trechos já fechados (cache; a fonte da verdade são os segmentos). */
  durationSeconds: number;
  /** Duração planejada (fases de Pomodoro). */
  plannedSeconds: number | null;
  pomodoroCycle: number | null;
  notes: string | null;
  /** Início do trecho aberto, se a sessão estiver em execução. */
  openSegmentStartedAt: Iso | null;
  createdAt: Iso;
  updatedAt: Iso;
}

export interface TimeSegment {
  id: string;
  sessionId: string;
  startedAt: Iso;
  endedAt: Iso | null;
}

// ---------------------------------------------------------------- Rotina

export type RoutineRecurrence = 'daily' | 'weekly';
export type RoutineItemKind = 'activity' | 'rest' | 'meal' | 'commitment' | 'habit';
export const ROUTINE_KIND_LABEL: Record<RoutineItemKind, string> = {
  activity: 'Atividade',
  rest: 'Descanso',
  meal: 'Refeição',
  commitment: 'Compromisso',
  habit: 'Hábito',
};

export interface Routine {
  id: string;
  userId: string;
  name: string;
  recurrenceType: RoutineRecurrence;
  active: boolean;
  startDate: DateKey | null;
  endDate: DateKey | null;
  createdAt: Iso;
  updatedAt: Iso;
}

export interface RoutineItem {
  id: string;
  routineId: string;
  taskId: string | null;
  title: string;
  kind: RoutineItemKind;
  categoryId: string | null;
  /** null = todos os dias (rotina diária). */
  weekday: number | null;
  startTime: TimeOfDay;
  endTime: TimeOfDay;
  isFixed: boolean;
  isActive: boolean;
  createdAt: Iso;
  updatedAt: Iso;
}

// ---------------------------------------------------------------- Objetivos

export type GoalStatus = 'active' | 'paused' | 'completed' | 'archived';
export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  active: 'Ativo',
  paused: 'Pausado',
  completed: 'Concluído',
  archived: 'Arquivado',
};

export interface Goal {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  categoryId: string | null;
  priority: Priority;
  startDate: DateKey | null;
  deadline: DateKey | null;
  status: GoalStatus;
  completedAt: Iso | null;
  createdAt: Iso;
  updatedAt: Iso;
}

export type GoalStepStatus = 'pending' | 'completed';

export interface GoalStep {
  id: string;
  goalId: string;
  title: string;
  description: string | null;
  orderIndex: number;
  status: GoalStepStatus;
  completedAt: Iso | null;
  createdAt: Iso;
  updatedAt: Iso;
}

export interface GoalStepTaskLink {
  goalStepId: string;
  taskId: string;
}

// ---------------------------------------------------------------- Notificações

export type NotificationKind =
  | 'task_reminder'
  | 'task_start'
  | 'task_overdue'
  | 'habit_reminder'
  | 'daily_review'
  | 'weekly_review'
  | 'pomodoro_phase';
export type NotificationChannel = 'local' | 'push' | 'telegram' | 'whatsapp';
export type NotificationStatus = 'scheduled' | 'sent' | 'cancelled' | 'failed' | 'skipped';

export interface NotificationRecord {
  id: string;
  userId: string;
  taskId: string | null;
  kind: NotificationKind;
  channel: NotificationChannel;
  scheduledAt: Iso;
  sentAt: Iso | null;
  status: NotificationStatus;
  message: string;
  externalId: string | null;
  error: string | null;
  createdAt: Iso;
  updatedAt: Iso;
}

// ---------------------------------------------------------------- Integrações

export type IntegrationProvider = 'supabase' | 'external_ai' | 'telegram' | 'whatsapp';

export interface Integration {
  id: string;
  userId: string;
  provider: IntegrationProvider;
  externalUserId: string | null;
  isActive: boolean;
  configuration: Record<string, unknown>;
  createdAt: Iso;
  updatedAt: Iso;
}

// ---------------------------------------------------------------- Assistente

export type SuggestionType =
  | 'reschedule_overdue'
  | 'resolve_conflict'
  | 'reduce_overload'
  | 'adjust_estimate'
  | 'schedule_unplanned'
  | 'weekly_redistribution'
  | 'goal_without_progress';

export type SuggestionStatus = 'pending' | 'accepted' | 'rejected' | 'snoozed' | 'expired';
export type SuggestionSource = 'local' | 'external_ai';

export interface ProposedChange {
  taskId: string;
  kind: 'reschedule' | 'update_estimate';
  /** Estado atual (para exibir "de → para"). */
  from: { plannedDate: DateKey | null; start: Iso | null; end: Iso | null; estimatedMinutes: number | null };
  /** Novo estado proposto. */
  to: { plannedDate: DateKey | null; start: Iso | null; end: Iso | null; estimatedMinutes: number | null };
}

export interface Suggestion {
  id: string;
  userId: string;
  type: SuggestionType;
  title: string;
  explanation: string;
  reason: string;
  impact: string;
  affectedTaskIds: string[];
  proposedChanges: ProposedChange[];
  source: SuggestionSource;
  status: SuggestionStatus;
  /** Identifica a mesma situação entre execuções do motor (evita duplicatas). */
  fingerprint: string;
  snoozedUntil: Iso | null;
  createdAt: Iso;
  decidedAt: Iso | null;
  appliedAt: Iso | null;
}

export interface DailyReview {
  id: string;
  userId: string;
  reviewDate: DateKey;
  completedTasks: number;
  pendingTasks: number;
  notes: string | null;
  moodRating: number | null;
  createdAt: Iso;
  updatedAt: Iso;
}
