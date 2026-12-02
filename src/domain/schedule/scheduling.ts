import { combine, toDateKey, weekdayOf, type DateKey, type TimeOfDay } from '@/core/dates';

import { isOpen } from '../tasks/taskRules';
import type { Routine, RoutineItem, Task } from '../types';

/** Bloco ocupado na agenda de um dia. */
export interface TimeBlock {
  start: Date;
  end: Date;
  label: string;
  /** Fixo: não pode ser movido por sugestões. */
  fixed: boolean;
  source: 'routine' | 'task';
  refId: string;
}

export interface Slot {
  start: Date;
  end: Date;
}

/** Duração assumida para tarefas com horário e sem estimativa. */
export const DEFAULT_BLOCK_MINUTES = 30;

export function dayWindow(date: DateKey, wakeTime: TimeOfDay, dayEndTime: TimeOfDay): Slot {
  const start = combine(date, wakeTime);
  let end = combine(date, dayEndTime);
  // Encerramento depois da meia-noite (ex.: 00:30) estende até o dia seguinte.
  if (end <= start) end = new Date(end.getTime() + 24 * 3600_000);
  return { start, end };
}

export function routineAppliesOn(routine: Routine, item: RoutineItem, date: DateKey): boolean {
  if (!routine.active || !item.isActive) return false;
  if (routine.startDate && date < routine.startDate) return false;
  if (routine.endDate && date > routine.endDate) return false;
  return item.weekday === null || item.weekday === weekdayOf(date);
}

export function routineBlocksForDate(items: (RoutineItem & { routine: Routine })[], date: DateKey): TimeBlock[] {
  return items
    .filter((item) => routineAppliesOn(item.routine, item, date))
    .map((item) => ({
      start: combine(date, item.startTime),
      end: combine(date, item.endTime),
      label: item.title,
      fixed: item.isFixed,
      source: 'routine' as const,
      refId: item.id,
    }));
}

export function taskBlock(task: Task): TimeBlock | null {
  if (!task.scheduledStart) return null;
  const start = new Date(task.scheduledStart);
  const end = task.scheduledEnd
    ? new Date(task.scheduledEnd)
    : new Date(start.getTime() + (task.estimatedMinutes ?? DEFAULT_BLOCK_MINUTES) * 60_000);
  return { start, end, label: task.title, fixed: task.isFixed, source: 'task', refId: task.id };
}

/** Blocos de tarefas agendadas no dia (ignora canceladas). */
export function taskBlocksForDate(tasks: Task[], date: DateKey): TimeBlock[] {
  return tasks
    .filter((t) => t.status !== 'cancelled' && t.scheduledStart && toDateKey(new Date(t.scheduledStart)) === date)
    .map(taskBlock)
    .filter((b): b is TimeBlock => b !== null);
}

export const overlaps = (a: Slot, b: Slot) => a.start < b.end && b.start < a.end;

export interface Conflict {
  a: TimeBlock;
  b: TimeBlock;
}

/** Pares de blocos sobrepostos. */
export function findConflicts(blocks: TimeBlock[]): Conflict[] {
  const sorted = [...blocks].sort((x, y) => x.start.getTime() - y.start.getTime());
  const out: Conflict[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]!;
      const b = sorted[j]!;
      if (b.start >= a.end) break;
      if (overlaps(a, b)) out.push({ a, b });
    }
  }
  return out;
}

/** Arredonda para cima no próximo múltiplo de `minutes`. */
export function roundUp(date: Date, minutes = 15): Date {
  const ms = minutes * 60_000;
  return new Date(Math.ceil(date.getTime() / ms) * ms);
}

/**
 * Intervalos livres dentro da janela, descontando blocos ocupados.
 * `notBefore` corta o passado (horários livres nunca são inventados no passado).
 */
export function freeSlots(window: Slot, busy: Slot[], minMinutes = 15, notBefore?: Date): Slot[] {
  let cursor = window.start;
  if (notBefore && notBefore > cursor) cursor = roundUp(notBefore, 5);
  const sorted = busy
    .filter((b) => b.end > cursor && b.start < window.end)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const out: Slot[] = [];
  for (const block of sorted) {
    if (block.start > cursor) {
      const end = block.start < window.end ? block.start : window.end;
      if ((end.getTime() - cursor.getTime()) / 60_000 >= minMinutes) out.push({ start: cursor, end });
    }
    if (block.end > cursor) cursor = block.end;
    if (cursor >= window.end) break;
  }
  if (cursor < window.end && (window.end.getTime() - cursor.getTime()) / 60_000 >= minMinutes) {
    out.push({ start: cursor, end: window.end });
  }
  return out;
}

export function slotMinutes(slot: Slot): number {
  return Math.floor((slot.end.getTime() - slot.start.getTime()) / 60_000);
}

/** Primeiro intervalo livre que comporta `minutes`; devolve o trecho exato. */
export function findSlot(slots: Slot[], minutes: number): Slot | null {
  for (const slot of slots) {
    if (slotMinutes(slot) >= minutes) {
      const start = roundUp(slot.start, 5);
      const end = new Date(start.getTime() + minutes * 60_000);
      if (end <= slot.end) return { start, end };
    }
  }
  return null;
}

/** Minutos planejados de tarefas abertas no dia (estimativas). */
export function plannedLoadMinutes(tasks: Task[], date: DateKey): number {
  return tasks
    .filter((t) => isOpen(t) && t.plannedDate === date)
    .reduce((sum, t) => sum + (t.estimatedMinutes ?? DEFAULT_BLOCK_MINUTES), 0);
}

/** Minutos disponíveis no dia: janela menos blocos fixos da rotina (e o que já passou, se `now`). */
export function availableMinutes(window: Slot, fixedBlocks: Slot[], now?: Date): number {
  return freeSlots(window, fixedBlocks, 1, now).reduce((sum, s) => sum + slotMinutes(s), 0);
}
