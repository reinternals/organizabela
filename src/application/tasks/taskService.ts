import { addDays, toDateKey, toTimeOfDay, type DateKey } from '@/core/dates';
import { invalidState, notFound } from '@/core/errors';
import type { Repositories } from '@/domain/ports';
import { nextOccurrence } from '@/domain/tasks/recurrence';
import {
  assertTransition,
  compareTasks,
  computeSchedule,
  isOpen,
  OPEN_STATUSES,
  overdueReason,
  parseTaskInput,
  scheduleSnapshot,
  type OverdueReason,
  type TaskInput,
} from '@/domain/tasks/taskRules';
import type { Category, Task, TaskHistoryEntry } from '@/domain/types';

import { addHistory, nowIso, requireUser, type AppContext } from '../context';
import { endOpenSessionsForTask } from '../timer/sessionOps';

/** Recebe avisos após mudanças confirmadas (ex.: reagendar notificações). Nunca bloqueia a operação. */
export interface TaskChangeListener {
  taskChanged(task: Task): Promise<void>;
  taskRemoved(taskId: string): Promise<void>;
}

export interface DayTasks {
  date: DateKey;
  /** Planejadas para o dia (todas as situações, exceto canceladas). */
  planned: Task[];
  /** Abertas de dias anteriores (somente quando `date` é hoje): continuam disponíveis. */
  carriedOver: Task[];
}

export interface TaskDetails {
  task: Task;
  category: Category | null;
  history: TaskHistoryEntry[];
  overdue: OverdueReason | null;
  goalIds: string[];
}

/** Gestão de tarefas e hábitos (spec §6.4). */
export class TaskService {
  private listeners: TaskChangeListener[] = [];

  constructor(private readonly ctx: AppContext) {}

  addListener(listener: TaskChangeListener) {
    this.listeners.push(listener);
  }

  private async notifyChanged(task: Task) {
    for (const l of this.listeners) {
      try {
        await l.taskChanged(task);
      } catch (error) {
        this.ctx.logger.warn('Falha em ouvinte de tarefa', { error: String(error) });
      }
    }
  }

  private async notifyRemoved(taskId: string) {
    for (const l of this.listeners) {
      try {
        await l.taskRemoved(taskId);
      } catch (error) {
        this.ctx.logger.warn('Falha em ouvinte de tarefa', { error: String(error) });
      }
    }
  }

  private async assertCategory(repos: Repositories, userId: string, categoryId: string | null | undefined) {
    if (!categoryId) return;
    const category = await repos.categories.getById(categoryId);
    if (!category || category.userId !== userId) throw notFound('Categoria', categoryId);
  }

