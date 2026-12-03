import { addDays, endOfDayExclusive, rangeOfDays, startOfDay, type DateKey } from '@/core/dates';

import type { WorkSegment } from '../ports';
import { clippedSeconds } from '../timer/timeMath';
import type { Category, Task } from '../types';

export type ReportPeriod = 'day' | 'week' | 'month';

export interface ReportInput {
  from: DateKey;
  to: DateKey;
  now: Date;
  /** Tarefas com dia planejado no período (qualquer status). Arquivadas são ignoradas aqui. */
  plannedTasks: Task[];
  /** Arquivadas com dia planejado no período (não contam como pendentes nem concluídas). */
  archivedCount?: number;
  /** Tarefas concluídas no período (completed_at dentro do período). */
  completedTasks: Task[];
  /** Segmentos de trabalho que intersectam o período. */
  segments: WorkSegment[];
  categories: Category[];
  goals: { id: string; title: string; percent: number }[];
}

export interface CategoryTime {
  categoryId: string | null;
  name: string;
  color: string;
  seconds: number;
}

export interface DayStat {
  date: DateKey;
  workedSeconds: number;
  completed: number;
  plannedMinutes: number;
}

export interface Report {
  from: DateKey;
  to: DateKey;
  completedCount: number;
  pendingCount: number;
  cancelledCount: number;
  archivedCount: number;
  /** Exatamente as tarefas contadas em `completedCount` (ordem de conclusão). */
  completedTasks: Task[];
  /** Exatamente as tarefas contadas em `pendingCount` (ordem do dia planejado). */
  pendingTasks: Task[];
  /** Soma das estimativas das tarefas planejadas no período (minutos). */
  plannedMinutes: number;
  /** Tempo efetivo registrado no período (segundos). */
  workedSeconds: number;
  /** Horas por categoria (ordem decrescente). */
  byCategory: CategoryTime[];
  byDay: DayStat[];
  habits: { done: number; total: number; rate: number };
  goals: { id: string; title: string; percent: number }[];
}

const NO_CATEGORY = { name: 'Sem categoria', color: '#C9C2D6' };

/** Relatório agregado (spec §6.9), calculado apenas com dados locais. */
export function buildReport(input: ReportInput): Report {
  const { from, to, now } = input;
  const days = rangeOfDays(from, to);
  const catById = new Map(input.categories.map((c) => [c.id, c]));

  const active = input.plannedTasks.filter((t) => !t.archivedAt);
  const planned = active.filter((t) => t.status !== 'cancelled');
  const pending = planned.filter((t) => t.status !== 'completed');
  const completedTasks = dedupe(input.completedTasks.filter((t) => t.status === 'completed'));
  const plannedMinutes = planned.reduce((sum, t) => sum + (t.estimatedMinutes ?? 0), 0);

  const byDay: DayStat[] = days.map((date) => ({ date, workedSeconds: 0, completed: 0, plannedMinutes: 0 }));
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  for (const t of planned) {
    const i = t.plannedDate ? dayIndex.get(t.plannedDate) : undefined;
    if (i !== undefined) byDay[i]!.plannedMinutes += t.estimatedMinutes ?? 0;
  }
  for (const t of input.completedTasks) {
    if (!t.completedAt) continue;
    const key = days.find((d) => new Date(t.completedAt!) >= startOfDay(d) && new Date(t.completedAt!) < endOfDayExclusive(d));
    const i = key ? dayIndex.get(key) : undefined;
    if (i !== undefined) byDay[i]!.completed += 1;
  }

  const catSeconds = new Map<string | null, number>();
  let worked = 0;
  for (const seg of input.segments) {
    for (const day of byDay) {
      const s = clippedSeconds(seg.startedAt, seg.endedAt, startOfDay(day.date), endOfDayExclusive(day.date), now);
      if (s > 0) {
        day.workedSeconds += s;
        worked += s;
        catSeconds.set(seg.categoryId, (catSeconds.get(seg.categoryId) ?? 0) + s);
      }
    }
  }

  const byCategory: CategoryTime[] = [...catSeconds.entries()]
    .map(([categoryId, seconds]) => {
      const cat = categoryId ? catById.get(categoryId) : undefined;
      return {
        categoryId,
        name: cat?.name ?? NO_CATEGORY.name,
        color: cat?.color ?? NO_CATEGORY.color,
        seconds,
      };
    })
    .sort((a, b) => b.seconds - a.seconds);

  const habitTasks = planned.filter((t) => t.isHabit);
  const habitsDone = habitTasks.filter((t) => t.status === 'completed').length;

  return {
    from,
    to,
    completedCount: completedTasks.length,
    pendingCount: pending.length,
    cancelledCount: active.length - planned.length,
    archivedCount: (input.archivedCount ?? 0) + (input.plannedTasks.length - active.length),
    completedTasks,
    pendingTasks: pending,
    plannedMinutes,
    workedSeconds: worked,
    byCategory,
    byDay,
    habits: {
      done: habitsDone,
      total: habitTasks.length,
      rate: habitTasks.length === 0 ? 0 : habitsDone / habitTasks.length,
    },
    goals: input.goals,
  };
}

function dedupe(tasks: Task[]): Task[] {
  const seen = new Set<string>();
  return tasks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}

/** Limites [from, to] do período que contém `date`. */
export function periodRange(period: ReportPeriod, date: DateKey, weekStartsOn: 0 | 1 = 1): { from: DateKey; to: DateKey } {
  const d = new Date(startOfDay(date));
  if (period === 'day') return { from: date, to: date };
  if (period === 'week') {
    const offset = (d.getDay() - weekStartsOn + 7) % 7;
    const from = addDays(date, -offset);
    return { from, to: addDays(from, 6) };
  }
  const from = `${date.slice(0, 7)}-01`;
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const to = `${date.slice(0, 7)}-${String(next.getDate()).padStart(2, '0')}`;
  return { from, to };
}
