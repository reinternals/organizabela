/**
 * Utilitários de data no fuso local do aparelho.
 * - DateKey: 'YYYY-MM-DD' (dia civil local)
 * - TimeOfDay: 'HH:mm'
 * - Instantes são persistidos como ISO-8601 UTC (Date#toISOString).
 */
export type DateKey = string;
export type TimeOfDay = string;

const DATE_KEY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const pad = (n: number) => String(n).padStart(2, '0');

export function isDateKey(value: string): boolean {
  if (!DATE_KEY.test(value)) return false;
  return toDateKey(parseDateKey(value)) === value;
}

export function isTimeOfDay(value: string): boolean {
  return TIME.test(value);
}

/**
 * Fim de uma atividade que pode passar da meia-noite. Se o fim não for depois do início
 * (ex.: 22:30 → 00:30), ele é guardado como "24:30" (= 00:30 do dia seguinte), formato que
 * `combine` já interpreta corretamente. Fins já estendidos ("24:30") são mantidos.
 */
export function extendEndTime(start: TimeOfDay, end: TimeOfDay): TimeOfDay {
  if (end > start) return end;
  const [h, m] = end.split(':').map(Number);
  return `${pad((h ?? 0) + 24)}:${pad(m ?? 0)}`;
}

/** Horário de exibição (24:30 → 00:30). */
export function displayTime(time: TimeOfDay): TimeOfDay {
  const [h, m] = time.split(':').map(Number);
  return `${pad((h ?? 0) % 24)}:${pad(m ?? 0)}`;
}

/** A atividade termina no dia seguinte? */
export function endsNextDay(time: TimeOfDay): boolean {
  return Number(time.slice(0, 2)) >= 24;
}

export function toDateKey(date: Date): DateKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateKey(key: DateKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function addDays(key: DateKey, days: number): DateKey {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

/** 0 = domingo ... 6 = sábado */
export function weekdayOf(key: DateKey): number {
  return parseDateKey(key).getDay();
}

export function diffDays(from: DateKey, to: DateKey): number {
  const a = parseDateKey(from);
  const b = parseDateKey(to);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function timeToMinutes(time: TimeOfDay): number {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function minutesToTime(minutes: number): TimeOfDay {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

/** Combina um dia local e um horário local em um instante. */
export function combine(key: DateKey, time: TimeOfDay): Date {
  const d = parseDateKey(key);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d;
}

/** Instante a partir de um dia local + minutos desde a meia-noite. */
export function atMinutes(key: DateKey, minutes: number): Date {
  const d = parseDateKey(key);
  d.setHours(0, minutes, 0, 0);
  return d;
}

export function toTimeOfDay(date: Date): TimeOfDay {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Minutos desde a meia-noite local. */
export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function startOfWeek(key: DateKey, weekStartsOn = 1): DateKey {
  const offset = (weekdayOf(key) - weekStartsOn + 7) % 7;
  return addDays(key, -offset);
}

export function startOfMonth(key: DateKey): DateKey {
  return `${key.slice(0, 7)}-01`;
}

export function endOfMonth(key: DateKey): DateKey {
  const d = parseDateKey(startOfMonth(key));
  d.setMonth(d.getMonth() + 1);
  d.setDate(0);
  return toDateKey(d);
}

/** Início do dia local (00:00) como instante. */
export function startOfDay(key: DateKey): Date {
  return parseDateKey(key);
}

/** Início do dia seguinte (limite exclusivo). */
export function endOfDayExclusive(key: DateKey): Date {
  return parseDateKey(addDays(key, 1));
}

export function rangeOfDays(from: DateKey, to: DateKey): DateKey[] {
  const out: DateKey[] = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

/** Segundos inteiros entre dois instantes; nunca negativo (protege contra relógio ajustado para trás). */
export function secondsBetween(start: Date | string, end: Date | string): number {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Math.max(0, Math.floor(ms / 1000));
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export const weekdayName = (wd: number) => WEEKDAYS[wd] ?? '';
export const weekdayShort = (wd: number) => WEEKDAYS_SHORT[wd] ?? '';
export const monthName = (m: number) => MONTHS[m] ?? '';

/** "segunda, 1 de dezembro" */
export function formatLongDate(key: DateKey): string {
  const d = parseDateKey(key);
  return `${weekdayName(d.getDay())}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

/** "01/12" */
export function formatShortDate(key: DateKey): string {
  const d = parseDateKey(key);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

/** 3725 -> "1h 02min"; 125 -> "2min" */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${pad(m)}min`;
  return `${m}min`;
}

/** 3725 -> "01:02:05"; 125 -> "02:05" */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