  async create(input: TaskInput): Promise<Task> {
    const v = parseTaskInput(input);
    const task = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      await this.assertCategory(repos, user.id, v.categoryId);
      const now = nowIso(this.ctx);
      const schedule = computeSchedule(v.plannedDate, v.startTime, v.estimatedMinutes);
      const id = this.ctx.ids();
      const t: Task = {
        id,
        userId: user.id,
        categoryId: v.categoryId ?? null,
        title: v.title,
        description: v.description || null,
        status: 'pending',
        priority: v.priority as Task['priority'],
        plannedDate: v.plannedDate ?? null,
        scheduledStart: schedule.scheduledStart,
        scheduledEnd: schedule.scheduledEnd,
        estimatedMinutes: v.estimatedMinutes ?? null,
        deadline: v.deadline ?? null,
        recurrence: v.recurrence ?? null,
        seriesId: v.recurrence ? id : null,
        isHabit: v.isHabit,
        isFixed: v.isFixed,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await repos.tasks.insert(t);
      await addHistory(this.ctx, repos, t.id, 'created', null, { title: t.title, plannedDate: t.plannedDate });
      return t;
    });
    await this.notifyChanged(task);
    return task;
  }

  /** Atualiza os dados da tarefa. Mudanças de agenda geram um evento "rescheduled" no histórico. */
  async update(id: string, input: TaskInput): Promise<Task> {
    const v = parseTaskInput(input);
    const task = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      await this.assertCategory(repos, current.userId, v.categoryId);
      const schedule = computeSchedule(v.plannedDate, v.startTime, v.estimatedMinutes);
      const updated: Task = {
        ...current,
        categoryId: v.categoryId ?? null,
        title: v.title,
        description: v.description || null,
        priority: v.priority as Task['priority'],
        plannedDate: v.plannedDate ?? null,
        scheduledStart: schedule.scheduledStart,
        scheduledEnd: schedule.scheduledEnd,
        estimatedMinutes: v.estimatedMinutes ?? null,
        deadline: v.deadline ?? null,
        recurrence: v.recurrence ?? null,
        seriesId: v.recurrence ? (current.seriesId ?? current.id) : current.seriesId,
        isHabit: v.isHabit,
        isFixed: v.isFixed,
        updatedAt: nowIso(this.ctx),
      };
      await repos.tasks.update(updated);
      const before = scheduleSnapshot(current);
      const after = scheduleSnapshot(updated);
      if (before !== after) await addHistory(this.ctx, repos, id, 'rescheduled', before, after);
      const changedFields = (['title', 'description', 'priority', 'categoryId', 'estimatedMinutes', 'deadline', 'isFixed', 'isHabit'] as const)
        .filter((k) => JSON.stringify(current[k]) !== JSON.stringify(updated[k]));
      if (changedFields.length > 0 || JSON.stringify(current.recurrence) !== JSON.stringify(updated.recurrence)) {
        await addHistory(this.ctx, repos, id, 'updated', null, { fields: changedFields });
      }
      return updated;
    });
    await this.notifyChanged(task);
    return task;
  }

  /** Reagenda preservando o histórico (spec §6.4). `startTime` null = sem horário. */
  async reschedule(id: string, plannedDate: DateKey | null, startTime: string | null): Promise<Task> {
    const current = await this.ctx.uow.repos.tasks.getById(id);
    if (!current) throw notFound('Tarefa', id);
    return this.update(id, {
      ...this.toInput(current),
      plannedDate,
      startTime: plannedDate ? startTime : null,
    });
  }

  /** Converte uma tarefa de volta para o formato de entrada (para formulários e reagendamento). */
  toInput(task: Task): TaskInput {
    return {
      title: task.title,
      description: task.description,
      categoryId: task.categoryId,
      priority: task.priority,
      plannedDate: task.plannedDate,
      startTime: task.scheduledStart ? toTimeOfDay(new Date(task.scheduledStart)) : null,
      estimatedMinutes: task.estimatedMinutes,
      deadline: task.deadline,
      recurrence: task.recurrence,
      isHabit: task.isHabit,
      isFixed: task.isFixed,
    };
  }

  /** Conclui por ação explícita da usuária. Encerra a sessão aberta e cria a próxima ocorrência. */
  async complete(id: string): Promise<{ task: Task; next: Task | null }> {
    const result = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (current.status === 'completed') return { task: current, next: null };
      assertTransition(current.status, 'completed');
      const now = nowIso(this.ctx);
      await endOpenSessionsForTask(this.ctx, repos, id, now);
      const fresh = (await repos.tasks.getById(id))!;
      const done: Task = { ...fresh, status: 'completed', completedAt: now, updatedAt: now };
      await repos.tasks.update(done);
      await addHistory(this.ctx, repos, id, 'completed', fresh.status, 'completed');
      const next = await this.createNextOccurrence(repos, done);
      return { task: done, next };
    });
    await this.notifyChanged(result.task);
    if (result.next) await this.notifyChanged(result.next);
    return result;
  }

  /** Cancela (não exclui). Em tarefas recorrentes, a próxima ocorrência é criada normalmente. */
  async cancel(id: string): Promise<Task> {
    const result = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (current.status === 'cancelled') return { task: current, next: null };
      assertTransition(current.status, 'cancelled');
      const now = nowIso(this.ctx);
      await endOpenSessionsForTask(this.ctx, repos, id, now);
      const fresh = (await repos.tasks.getById(id))!;
      const cancelled: Task = { ...fresh, status: 'cancelled', completedAt: null, updatedAt: now };
      await repos.tasks.update(cancelled);
      await addHistory(this.ctx, repos, id, 'cancelled', fresh.status, 'cancelled');
      const next = await this.createNextOccurrence(repos, cancelled);
      return { task: cancelled, next };
    });
    await this.notifyChanged(result.task);
    if (result.next) await this.notifyChanged(result.next);
    return result.task;
  }

  /** Reabre uma tarefa concluída ou cancelada. */
  async reopen(id: string): Promise<Task> {
    const task = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (isOpen(current)) return current;
      assertTransition(current.status, 'pending');
      const reopened: Task = { ...current, status: 'pending', completedAt: null, updatedAt: nowIso(this.ctx) };
      await repos.tasks.update(reopened);
      await addHistory(this.ctx, repos, id, 'reopened', current.status, 'pending');
      return reopened;
    });
    await this.notifyChanged(task);
    return task;
  }

  /** Exclusão definitiva (ação explícita, com confirmação na interface). */
  async delete(id: string): Promise<void> {
    await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      await endOpenSessionsForTask(this.ctx, repos, id, nowIso(this.ctx));
      await repos.tasks.delete(id);
    });
    await this.notifyRemoved(id);
  }

  /**
   * Próxima ocorrência de uma tarefa recorrente, depois do dia planejado ou de hoje
   * (o que for mais tarde). Mantém horário, duração e série. Não duplica se já existir.
   */
  private async createNextOccurrence(repos: Repositories, task: Task): Promise<Task | null> {
    if (!task.recurrence || !task.plannedDate) return null;
    const today = toDateKey(this.ctx.clock.now());
    const after = task.plannedDate > today ? task.plannedDate : today;
    const date = nextOccurrence(task.recurrence, task.plannedDate, after);
    if (!date) return null;
    const seriesId = task.seriesId ?? task.id;
    const existing = await repos.tasks.find({ userId: task.userId, seriesId, plannedFrom: date, plannedTo: date });
    if (existing.length > 0) return null;
    const startTime = task.scheduledStart ? toTimeOfDay(new Date(task.scheduledStart)) : null;
    const schedule = computeSchedule(date, startTime, task.estimatedMinutes);
    const now = nowIso(this.ctx);
    const next: Task = {
      ...task,
      id: this.ctx.ids(),
      status: 'pending',
      plannedDate: date,
      scheduledStart: schedule.scheduledStart,
      scheduledEnd: schedule.scheduledEnd,
      seriesId,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await repos.tasks.insert(next);
    await addHistory(this.ctx, repos, next.id, 'created', null, { fromSeries: seriesId, plannedDate: date });
    return next;
  }

  // ------------------------------------------------------------------ leitura

  async getDetails(id: string): Promise<TaskDetails> {
    const repos = this.ctx.uow.repos;
    const task = await repos.tasks.getById(id);
    if (!task) throw notFound('Tarefa', id);
    const [category, history, goalIds] = await Promise.all([
      task.categoryId ? repos.categories.getById(task.categoryId) : Promise.resolve(null),
      repos.taskHistory.listByTask(id),
      repos.goals.goalIdsForTask(id),
    ]);
    return { task, category, history, overdue: overdueReason(task, this.ctx.clock.now()), goalIds };
  }

  async get(id: string): Promise<Task | null> {
    return this.ctx.uow.repos.tasks.getById(id);
  }

  /** Tarefas do dia. Se for hoje, inclui as pendências anteriores (nunca "perdidas"). */
  async listForDay(date: DateKey): Promise<DayTasks> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return { date, planned: [], carriedOver: [] };
    const planned = (await repos.tasks.find({ userId: user.id, plannedFrom: date, plannedTo: date }))
      .filter((t) => t.status !== 'cancelled')
      .sort(compareTasks);
    const today = toDateKey(this.ctx.clock.now());
    const carriedOver =
      date === today
        ? (await repos.tasks.find({ userId: user.id, statuses: OPEN_STATUSES, plannedBefore: date })).sort(compareTasks)
        : [];
    return { date, planned, carriedOver };
  }

  async listUnplanned(): Promise<Task[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    return (await repos.tasks.find({ userId: user.id, statuses: OPEN_STATUSES, unplannedOnly: true })).sort(compareTasks);
  }

  async listOpen(): Promise<Task[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    return (await repos.tasks.find({ userId: user.id, statuses: OPEN_STATUSES })).sort(compareTasks);
  }

  async listRange(from: DateKey, to: DateKey): Promise<Task[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    return repos.tasks.find({ userId: user.id, plannedFrom: from, plannedTo: to });
  }

  async search(text: string): Promise<Task[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    return repos.tasks.find({ userId: user.id, search: text });
  }

  /** Move uma tarefa aberta para amanhã, mantendo o horário (atalho de "adiar"). */
  async postponeToTomorrow(id: string): Promise<Task> {
    const task = await this.ctx.uow.repos.tasks.getById(id);
    if (!task) throw notFound('Tarefa', id);
    if (!isOpen(task)) throw invalidState('Somente tarefas abertas podem ser adiadas.');
    const tomorrow = addDays(toDateKey(this.ctx.clock.now()), 1);
    const startTime = task.scheduledStart ? toTimeOfDay(new Date(task.scheduledStart)) : null;
    return this.reschedule(id, tomorrow, startTime);
  }
}
