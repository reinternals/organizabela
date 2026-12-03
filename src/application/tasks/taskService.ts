import { addDays, toDateKey, toTimeOfDay, weekdayOf, type DateKey } from '@/core/dates';
import { invalidState, notFound } from '@/core/errors';
import type { Repositories } from '@/domain/ports';
import {
  countOccurrences,
  occurrencePosition,
  occurrencesBetween,
  occursOn,
  slotsOn,
  type OccurrencePosition,
} from '@/domain/tasks/recurrence';
import {
  assertTransition,
  compareTasks,
  computeSchedule,
  isOpen,
  OPEN_STATUSES,
  overdueReason,
  parseTaskInput,
  scheduleSnapshot,
  shouldArchive,
  type OverdueReason,
  type TaskInput,
} from '@/domain/tasks/taskRules';
import type { Category, RecurrenceRule, Task, TaskHistoryEntry, TaskSeries, User } from '@/domain/types';

const sameSet = (a: number[], b: number[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Mesma repetição "base" (frequência, intervalo e dias), ignorando os horários por dia. */
function sameBaseRule(a: RecurrenceRule, b: RecurrenceRule): boolean {
  const daysA = a.slots?.length ? [...new Set(a.slots.map((s) => s.weekday))] : (a.byWeekday ?? []);
  return a.freq === b.freq && a.interval === b.interval && sameSet(daysA, b.byWeekday ?? []);
}

/** Horário (HH:mm) da ocorrência dentro do dia: o horário original salvo ou o agendado. */
const slotKeyOf = (t: Task): string | null => t.occurrenceSlot ?? (t.scheduledStart ? toTimeOfDay(new Date(t.scheduledStart)) : null);

import { addHistory, nowIso, requireUser, type AppContext } from '../context';
import { endOpenSessionsForTask } from '../timer/sessionOps';

/** Recebe avisos após mudanças confirmadas (ex.: reagendar notificações). Nunca bloqueia a operação. */
export interface TaskChangeListener {
  taskChanged(task: Task): Promise<void>;
  taskRemoved(taskId: string): Promise<void>;
  /** Várias tarefas mudaram/foram criadas de uma vez (geração de ocorrências, propagação de edição). */
  tasksChanged?(tasks: Task[]): Promise<void>;
}

/** Garante que as ocorrências recorrentes existam até um dia (usado por agenda e relatórios). */
export interface OccurrenceProvider {
  ensureOccurrencesThrough(date: DateKey): Promise<void>;
}

/** Ocorrências são geradas com esta antecedência (manutenção diária). */
export const OCCURRENCE_HORIZON_DAYS = 28;
/** Limite de geração sob demanda (navegação para datas distantes). */
export const MAX_OCCURRENCE_AHEAD_DAYS = 800;

export interface DayTasks {
  date: DateKey;
  /** Planejadas para o dia (todas as situações, exceto canceladas e arquivadas). */
  planned: Task[];
  /** Abertas de dias anteriores cujo dia ainda não terminou (ex.: antes do fim do dia após a meia-noite). */
  carriedOver: Task[];
}

export interface TaskDetails {
  task: Task;
  category: Category | null;
  history: TaskHistoryEntry[];
  overdue: OverdueReason | null;
  goalIds: string[];
  occurrence: OccurrencePosition | null;
}

export interface MaintenanceResult {
  archived: number;
  created: number;
}

export interface UpdateOptions {
  /** Em tarefas recorrentes: aplica as mudanças também às próximas ocorrências pendentes. */
  applyToFuture?: boolean;
}

/** Gestão de tarefas e hábitos (spec §6.4). */
export class TaskService implements OccurrenceProvider {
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

  private async notifyManyChanged(tasks: Task[]) {
    if (tasks.length === 0) return;
    for (const l of this.listeners) {
      try {
        if (l.tasksChanged) await l.tasksChanged(tasks);
        else for (const t of tasks) await l.taskChanged(t);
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

  private today(): DateKey {
    return toDateKey(this.ctx.clock.now());
  }

  async create(input: TaskInput): Promise<Task> {
    const v = parseTaskInput(input);
    const task = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      await this.assertCategory(repos, user.id, v.categoryId);
      const now = nowIso(this.ctx);
      const id = this.ctx.ids();
      const recurring = !!v.recurrence && !!v.plannedDate;
      let plannedDate = v.plannedDate ?? null;
      let startTime = v.startTime ?? null;
      let minutes = v.estimatedMinutes ?? null;
      let slot: string | null = null;
      if (recurring && v.recurrence!.slots?.length) {
        // Horários por dia: a primeira ocorrência é o primeiro horário a partir do dia escolhido.
        const rule = v.recurrence as RecurrenceRule;
        let d = plannedDate!;
        for (let i = 0; i < 7 && !slotsOn(rule, d)[0]; i++) d = addDays(d, 1);
        const first = slotsOn(rule, d)[0]!;
        plannedDate = d;
        startTime = first.start;
        minutes = first.minutes ?? minutes;
        slot = first.start;
      }
      const schedule = computeSchedule(plannedDate, startTime, minutes);
      const t: Task = {
        id,
        userId: user.id,
        categoryId: v.categoryId ?? null,
        title: v.title,
        description: v.description || null,
        status: 'pending',
        priority: v.priority as Task['priority'],
        plannedDate,
        scheduledStart: schedule.scheduledStart,
        scheduledEnd: schedule.scheduledEnd,
        estimatedMinutes: minutes,
        deadline: v.deadline ?? null,
        recurrence: (v.recurrence as RecurrenceRule | undefined) ?? null,
        seriesId: v.recurrence ? id : null,
        isHabit: v.isHabit,
        isFixed: v.isFixed,
        completedAt: null,
        archivedAt: null,
        occurrenceDate: recurring ? plannedDate : null,
        occurrenceIndex: recurring ? 1 : null,
        occurrenceSlot: slot,
        createdAt: now,
        updatedAt: now,
      };
      await repos.tasks.insert(t);
      await addHistory(this.ctx, repos, t.id, 'created', null, { title: t.title, plannedDate: t.plannedDate });
      if (recurring) {
        await repos.series.upsert({
          id, userId: user.id, anchorDate: t.plannedDate!, generatedThrough: t.plannedDate!, createdAt: now, updatedAt: now,
        });
      }
      return t;
    });
    await this.notifyChanged(task);
    if (task.seriesId) await this.ensureOccurrencesThrough(addDays(this.today(), OCCURRENCE_HORIZON_DAYS));
    return task;
  }

  /**
   * Atualiza os dados da tarefa. Mudanças de agenda geram um evento "rescheduled" no histórico.
   * Com `applyToFuture`, as próximas ocorrências pendentes da série recebem as mesmas mudanças.
   */
  async update(id: string, input: TaskInput, options: UpdateOptions = {}): Promise<Task> {
    const v = parseTaskInput(input);
    const result = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      await this.assertCategory(repos, current.userId, v.categoryId);
      const schedule = computeSchedule(v.plannedDate, v.startTime, v.estimatedMinutes);
      const becomesRecurring = !!v.recurrence && !current.seriesId && !!v.plannedDate;
      // Horários por dia são preservados quando a repetição base não mudou (o formulário só edita
      // frequência/dias). Com "aplicar às próximas", o horário desta ocorrência vira o novo horário
      // deste dia da semana na série.
      let rule = (v.recurrence as RecurrenceRule | undefined) ?? null;
      let slotKey = current.occurrenceSlot;
      const cur = current.recurrence;
      const keepsSlots = !rule?.slots?.length || JSON.stringify(rule.slots) === JSON.stringify(cur?.slots);
      if (cur?.slots?.length && rule && keepsSlots && sameBaseRule(cur, rule)) {
        rule = { ...cur, until: rule.until ?? null };
        if (options.applyToFuture && current.occurrenceSlot && current.occurrenceDate && v.startTime) {
          const wd = weekdayOf(current.occurrenceDate);
          const old = cur.slots.find((s) => s.weekday === wd && s.start === current.occurrenceSlot);
          const taken = cur.slots.some((s) => s.weekday === wd && s.start === v.startTime && s !== old);
          const newMinutes = v.estimatedMinutes ?? null;
          if (old && !taken && (old.start !== v.startTime || old.minutes !== newMinutes)) {
            rule = { ...rule, slots: cur.slots.map((s) => (s === old ? { weekday: wd, start: v.startTime!, minutes: newMinutes } : s)) };
            slotKey = v.startTime;
          }
        }
      }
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
        recurrence: rule,
        seriesId: rule ? (current.seriesId ?? current.id) : current.seriesId,
        occurrenceDate: becomesRecurring ? v.plannedDate! : current.occurrenceDate,
        occurrenceIndex: becomesRecurring ? 1 : current.occurrenceIndex,
        occurrenceSlot: becomesRecurring ? null : slotKey,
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
      const ruleChanged = JSON.stringify(current.recurrence) !== JSON.stringify(updated.recurrence);
      if (changedFields.length > 0 || ruleChanged) {
        await addHistory(this.ctx, repos, id, 'updated', null, { fields: changedFields });
      }
      const now = nowIso(this.ctx);
      if (becomesRecurring) {
        await repos.series.upsert({
          id: updated.seriesId!, userId: updated.userId, anchorDate: updated.occurrenceDate!,
          generatedThrough: updated.occurrenceDate!, createdAt: now, updatedAt: now,
        });
      }
      let affected: Task[] = [];
      let removed: string[] = [];
      if (options.applyToFuture && current.seriesId && current.occurrenceDate) {
        ({ changed: affected, removed } = await this.propagateToFuture(repos, updated, ruleChanged, current));
      }
      return { task: updated, affected, removed, materialize: becomesRecurring || ruleChanged };
    });
    await this.notifyChanged(result.task);
    await this.notifyManyChanged(result.affected);
    for (const removedId of result.removed) await this.notifyRemoved(removedId);
    if (result.materialize && result.task.seriesId) {
      await this.ensureOccurrencesThrough(addDays(this.today(), OCCURRENCE_HORIZON_DAYS));
    }
    return result.task;
  }

  /**
   * Leva as mudanças da ocorrência editada para as próximas ocorrências PENDENTES da série
   * (concluídas, arquivadas, em andamento ou com tempo registrado ficam como estão).
   * Se a regra mudou, ocorrências que não se encaixam mais são removidas (somente se não
   * tiverem tempo registrado nem vínculo com objetivos) e as novas datas são geradas.
   */
  private async propagateToFuture(
    repos: Repositories,
    edited: Task,
    ruleChanged: boolean,
    before: Task,
  ): Promise<{ changed: Task[]; removed: string[] }> {
    const bySlot = !!edited.recurrence?.slots?.length;
    const editedWeekday = weekdayOf(edited.occurrenceDate!);
    const seriesId = edited.seriesId!;
    const from = addDays(edited.occurrenceDate!, 1);
    const future = await repos.tasks.find({ userId: edited.userId, seriesId, occurrenceFrom: from, archived: 'exclude' });
    const startTime = edited.scheduledStart ? toTimeOfDay(new Date(edited.scheduledStart)) : null;
    const now = nowIso(this.ctx);
    const changed: Task[] = [];
    const removed: string[] = [];
    const removable = async (t: Task) =>
      (await repos.sessions.listByTask(t.id)).length === 0 && (await repos.goals.goalIdsForTask(t.id)).length === 0;

    for (const t of future) {
      if (t.status !== 'pending') continue;
      // Em séries com horários por dia, horário e duração só mudam no MESMO horário do MESMO dia da semana.
      const sameSlot = !bySlot || (weekdayOf(t.occurrenceDate!) === editedWeekday && slotKeyOf(t) === before.occurrenceSlot);
      const newSlot = bySlot && sameSlot ? edited.occurrenceSlot : t.occurrenceSlot;
      const fitsRule =
        !!edited.recurrence &&
        occursOn(edited.recurrence, edited.occurrenceDate!, t.occurrenceDate!) &&
        (!bySlot || slotsOn(edited.recurrence, t.occurrenceDate!).some((s) => s?.start === newSlot));
      if (ruleChanged && !fitsRule) {
        if (await removable(t)) {
          await repos.tasks.delete(t.id);
          removed.push(t.id);
          continue;
        }
      }
      // Ocorrência reagendada individualmente mantém o próprio dia/horário.
      const keepsOwnSchedule = t.plannedDate !== t.occurrenceDate || !sameSlot;
      const schedule = keepsOwnSchedule
        ? { scheduledStart: t.scheduledStart, scheduledEnd: t.scheduledEnd }
        : computeSchedule(t.plannedDate, startTime, edited.estimatedMinutes);
      const next: Task = {
        ...t,
        title: edited.title,
        description: edited.description,
        categoryId: edited.categoryId,
        priority: edited.priority,
        estimatedMinutes: sameSlot ? edited.estimatedMinutes : t.estimatedMinutes,
        occurrenceSlot: newSlot,
        isFixed: edited.isFixed,
        isHabit: edited.isHabit,
        recurrence: edited.recurrence,
        scheduledStart: schedule.scheduledStart,
        scheduledEnd: schedule.scheduledEnd,
        updatedAt: now,
      };
      if (JSON.stringify(next) === JSON.stringify({ ...t, updatedAt: now })) continue;
      await repos.tasks.update(next);
      const before2 = scheduleSnapshot(t);
      const after2 = scheduleSnapshot(next);
      if (before2 !== after2) await addHistory(this.ctx, repos, t.id, 'rescheduled', before2, after2);
      await addHistory(this.ctx, repos, t.id, 'updated', null, { fromOccurrence: edited.id });
      changed.push(next);
    }

    if (ruleChanged) {
      // A regra nova vale a partir da ocorrência editada: ela vira a âncora e a geração recomeça dali.
      const state = await repos.series.get(seriesId);
      await repos.series.upsert({
        id: seriesId,
        userId: edited.userId,
        anchorDate: edited.occurrenceDate!,
        generatedThrough: edited.occurrenceDate!,
        createdAt: state?.createdAt ?? now,
        updatedAt: now,
      });
      if (edited.recurrence) {
        const user = await requireUser(repos);
        const created = await this.materialize(repos, user, addDays(this.today(), OCCURRENCE_HORIZON_DAYS), seriesId);
        changed.push(...created);
      }
      changed.push(...(await this.renumberFrom(repos, edited)));
    }
    return { changed, removed };
  }

  /** Renumera as ocorrências posteriores à editada, em ordem do dia original. */
  private async renumberFrom(repos: Repositories, edited: Task): Promise<Task[]> {
    const later = await repos.tasks.find({
      userId: edited.userId, seriesId: edited.seriesId!, occurrenceFrom: addDays(edited.occurrenceDate!, 1), archived: 'include',
    });
    const k = (t: Task) => `${t.occurrenceDate}|${slotKeyOf(t) ?? ''}`;
    later.sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));
    const out: Task[] = [];
    let index = edited.occurrenceIndex ?? 1;
    for (const t of later) {
      index += 1;
      if (t.occurrenceIndex !== index) {
        const renumbered = { ...t, occurrenceIndex: index };
        await repos.tasks.update(renumbered);
        out.push(renumbered);
      }
    }
    return out;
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

  /** Próxima ocorrência aberta da mesma série (depois desta), se houver. */
  private async nextInSeries(repos: Repositories, task: Task): Promise<Task | null> {
    if (!task.seriesId || !task.occurrenceDate) return null;
    const later = await repos.tasks.find({
      userId: task.userId, seriesId: task.seriesId, occurrenceFrom: addDays(task.occurrenceDate, 1), statuses: OPEN_STATUSES,
    });
    later.sort((a, b) => (a.occurrenceDate! < b.occurrenceDate! ? -1 : 1));
    return later[0] ?? null;
  }

  /** Conclui por ação explícita da usuária. Encerra a sessão aberta. A série continua normalmente. */
  async complete(id: string): Promise<{ task: Task; next: Task | null }> {
    const result = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (current.status === 'completed') return { task: current, next: await this.nextInSeries(repos, current) };
      assertTransition(current.status, 'completed');
      const now = nowIso(this.ctx);
      await endOpenSessionsForTask(this.ctx, repos, id, now);
      const fresh = (await repos.tasks.getById(id))!;
      // Concluir uma tarefa arquivada a tira do arquivo (ela foi feita, afinal).
      const done: Task = { ...fresh, status: 'completed', completedAt: now, archivedAt: null, updatedAt: now };
      await repos.tasks.update(done);
      await addHistory(this.ctx, repos, id, 'completed', fresh.status, 'completed');
      return { task: done, next: await this.nextInSeries(repos, done) };
    });
    await this.notifyChanged(result.task);
    if (result.task.seriesId) await this.ensureOccurrencesThrough(addDays(this.today(), OCCURRENCE_HORIZON_DAYS));
    return result;
  }

  /** Cancela (não exclui). Em tarefas recorrentes, as próximas ocorrências continuam normalmente. */
  async cancel(id: string): Promise<Task> {
    const task = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (current.status === 'cancelled') return current;
      assertTransition(current.status, 'cancelled');
      const now = nowIso(this.ctx);
      await endOpenSessionsForTask(this.ctx, repos, id, now);
      const fresh = (await repos.tasks.getById(id))!;
      const cancelled: Task = { ...fresh, status: 'cancelled', completedAt: null, updatedAt: now };
      await repos.tasks.update(cancelled);
      await addHistory(this.ctx, repos, id, 'cancelled', fresh.status, 'cancelled');
      return cancelled;
    });
    await this.notifyChanged(task);
    return task;
  }

  /** Reabre uma tarefa concluída ou cancelada. */
  async reopen(id: string): Promise<Task> {
    const task = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (isOpen(current) || current.archivedAt) return current;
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

  // ------------------------------------------------------------------ séries recorrentes

  /**
   * Gera as ocorrências que faltam até `through`, a partir da ocorrência mais recente de cada
   * série (que serve de modelo). Nunca duplica (checa o dia original) e nunca recria o que
   * a usuária excluiu (`generated_through` só avança). Roda dentro de uma transação.
   */
  private async materialize(repos: Repositories, user: User, through: DateKey, onlySeriesId?: string): Promise<Task[]> {
    let heads = await repos.tasks.findSeriesHeads(user.id);
    if (onlySeriesId) heads = heads.filter((h) => h.seriesId === onlySeriesId);
    if (heads.length === 0) return [];
    const states = new Map((await repos.series.getByIds(heads.map((h) => h.seriesId!))).map((s) => [s.id, s]));
    const now = nowIso(this.ctx);
    const created: Task[] = [];

    for (const head of heads) {
      const rule = head.recurrence;
      const seriesId = head.seriesId!;
      const headDate = head.occurrenceDate!;
      let state: TaskSeries | undefined = states.get(seriesId);
      if (!state) {
        state = { id: seriesId, userId: user.id, anchorDate: headDate, generatedThrough: headDate, createdAt: now, updatedAt: now };
        await repos.series.upsert(state);
      }
      if (!rule) continue;
      const end = rule.until && rule.until < through ? rule.until : through;
      const startAfter = state.generatedThrough > headDate ? state.generatedThrough : headDate;
      const headSlot = slotKeyOf(head);
      const bySlot = !!rule.slots?.length;

      // Pares (dia, horário) a gerar, em ordem, com a posição de cada um na série.
      const pairs: { date: DateKey; slot: { start: string; minutes: number | null } | null; index: number }[] = [];
      let index = head.occurrenceIndex ?? 1;
      if (bySlot) {
        // Horários restantes do próprio dia do modelo (ex.: japonês 09:15 e 14:05 no mesmo dia).
        for (const s of slotsOn(rule, headDate)) if (s && headSlot && s.start > headSlot) pairs.push({ date: headDate, slot: s, index: ++index });
      }
      if (startAfter > headDate) index += countOccurrences(rule, state.anchorDate, addDays(headDate, 1), startAfter);
      if (startAfter < end) {
        for (const date of occurrencesBetween(rule, state.anchorDate, addDays(startAfter, 1), end)) {
          for (const s of slotsOn(rule, date)) pairs.push({ date, slot: s, index: ++index });
        }
      }
      if (pairs.length === 0) continue;

      const headStart = head.scheduledStart ? toTimeOfDay(new Date(head.scheduledStart)) : null;
      for (const { date, slot, index: position } of pairs) {
        const existing = await repos.tasks.find({
          userId: user.id, seriesId, occurrenceFrom: date, occurrenceTo: date, archived: 'include',
        });
        if (slot ? existing.some((e) => slotKeyOf(e) === slot.start) : existing.length > 0) continue;
        const minutes = slot ? (slot.minutes ?? head.estimatedMinutes) : head.estimatedMinutes;
        const schedule = computeSchedule(date, slot?.start ?? headStart, minutes);
        const next: Task = {
          ...head,
          id: this.ctx.ids(),
          status: 'pending',
          plannedDate: date,
          scheduledStart: schedule.scheduledStart,
          scheduledEnd: schedule.scheduledEnd,
          estimatedMinutes: minutes,
          completedAt: null,
          archivedAt: null,
          occurrenceDate: date,
          occurrenceIndex: position,
          occurrenceSlot: slot?.start ?? null,
          createdAt: now,
          updatedAt: now,
        };
        await repos.tasks.insert(next);
        await addHistory(this.ctx, repos, next.id, 'created', null, { fromSeries: seriesId, plannedDate: date });
        created.push(next);
      }
      if (end > state.generatedThrough) await repos.series.upsert({ ...state, generatedThrough: end, updatedAt: now });
    }
    return created;
  }

  /** Garante as ocorrências até `date` (navegação livre por dias e semanas futuras). */
  async ensureOccurrencesThrough(date: DateKey): Promise<void> {
    await this.generateThrough(date);
  }

  private async generateThrough(date: DateKey): Promise<Task[]> {
    const limit = addDays(this.today(), MAX_OCCURRENCE_AHEAD_DAYS);
    const through = date > limit ? limit : date;
    const created = await this.ctx.uow.run(async (repos) => {
      const user = await repos.users.getCurrent();
      if (!user) return [];
      return this.materialize(repos, user, through);
    });
    await this.notifyManyChanged(created);
    return created;
  }

  // ------------------------------------------------------------------ arquivamento

  /**
   * Arquiva tarefas abertas cujo dia planejado já terminou (no fuso local, respeitando o fim
   * do dia da usuária). Não conclui, não cancela e não apaga: o status e o histórico ficam.
   * Idempotente: só considera tarefas ainda não arquivadas. Tarefas com cronômetro em execução
   * esperam a sessão terminar.
   */
  async archiveExpired(): Promise<Task[]> {
    const archived = await this.ctx.uow.run(async (repos) => {
      const user = await repos.users.getCurrent();
      if (!user) return [];
      const now = this.ctx.clock.now();
      const candidates = (await repos.tasks.findExpiredCandidates(user.id, addDays(toDateKey(now), -1))).filter((t) =>
        shouldArchive(t, now, user),
      );
      if (candidates.length === 0) return [];
      const running = await repos.sessions.getRunning(user.id);
      const at = now.toISOString();
      const out: Task[] = [];
      for (const t of candidates) {
        if (running?.taskId === t.id) continue;
        await endOpenSessionsForTask(this.ctx, repos, t.id, at); // sessão pausada: fecha, mantendo o tempo
        const fresh = (await repos.tasks.getById(t.id))!;
        const done: Task = { ...fresh, archivedAt: at, updatedAt: at };
        await repos.tasks.update(done);
        await addHistory(this.ctx, repos, t.id, 'status_changed', fresh.status, 'archived');
        out.push(done);
      }
      return out;
    });
    await this.notifyManyChanged(archived);
    return archived;
  }

  /** Tira do arquivo e planeja para hoje (mantendo o horário), para que volte às pendências. */
  async restoreArchived(id: string, date: DateKey = this.today()): Promise<Task> {
    const task = await this.ctx.uow.run(async (repos) => {
      const current = await repos.tasks.getById(id);
      if (!current) throw notFound('Tarefa', id);
      if (!current.archivedAt) throw invalidState('Esta tarefa não está arquivada.');
      const startTime = current.scheduledStart ? toTimeOfDay(new Date(current.scheduledStart)) : null;
      const schedule = computeSchedule(date, startTime, current.estimatedMinutes);
      const restored: Task = {
        ...current,
        archivedAt: null,
        plannedDate: date,
        scheduledStart: schedule.scheduledStart,
        scheduledEnd: schedule.scheduledEnd,
        updatedAt: nowIso(this.ctx),
      };
      await repos.tasks.update(restored);
      await addHistory(this.ctx, repos, id, 'status_changed', 'archived', current.status);
      const before = scheduleSnapshot(current);
      const after = scheduleSnapshot(restored);
      if (before !== after) await addHistory(this.ctx, repos, id, 'rescheduled', before, after);
      return restored;
    });
    await this.notifyChanged(task);
    return task;
  }

  async listArchived(search?: string): Promise<Task[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    return repos.tasks.find({ userId: user.id, archived: 'only', search, orderBy: 'archived_desc' });
  }

  /** Manutenção periódica: arquiva o que venceu e gera as próximas ocorrências. */
  async runMaintenance(): Promise<MaintenanceResult> {
    const archived = await this.archiveExpired();
    const created = await this.generateThrough(addDays(this.today(), OCCURRENCE_HORIZON_DAYS));
    return { archived: archived.length, created: created.length };
  }

  // ------------------------------------------------------------------ leitura

  async getDetails(id: string): Promise<TaskDetails> {
    const repos = this.ctx.uow.repos;
    const task = await repos.tasks.getById(id);
    if (!task) throw notFound('Tarefa', id);
    const [category, history, goalIds, series] = await Promise.all([
      task.categoryId ? repos.categories.getById(task.categoryId) : Promise.resolve(null),
      repos.taskHistory.listByTask(id),
      repos.goals.goalIdsForTask(id),
      task.seriesId ? repos.series.get(task.seriesId) : Promise.resolve(null),
    ]);
    return {
      task,
      category,
      history,
      overdue: overdueReason(task, this.ctx.clock.now()),
      goalIds,
      occurrence: occurrencePosition(task, series?.anchorDate ?? null),
    };
  }

  /** Posição "k/N" de várias tarefas (para listas). */
  async occurrencePositions(tasks: Task[]): Promise<Map<string, OccurrencePosition>> {
    const ids = [...new Set(tasks.map((t) => t.seriesId).filter((s): s is string => !!s))];
    const anchors = new Map((await this.ctx.uow.repos.series.getByIds(ids)).map((s) => [s.id, s.anchorDate]));
    const out = new Map<string, OccurrencePosition>();
    for (const t of tasks) {
      const p = occurrencePosition(t, t.seriesId ? (anchors.get(t.seriesId) ?? null) : null);
      if (p) out.set(t.id, p);
    }
    return out;
  }

  async get(id: string): Promise<Task | null> {
    return this.ctx.uow.repos.tasks.getById(id);
  }

  /** Tarefas do dia (sem arquivadas). Se for hoje, inclui pendências cujo dia ainda não terminou. */
  async listForDay(date: DateKey): Promise<DayTasks> {
    await this.ensureOccurrencesThrough(date);
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return { date, planned: [], carriedOver: [] };
    const planned = (await repos.tasks.find({ userId: user.id, plannedFrom: date, plannedTo: date }))
      .filter((t) => t.status !== 'cancelled')
      .sort(compareTasks);
    const today = this.today();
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
    await this.ensureOccurrencesThrough(to);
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
    const tomorrow = addDays(this.today(), 1);
    const startTime = task.scheduledStart ? toTimeOfDay(new Date(task.scheduledStart)) : null;
    return this.update(id, { ...this.toInput(task), plannedDate: tomorrow, startTime });
  }
}
