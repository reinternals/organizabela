import { addDays, diffDays, endOfMonth, parseDateKey, startOfWeek, toDateKey, weekdayOf, type DateKey } from '@/core/dates';

import type { RecurrenceRule } from '../types';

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
      const weekdays = rule.byWeekday && rule.byWeekday.length > 0 ? rule.byWeekday : [weekdayOf(anchor)];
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

const WEEKDAY_NAMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function describeRecurrence(rule: RecurrenceRule | null): string {
  if (!rule) return 'Não se repete';
  const n = Math.max(1, rule.interval);
  let text: string;
  switch (rule.freq) {
    case 'daily':
      text = n === 1 ? 'Todos os dias' : `A cada ${n} dias`;
      break;
    case 'weekly': {
      const days = (rule.byWeekday ?? []).slice().sort().map((d) => WEEKDAY_NAMES[d]).join(', ');
      text = (n === 1 ? 'Toda semana' : `A cada ${n} semanas`) + (days ? ` (${days})` : '');
      break;
    }
    case 'monthly':
      text = n === 1 ? 'Todo mês' : `A cada ${n} meses`;
      break;
  }
  return rule.until ? `${text} até ${rule.until.split('-').reverse().join('/')}` : text;
}
