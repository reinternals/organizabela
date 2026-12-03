import { addDays, diffDays, endOfMonth, parseDateKey, startOfWeek, toDateKey, weekdayOf, type DateKey } from '@/core/dates';

import type { RecurrenceRule, RecurrenceSlot } from '../types';

const MAX_SEARCH_DAYS = 3 * 366;

function monthsBetween(a: DateKey, b: DateKey): number {
  const da = parseDateKey(a);
  const db = parseDateKey(b);
  return (db.getFullYear() - da.getFullYear()) * 12 + (db.getMonth() - da.getMonth());
}

/** Dia do mês em que a regra mensal cai, ajustado para meses mais curtos. */
function monthlyDayFor(anchor: DateKey, month: DateKey): DateKey {
  const anchorDay = parseDateKey(anchor).getDate();
  const last = parseDateKey(endOfMonth(month)).getDate();
  const d = parseDateKey(month);
  d.setDate(Math.min(anchorDay, last));
  return toDateKey(d);
}

/** A regra, ancorada no dia `anchor`, ocorre no dia `date`? */
export function occursOn(rule: RecurrenceRule, anchor: DateKey, date: DateKey): boolean {
  if (date < anchor) return false;
  if (rule.until && date > rule.until) return false;
  const interval = Math.max(1, Math.floor(rule.interval || 1));

  switch (rule.freq) {
    case 'daily':
      return diffDays(anchor, date) % interval === 0;
    case 'weekly': {
      const weekdays = rule.slots && rule.slots.length > 0
        ? rule.slots.map((s) => s.weekday)
        : rule.byWeekday && rule.byWeekday.length > 0 ? rule.byWeekday : [weekdayOf(anchor)];
      if (!weekdays.includes(weekdayOf(date))) return false;
      const weeks = Math.round(diffDays(startOfWeek(anchor, 0), startOfWeek(date, 0)) / 7);
      return weeks % interval === 0;
    }
    case 'monthly': {
      const months = monthsBetween(anchor, date);
      if (months % interval !== 0) return false;
      return monthlyDayFor(anchor, date) === date;
    }
    default:
      return false;
  }
}

/** Primeira ocorrência estritamente depois de `after`. `null` se a regra terminou. */
export function nextOccurrence(rule: RecurrenceRule, anchor: DateKey, after: DateKey): DateKey | null {
  let candidate = addDays(after < anchor ? addDays(anchor, -1) : after, 1);
  for (let i = 0; i < MAX_SEARCH_DAYS; i++) {
    if (rule.until && candidate > rule.until) return null;
    if (occursOn(rule, anchor, candidate)) return candidate;
    candidate = addDays(candidate, 1);
  }
  return null;
}

/** Todas as ocorrências no intervalo [from, to]. */
export function occurrencesBetween(rule: RecurrenceRule, anchor: DateKey, from: DateKey, to: DateKey): DateKey[] {
  const out: DateKey[] = [];
  for (let d = from < anchor ? anchor : from; d <= to; d = addDays(d, 1)) {
    if (occursOn(rule, anchor, d)) out.push(d);
  }
  return out;
}

/**
 * Horários da série em um dia que ela ocorre, em ordem. Sem `slots`, um único horário
 * (`null` = horário da própria tarefa).
 */
export function slotsOn(rule: RecurrenceRule, date: DateKey): (RecurrenceSlot | null)[] {
  if (!rule.slots || rule.slots.length === 0) return [null];
  const wd = weekdayOf(date);
  return rule.slots.filter((s) => s.weekday === wd).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

/** Quantidade de ocorrências (dias × horários do dia) no intervalo [from, to]. */
export function countOccurrences(rule: RecurrenceRule, anchor: DateKey, from: DateKey, to: DateKey): number {
  let n = 0;
  for (let d = from < anchor ? anchor : from; d <= to; d = addDays(d, 1)) if (occursOn(rule, anchor, d)) n += slotsOn(rule, d).length;
  return n;
}

export interface OccurrencePosition {
  index: number;
  /** null quando a série não tem fim definido. */
  total: number | null;
}

/**
 * Posição "k/N" de uma ocorrência. `index` vem do registro (persistido na geração);
 * o total soma as ocorrências que a regra ainda prevê depois desta até `until`.
 */
export function occurrencePosition(
  task: {
    recurrence: RecurrenceRule | null;
    occurrenceDate: DateKey | null;
    occurrenceIndex: number | null;
    occurrenceSlot?: string | null;
    seriesId: string | null;
  },
  anchor: DateKey | null,
): OccurrencePosition | null {
  if (!task.seriesId || !task.recurrence || !task.occurrenceDate || !task.occurrenceIndex) return null;
  if (!task.recurrence.until) return { index: task.occurrenceIndex, total: null };
  // Horários posteriores no mesmo dia + ocorrências dos dias seguintes até o fim da série.
  const sameDayLater = task.occurrenceSlot
    ? slotsOn(task.recurrence, task.occurrenceDate).filter((s) => s && s.start > task.occurrenceSlot!).length
    : 0;
  const remaining = countOccurrences(task.recurrence, anchor ?? task.occurrenceDate, addDays(task.occurrenceDate, 1), task.recurrence.until);
  return { index: task.occurrenceIndex, total: task.occurrenceIndex + sameDayLater + remaining };
}

export function formatOccurrence(p: OccurrencePosition | null): string | null {
  if (!p) return null;
  return p.total ? `${p.index}/${p.total}` : `nº ${p.index}`;
}

const WEEKDAY_NAMES =['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function describeRecurrence(rule: RecurrenceRule | null): string {
  if (!rule) return 'Não se repete';
  const n = Math.max(1, rule.interval);
  let text: string;
  switch (rule.freq) {
    case 'daily':
      text = n === 1 ? 'Todos os dias' : `A cada ${n} dias`;
      break;
    case 'weekly': {
      const days = rule.slots && rule.slots.length > 0
        ? [...rule.slots]
            .sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7) || (a.start < b.start ? -1 : 1))
            .map((s) => `${WEEKDAY_NAMES[s.weekday]} ${s.start}`)
            .join(', ')
        : (rule.byWeekday ?? []).slice().sort().map((d) => WEEKDAY_NAMES[d]).join(', ');
      text = (n === 1 ? 'Toda semana' : `A cada ${n} semanas`) + (days ? ` (${days})` : '');
      break;
    }
    case 'monthly':
      text = n === 1 ? 'Todo mês' : `A cada ${n} meses`;
      break;
  }
  return rule.until ? `${text} até ${rule.until.split('-').reverse().join('/')}` : text;
}
