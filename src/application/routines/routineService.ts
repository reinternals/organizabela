import { z } from 'zod';

import { addDays, displayTime, extendEndTime, isDateKey, isTimeOfDay, timeToMinutes, toDateKey, type DateKey } from '@/core/dates';
import { validationError, notFound } from '@/core/errors';
import {
  dayWindow,
  findConflicts,
  freeSlots,
  routineBlocksForDate,
  slotMinutes,
  taskBlock,
  type TimeBlock,
} from '@/domain/schedule/scheduling';
import { compareTasks, isOpen } from '@/domain/tasks/taskRules';
import type { Routine, RoutineItem, RoutineItemKind, Task } from '@/domain/types';

import { nowIso, requireUser, type AppContext } from '../context';
import type { OccurrenceProvider } from '../tasks/taskService';

const time = z.string().refine(isTimeOfDay, 'Horário inválido (use HH:mm).');
const dateKey = z.string().refine(isDateKey, 'Data inválida.');

export const routineSchema = z
  .object({
    name: z.string().trim().min(1, 'Dê um nome para a rotina.').max(80),
    recurrenceType: z.enum(['daily', 'weekly']),
    startDate: dateKey.nullable().optional(),
    endDate: dateKey.nullable().optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'A data final precisa ser depois da inicial.',
    path: ['endDate'],
  });

export const routineItemSchema = z
  .object({
    title: z.string().trim().min(1, 'Informe a atividade.').max(120),
    kind: z.enum(['activity', 'rest', 'meal', 'commitment', 'habit']).default('activity'),
    categoryId: z.string().nullable().optional(),
    /** null = todos os dias. */
    weekdays: z.array(z.number().int().min(0).max(6)).nullable(),
    startTime: time,
    // Aceita "24:30" (fim no dia seguinte) vindo de itens já salvos.
    endTime: z.string().refine((t) => isTimeOfDay(displayTime(t)) && /^\d{2}:\d{2}$/.test(t), 'Horário inválido (use HH:mm).'),
    isFixed: z.boolean().default(false),
  })
  .refine((v) => displayTime(v.endTime) !== v.startTime, { message: 'O fim precisa ser diferente do início.', path: ['endTime'] })
  // Fim antes do início = termina no dia seguinte (ex.: academia 22:30 → 00:30).
  .transform((v) => ({ ...v, endTime: extendEndTime(v.startTime, displayTime(v.endTime)) }))
  // Limite do formato salvo (até "29:59"): quem passa da meia-noite termina até 05:59.
  .refine((v) => timeToMinutes(v.endTime) < 30 * 60, {
    message: 'Atividades que passam da meia-noite podem terminar até 05:59.',
    path: ['endTime'],
  })
  .refine((v) => v.weekdays === null || v.weekdays.length > 0, {
    message: 'Escolha pelo menos um dia.',
    path: ['weekdays'],
  });

export type RoutineInput = z.input<typeof routineSchema>;
export type RoutineItemInput = z.input<typeof routineItemSchema>;

export interface AgendaEntry {
  kind: 'routine' | 'task';
  id: string;
  title: string;
  start: Date;
  end: Date;
  fixed: boolean;
  /** Para tarefas. */
  task?: Task;
  /** Para itens de rotina. */
  routineItem?: RoutineItem;
  conflict: boolean;
}

export interface DayAgenda {
  date: DateKey;
  window: { start: Date; end: Date };
  entries: AgendaEntry[];
  /** Tarefas do dia sem horário definido. */
  unscheduled: Task[];
  conflicts: { a: string; b: string }[];
  freeMinutes: number;
}

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw validationError(issue?.message ?? 'Dados inválidos.', { field: issue?.path.join('.') });
  }
  return r.data;
}

