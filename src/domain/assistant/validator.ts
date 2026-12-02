import { isDateKey, toDateKey, type TimeOfDay } from '@/core/dates';

import {
  dayWindow,
  overlaps,
  routineBlocksForDate,
  taskBlock,
  type Slot,
} from '../schedule/scheduling';
import { isOpen } from '../tasks/taskRules';
import type { ProposedChange, Routine, RoutineItem, Task } from '../types';

export interface ValidationContext {
  now: Date;
  wakeTime: TimeOfDay;
  dayEndTime: TimeOfDay;
  /** Todas as tarefas relevantes (as afetadas e as que ocupam os dias envolvidos). */
  tasks: Task[];
  routineItems: (RoutineItem & { routine: Routine })[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

/** Tolerância para "não está no passado" (a sugestão pode ter sido gerada há pouco). */
const PAST_TOLERANCE_MS = 60_000;

/**
 * Validação determinística (spec §6.7). Garante que nenhuma sugestão — local ou de IA —:
 * - altera tarefas inexistentes, fechadas ou FIXAS;
 * - agenda no passado ou fora da janela do dia da usuária;
 * - sobrepõe compromissos da rotina, outras tarefas agendadas ou outras mudanças do mesmo pacote;
 * - inventa horários (todo horário proposto precisa estar livre de fato).
 */
export function validateChanges(changes: ProposedChange[], ctx: ValidationContext): ValidationResult {
  const errors: string[] = [];
  const byId = new Map(ctx.tasks.map((t) => [t.id, t]));
  const moving = new Set(changes.map((c) => c.taskId));
  const accepted: Slot[] = [];
  const today = toDateKey(ctx.now);

  if (changes.length === 0) return { ok: true, errors };

  const seen = new Set<string>();
  for (const change of changes) {
    const task = byId.get(change.taskId);
    if (seen.has(change.taskId)) {
      errors.push('A mesma tarefa aparece mais de uma vez na sugestão.');
      continue;
    }
    seen.add(change.taskId);

    if (!task) {
      errors.push('A sugestão menciona uma tarefa que não existe mais.');
      continue;
    }
    if (!isOpen(task)) {
      errors.push(`"${task.title}" já foi concluída ou cancelada.`);
      continue;
    }
    if (task.isFixed) {
      errors.push(`"${task.title}" é um compromisso fixo e não pode ser alterado automaticamente.`);
      continue;
    }

    if (change.kind === 'update_estimate') {
      const minutes = change.to.estimatedMinutes;
      if (minutes === null || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
        errors.push(`Estimativa inválida para "${task.title}".`);
      }
      continue;
    }

    // reschedule
    const { plannedDate, start, end } = change.to;
    if (!plannedDate || !isDateKey(plannedDate)) {
      errors.push(`Dia inválido para "${task.title}".`);
      continue;
    }
    if (plannedDate < today) {
      errors.push(`"${task.title}" não pode ser movida para um dia que já passou.`);
      continue;
    }
    if (task.deadline && plannedDate > task.deadline) {
      errors.push(`"${task.title}" ficaria depois do prazo final.`);
      continue;
    }
    if ((start === null) !== (end === null)) {
      errors.push(`Horário incompleto para "${task.title}".`);
      continue;
    }
    if (start === null || end === null) continue; // só o dia muda; nada a sobrepor

    const s = new Date(start);
    const e = new Date(end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) {
      errors.push(`Horário inválido para "${task.title}".`);
      continue;
    }
    if (toDateKey(s) !== plannedDate) {
      errors.push(`O horário de "${task.title}" não corresponde ao dia proposto.`);
      continue;
    }
    if (s.getTime() < ctx.now.getTime() - PAST_TOLERANCE_MS) {
      errors.push(`"${task.title}" seria agendada em um horário que já passou.`);
      continue;
    }
    const window = dayWindow(plannedDate, ctx.wakeTime, ctx.dayEndTime);
    if (s < window.start || e > window.end) {
      errors.push(`"${task.title}" ficaria fora do seu horário de atividades.`);
      continue;
    }

    const slot = { start: s, end: e };
    const routineClash = routineBlocksForDate(ctx.routineItems, plannedDate).find((b) => overlaps(b, slot));
    if (routineClash) {
      errors.push(`"${task.title}" coincidiria com "${routineClash.label}" da sua rotina.`);
      continue;
    }
    const taskClash = ctx.tasks
      .filter((t) => !moving.has(t.id) && isOpen(t))
      .map((t) => ({ t, b: taskBlock(t) }))
      .find(({ b }) => b !== null && overlaps(b, slot));
    if (taskClash) {
      errors.push(`"${task.title}" coincidiria com "${taskClash.t.title}".`);
      continue;
    }
    if (accepted.some((a) => overlaps(a, slot))) {
      errors.push(`Duas mudanças desta sugestão ocupariam o mesmo horário.`);
      continue;
    }
    accepted.push(slot);
  }

  return { ok: errors.length === 0, errors };
}
