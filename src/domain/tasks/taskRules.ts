import { z } from 'zod';

import { combine, isDateKey, isTimeOfDay, toDateKey, type DateKey } from '@/core/dates';
import { DomainError, invalidState } from '@/core/errors';

import { PRIORITIES, type Task, type TaskStatus } from '../types';

// ------------------------------------------------------------ Validação de entrada

const dateKey = z.string().refine(isDateKey, 'Data inválida.');
const timeOfDay = z.string().refine(isTimeOfDay, 'Horário inválido (use HH:mm).');

export const recurrenceSchema = z
  .object({
    freq: z.enum(['daily', 'weekly', 'monthly']),
    interval: z.number().int().min(1, 'O intervalo mínimo é 1.').max(52),
    byWeekday: z.array(z.number().int().min(0).max(6)).optional(),
    until: dateKey.nullable().optional(),
  })
  .refine((r) => r.freq !== 'weekly' || (r.byWeekday?.length ?? 0) > 0, {
    message: 'Escolha pelo menos um dia da semana.',
    path: ['byWeekday'],
  });

export const taskInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Informe um título.').max(200, 'Título muito longo (máx. 200).'),
    description: z.string().trim().max(2000, 'Descrição muito longa.').nullable().optional(),
    categoryId: z.string().min(1).nullable().optional(),
    priority: z.enum(PRIORITIES as [string, ...string[]]).default('medium'),
    plannedDate: dateKey.nullable().optional(),
    startTime: timeOfDay.nullable().optional(),
    estimatedMinutes: z
      .number()
      .int('Use minutos inteiros.')
      .min(1, 'A duração mínima é 1 minuto.')
      .max(1440, 'A duração máxima é 24 horas.')
      .nullable()
      .optional(),
    deadline: dateKey.nullable().optional(),
    recurrence: recurrenceSchema.nullable().optional(),
    isHabit: z.boolean().default(false),
    isFixed: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.startTime && !v.plannedDate) {
      ctx.addIssue({ code: 'custom', path: ['plannedDate'], message: 'Defina o dia para usar um horário.' });
    }
    if (v.recurrence && !v.plannedDate) {
      ctx.addIssue({ code: 'custom', path: ['plannedDate'], message: 'Tarefas recorrentes precisam de um dia inicial.' });
    }
    if (v.isHabit && !v.recurrence) {
      ctx.addIssue({ code: 'custom', path: ['recurrence'], message: 'Hábitos precisam de uma recorrência.' });
    }
    if (v.deadline && v.plannedDate && v.deadline < v.plannedDate) {
      ctx.addIssue({ code: 'custom', path: ['deadline'], message: 'O prazo final é anterior ao dia planejado.' });
    }
    if (v.recurrence?.until && v.plannedDate && v.recurrence.until < v.plannedDate) {
      ctx.addIssue({ code: 'custom', path: ['recurrence'], message: 'A repetição termina antes de começar.' });
    }
  });

export type TaskInput = z.input<typeof taskInputSchema>;
export type ValidTaskInput = z.output<typeof taskInputSchema>;

/** Valida e normaliza; lança DomainError('validation') com a primeira mensagem. */
export function parseTaskInput(input: TaskInput): ValidTaskInput {
  const result = taskInputSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new DomainError('validation', issue?.message ?? 'Dados inválidos.', {
      field: issue?.path.join('.'),
      issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return result.data;
}

/** Converte dia + horário + duração nos instantes persistidos. */
export function computeSchedule(
  plannedDate: DateKey | null | undefined,
  startTime: string | null | undefined,
  estimatedMinutes: number | null | undefined,
): { scheduledStart: string | null; scheduledEnd: string | null } {
  if (!plannedDate || !startTime) return { scheduledStart: null, scheduledEnd: null };
  const start = combine(plannedDate, startTime);
  const end = estimatedMinutes ? new Date(start.getTime() + estimatedMinutes * 60_000) : null;
  return { scheduledStart: start.toISOString(), scheduledEnd: end ? end.toISOString() : null };
}

// ------------------------------------------------------------ Estados

const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  pending: ['in_progress', 'paused', 'completed', 'cancelled'],
  in_progress: ['paused', 'completed', 'cancelled', 'pending'],
  paused: ['in_progress', 'completed', 'cancelled', 'pending'],
  completed: ['pending'],
  cancelled: ['pending'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransition(from, to)) {
    throw invalidState(`Não é possível mudar a tarefa de "${from}" para "${to}".`, { from, to });
  }
}

export const OPEN_STATUSES: TaskStatus[] = ['pending', 'in_progress', 'paused'];

export function isOpen(task: Pick<Task, 'status'>): boolean {
  return OPEN_STATUSES.includes(task.status);
}

export type OverdueReason = 'planned_date_passed' | 'deadline_passed' | 'scheduled_time_passed';

/**
 * Atrasada = aberta e (dia planejado já passou, ou prazo final já passou, ou horário
 * agendado de hoje terminou sem a tarefa ter começado). Atraso nunca muda o status:
 * a tarefa continua disponível (spec §2 e §6.4).
 */
export function overdueReason(task: Task, now: Date): OverdueReason | null {
  if (!isOpen(task)) return null;
  const today = toDateKey(now);
  if (task.deadline && task.deadline < today) return 'deadline_passed';
  if (task.plannedDate && task.plannedDate < today) return 'planned_date_passed';
  if (task.status === 'pending' && task.scheduledStart) {
    const end = task.scheduledEnd ? new Date(task.scheduledEnd) : new Date(new Date(task.scheduledStart).getTime() + 30 * 60_000);
    if (end.getTime() < now.getTime()) return 'scheduled_time_passed';
  }
  return null;
}

export const OVERDUE_LABEL: Record<OverdueReason, string> = {
  planned_date_passed: 'Ficou de um dia anterior',
  deadline_passed: 'Prazo final passou',
  scheduled_time_passed: 'Horário já passou',
};

/** Ordenação padrão: horário agendado, depois prioridade, depois criação. */
export function compareTasks(a: Task, b: Task): number {
  const sa = a.scheduledStart ?? '9999';
  const sb = b.scheduledStart ?? '9999';
  if (sa !== sb) return sa < sb ? -1 : 1;
  const w = { urgent: 0, high: 1, medium: 2, low: 3 } as const;
  if (a.priority !== b.priority) return w[a.priority] - w[b.priority];
  return a.createdAt < b.createdAt ? -1 : 1;
}

/** Valores que compõem o histórico de reagendamento. */
export function scheduleSnapshot(task: Pick<Task, 'plannedDate' | 'scheduledStart' | 'scheduledEnd'>): string {
  return JSON.stringify({ plannedDate: task.plannedDate, start: task.scheduledStart, end: task.scheduledEnd });
}