/** Rotina diária/semanal e agenda (spec §6.3). */
export class RoutineService {
  constructor(
    private readonly ctx: AppContext,
    /** Gera ocorrências recorrentes sob demanda: qualquer dia/semana pode ser visto, sem depender do andamento. */
    private readonly occurrences?: OccurrenceProvider,
  ) {}

  async listRoutines(): Promise<(Routine & { items: RoutineItem[] })[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    const routines = await repos.routines.listByUser(user.id);
    return Promise.all(routines.map(async (r) => ({ ...r, items: await repos.routines.listItems(r.id) })));
  }

  async getRoutine(id: string): Promise<Routine & { items: RoutineItem[] }> {
    const repos = this.ctx.uow.repos;
    const routine = await repos.routines.getById(id);
    if (!routine) throw notFound('Rotina', id);
    return { ...routine, items: await repos.routines.listItems(id) };
  }

  async createRoutine(input: RoutineInput): Promise<Routine> {
    const v = parse(routineSchema, input);
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const now = nowIso(this.ctx);
      const routine: Routine = {
        id: this.ctx.ids(),
        userId: user.id,
        name: v.name,
        recurrenceType: v.recurrenceType,
        active: true,
        startDate: v.startDate ?? null,
        endDate: v.endDate ?? null,
        createdAt: now,
        updatedAt: now,
      };
      await repos.routines.insert(routine);
      return routine;
    });
  }

  async updateRoutine(id: string, input: RoutineInput & { active?: boolean }): Promise<Routine> {
    const v = parse(routineSchema, input);
    return this.ctx.uow.run(async (repos) => {
      const current = await repos.routines.getById(id);
      if (!current) throw notFound('Rotina', id);
      const updated: Routine = {
        ...current,
        name: v.name,
        recurrenceType: v.recurrenceType,
        startDate: v.startDate ?? null,
        endDate: v.endDate ?? null,
        active: input.active ?? current.active,
        updatedAt: nowIso(this.ctx),
      };
      await repos.routines.update(updated);
      return updated;
    });
  }

  deleteRoutine(id: string): Promise<void> {
    return this.ctx.uow.run(async (repos) => {
      if (!(await repos.routines.getById(id))) throw notFound('Rotina', id);
      await repos.routines.delete(id);
    });
  }

  /** Adiciona uma atividade. Com vários dias da semana, cria um item por dia (edição independente). */
  async addItem(routineId: string, input: RoutineItemInput): Promise<RoutineItem[]> {
    const v = parse(routineItemSchema, input);
    return this.ctx.uow.run(async (repos) => {
      const routine = await repos.routines.getById(routineId);
      if (!routine) throw notFound('Rotina', routineId);
      const now = nowIso(this.ctx);
      const days: (number | null)[] = v.weekdays === null ? [null] : [...new Set(v.weekdays)].sort();
      const items: RoutineItem[] = [];
      for (const weekday of days) {
        const item: RoutineItem = {
          id: this.ctx.ids(),
          routineId,
          taskId: null,
          title: v.title,
          kind: v.kind as RoutineItemKind,
          categoryId: v.categoryId ?? null,
          weekday,
          startTime: v.startTime,
          endTime: v.endTime,
          isFixed: v.isFixed,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
        await repos.routines.insertItem(item);
        items.push(item);
      }
      return items;
    });
  }

  async updateItem(id: string, input: Omit<RoutineItemInput, 'weekdays'> & { weekday: number | null; isActive?: boolean }): Promise<RoutineItem> {
    const v = parse(routineItemSchema, { ...input, weekdays: input.weekday === null ? null : [input.weekday] });
    return this.ctx.uow.run(async (repos) => {
      const current = await repos.routines.getItem(id);
      if (!current) throw notFound('Atividade da rotina', id);
      const updated: RoutineItem = {
        ...current,
        title: v.title,
        kind: v.kind as RoutineItemKind,
        categoryId: v.categoryId ?? null,
        weekday: input.weekday,
        startTime: v.startTime,
        endTime: v.endTime,
        isFixed: v.isFixed,
        isActive: input.isActive ?? current.isActive,
        updatedAt: nowIso(this.ctx),
      };
      await repos.routines.updateItem(updated);
      return updated;
    });
  }

  deleteItem(id: string): Promise<void> {
    return this.ctx.uow.run(async (repos) => {
      if (!(await repos.routines.getItem(id))) throw notFound('Atividade da rotina', id);
      await repos.routines.deleteItem(id);
    });
  }

  // ------------------------------------------------------------------ agenda

  async agendaForDate(date: DateKey): Promise<DayAgenda> {
    await this.occurrences?.ensureOccurrencesThrough(date);
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) throw notFound('Perfil', 'current');
    const items = await repos.routines.listActiveItems(user.id);
    const tasks = (await repos.tasks.find({ userId: user.id, plannedFrom: date, plannedTo: date })).filter(
      (t) => t.status !== 'cancelled',
    );
    return this.buildAgenda(date, user.wakeTime, user.dayEndTime, items, tasks);
  }

  async agendaForWeek(startDate: DateKey): Promise<DayAgenda[]> {
    await this.occurrences?.ensureOccurrencesThrough(addDays(startDate, 6));
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) throw notFound('Perfil', 'current');
    const endDate = addDays(startDate, 6);
    const items = await repos.routines.listActiveItems(user.id);
    const tasks = (await repos.tasks.find({ userId: user.id, plannedFrom: startDate, plannedTo: endDate })).filter(
      (t) => t.status !== 'cancelled',
    );
    return Array.from({ length: 7 }, (_, i) => addDays(startDate, i)).map((date) =>
      this.buildAgenda(date, user.wakeTime, user.dayEndTime, items, tasks.filter((t) => t.plannedDate === date)),
    );
  }

  private buildAgenda(
    date: DateKey,
    wakeTime: string,
    dayEndTime: string,
    items: (RoutineItem & { routine: Routine })[],
    tasks: Task[],
  ): DayAgenda {
    const window = dayWindow(date, wakeTime, dayEndTime);
    const routineBlocks = routineBlocksForDate(items, date);
    const scheduled = tasks.filter((t) => t.scheduledStart);
    const taskBlocks = scheduled.map(taskBlock).filter((b): b is TimeBlock => b !== null);
    const openTaskBlocks = taskBlocks.filter((b) => {
      const t = scheduled.find((x) => x.id === b.refId);
      return t ? isOpen(t) : false;
    });
    const conflicts = findConflicts([...routineBlocks, ...openTaskBlocks]);
    const inConflict = new Set(conflicts.flatMap((c) => [c.a.refId, c.b.refId]));

    const entries: AgendaEntry[] = [
      ...routineBlocks.map((b) => ({
        kind: 'routine' as const,
        id: b.refId,
        title: b.label,
        start: b.start,
        end: b.end,
        fixed: b.fixed,
        routineItem: items.find((i) => i.id === b.refId),
        conflict: inConflict.has(b.refId),
      })),
      ...taskBlocks.map((b) => ({
        kind: 'task' as const,
        id: b.refId,
        title: b.label,
        start: b.start,
        end: b.end,
        fixed: b.fixed,
        task: scheduled.find((t) => t.id === b.refId),
        conflict: inConflict.has(b.refId),
      })),
    ].sort((x, y) => x.start.getTime() - y.start.getTime());

    const now = this.ctx.clock.now();
    const free = freeSlots(window, [...routineBlocks, ...openTaskBlocks], 1, date === toDateKey(now) ? now : undefined);
    return {
      date,
      window,
      entries,
      unscheduled: tasks.filter((t) => !t.scheduledStart).sort(compareTasks),
      conflicts: conflicts.map((c) => ({ a: c.a.label, b: c.b.label })),
      freeMinutes: free.reduce((sum, s) => sum + slotMinutes(s), 0),
    };
  }
}
