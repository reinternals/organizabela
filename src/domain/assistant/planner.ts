import { addDays, formatShortDate, toDateKey, toTimeOfDay, weekdayOf, type DateKey } from '@/core/dates';

import type { PlanningContext, SuggestionDraft } from '../providers';
import {
  availableMinutes,
  DEFAULT_BLOCK_MINUTES,
  dayWindow,
  findConflicts,
  findSlot,
  freeSlots,
  plannedLoadMinutes,
  routineBlocksForDate,
  taskBlock,
  taskBlocksForDate,
  type Slot,
  type TimeBlock,
} from '../schedule/scheduling';
import { isOpen, overdueReason } from '../tasks/taskRules';
import { PRIORITY_WEIGHT, type Iso, type ProposedChange, type Routine, type RoutineItem, type Task } from '../types';

export interface EstimateSample {
  taskId: string;
  categoryId: string | null;
  estimatedMinutes: number;
  actualSeconds: number;
}

export interface GoalActivity {
  id: string;
  title: string;
  createdAt: Iso;
  lastActivityAt: Iso | null;
  percent: number;
}

export interface PlannerInput {
  now: Date;
  horizonDays: number;
  user: { wakeTime: string; dayEndTime: string; workDays: number[] };
  /** Tarefas abertas + tarefas agendadas no horizonte. */
  tasks: Task[];
  routineItems: (RoutineItem & { routine: Routine })[];
  /** Tarefas concluídas recentemente com estimativa e tempo registrado. */
  estimateHistory: EstimateSample[];
  goals: GoalActivity[];
  categoryNames?: Map<string, string>;
}

export const PLANNER_LIMITS = {
  maxChangesPerSuggestion: 5,
  underestimateRatio: 1.25,
  underestimateMinSamples: 3,
  goalIdleDays: 14,
  urgentDeadlineDays: 3,
};

const hhmm = (iso: string) => toTimeOfDay(new Date(iso));

function describeWhen(date: DateKey, today: DateKey, start: string | null): string {
  const day = date === today ? 'hoje' : date === addDays(today, 1) ? 'amanhã' : formatShortDate(date);
  return start ? `${day} às ${hhmm(start)}` : day;
}

function byPriorityThenDeadline(a: Task, b: Task): number {
  const p = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
  if (p !== 0) return p;
  return (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31');
}

/**
 * Motor local de planejamento (spec §6.7): determinístico, sem rede.
 * Gera rascunhos de sugestões; o serviço de aplicação ainda os valida antes de exibir.
 *
 * Princípios:
 * - Compromissos fixos (tarefas `isFixed` e itens de rotina) nunca são movidos.
 * - Horários propostos vêm SEMPRE de intervalos livres calculados (nunca inventados).
 * - Uma mesma tarefa aparece em no máximo uma sugestão por execução.
 * - Horários reservados por uma sugestão não são oferecidos a outra.
 */
export class LocalPlanner {
  private readonly today: DateKey;
  private readonly reservations: Map<DateKey, Slot[]> = new Map();
  private readonly used = new Set<string>();
  private readonly taskById: Map<string, Task>;

  constructor(private readonly input: PlannerInput) {
    this.today = toDateKey(input.now);
    this.taskById = new Map(input.tasks.map((t) => [t.id, t]));
  }

  run(): SuggestionDraft[] {
    const out: SuggestionDraft[] = [];
    const push = (s: SuggestionDraft | null) => {
      if (s) out.push(s);
    };
    push(this.conflicts());
    push(this.overdue());
    push(this.unplannedUrgent());
    for (const s of this.overload()) push(s);
    push(this.underestimated());
    for (const s of this.idleGoals()) push(s);
    return out;
  }

  // ---------------------------------------------------------- calendário

  private horizon(): DateKey[] {
    return Array.from({ length: this.input.horizonDays }, (_, i) => addDays(this.today, i));
  }

  private isWorkDay(date: DateKey): boolean {
    const days = this.input.user.workDays;
    return days.length === 0 || days.includes(weekdayOf(date));
  }

  private window(date: DateKey): Slot {
    return dayWindow(date, this.input.user.wakeTime, this.input.user.dayEndTime);
  }

  private routineBlocks(date: DateKey): TimeBlock[] {
    return routineBlocksForDate(this.input.routineItems, date);
  }

  /** Ocupado = rotina + tarefas agendadas abertas (exceto as que estão sendo movidas) + reservas. */
  private busy(date: DateKey, excluding: Set<string>): Slot[] {
    const tasks = this.input.tasks.filter((t) => isOpen(t) && !excluding.has(t.id));
    return [...this.routineBlocks(date), ...taskBlocksForDate(tasks, date), ...(this.reservations.get(date) ?? [])];
  }

  private notBefore(date: DateKey): Date | undefined {
    return date === this.today ? new Date(this.input.now.getTime() + 5 * 60_000) : undefined;
  }

  private reserve(date: DateKey, slot: Slot) {
    const list = this.reservations.get(date) ?? [];
    list.push(slot);
    this.reservations.set(date, list);
  }

  /** Procura um horário livre para a tarefa entre `fromDate` e o fim do horizonte. */
  private allocate(task: Task, fromDate: DateKey, excluding: Set<string>, avoidDate?: DateKey): { date: DateKey; slot: Slot } | null {
    const minutes = task.estimatedMinutes ?? DEFAULT_BLOCK_MINUTES;
    for (const date of this.horizon()) {
      if (date < fromDate || date === avoidDate) continue;
      if (task.deadline && date > task.deadline) break;
      if (!this.isWorkDay(date) && date !== this.today) continue;
      const slots = freeSlots(this.window(date), this.busy(date, excluding), 15, this.notBefore(date));
      const slot = findSlot(slots, minutes);
      if (slot) {
        this.reserve(date, slot);
        return { date, slot };
      }
    }
    return null;
  }

  private reschedule(task: Task, date: DateKey, slot: Slot): ProposedChange {
    return {
      taskId: task.id,
      kind: 'reschedule',
      from: {
        plannedDate: task.plannedDate,
        start: task.scheduledStart,
        end: task.scheduledEnd,
        estimatedMinutes: task.estimatedMinutes,
      },
      to: {
        plannedDate: date,
        start: slot.start.toISOString(),
        end: slot.end.toISOString(),
        estimatedMinutes: task.estimatedMinutes,
      },
    };
  }

  private fingerprint(type: string, ids: string[], extra = ''): string {
    return `${type}:${extra}:${[...ids].sort().join(',')}`;
  }

  private draft(partial: Omit<SuggestionDraft, 'source' | 'fingerprint'> & { fingerprintExtra?: string }): SuggestionDraft {
    const { fingerprintExtra, ...rest } = partial;
    return { ...rest, source: 'local', fingerprint: this.fingerprint(rest.type, rest.affectedTaskIds, fingerprintExtra) };
  }

  // ---------------------------------------------------------- regras

  /** Conflitos de horário envolvendo tarefas móveis, hoje e nos próximos dias. */
  private conflicts(): SuggestionDraft | null {
    const changes: ProposedChange[] = [];
    const notes: string[] = [];
    for (const date of this.horizon()) {
      const tasks = this.input.tasks.filter((t) => isOpen(t));
      const blocks = [...this.routineBlocks(date), ...taskBlocksForDate(tasks, date)];
      for (const { a, b } of findConflicts(blocks)) {
        if (changes.length >= PLANNER_LIMITS.maxChangesPerSuggestion) break;
        // Se um dos lados já foi movido, o conflito está resolvido.
        if ([a, b].some((x) => x.source === 'task' && this.used.has(x.refId))) continue;
        const movable = [a, b]
          .filter((x) => x.source === 'task' && !x.fixed && !this.used.has(x.refId))
          .map((x) => this.taskById.get(x.refId)!)
          .filter(Boolean)
          .sort((x, y) => PRIORITY_WEIGHT[x.priority] - PRIORITY_WEIGHT[y.priority]);
        const victim = movable[0];
        if (!victim) continue;
        const other = victim.id === a.refId ? b : a;
        const found = this.allocate(victim, date, new Set([victim.id]));
        if (!found) continue;
        this.used.add(victim.id);
        changes.push(this.reschedule(victim, found.date, found.slot));
        notes.push(`"${victim.title}" coincide com "${other.label}" (${describeWhen(date, this.today, victim.scheduledStart)}).`);
      }
    }
    if (changes.length === 0) return null;
    return this.draft({
      type: 'resolve_conflict',
      title: changes.length === 1 ? 'Resolver um conflito de horário' : `Resolver ${changes.length} conflitos de horário`,
      explanation: 'Encontrei atividades marcadas no mesmo horário. Proponho mover as tarefas flexíveis para horários livres.',
      reason: notes.join(' '),
      impact: 'Sua agenda fica sem sobreposições; compromissos fixos permanecem onde estão.',
      affectedTaskIds: changes.map((c) => c.taskId),
      proposedChanges: changes,
    });
  }

  /** Tarefas atrasadas: realocar em horários livres a partir de agora. */
  private overdue(): SuggestionDraft | null {
    const overdue = this.input.tasks
      .filter((t) => !this.used.has(t.id) && !t.isFixed && overdueReason(t, this.input.now) !== null)
      .sort(byPriorityThenDeadline)
      .slice(0, PLANNER_LIMITS.maxChangesPerSuggestion);
    if (overdue.length === 0) return null;

    const changes: ProposedChange[] = [];
    const unplaced: string[] = [];
    for (const task of overdue) {
      const found = this.allocate(task, this.today, new Set([task.id]));
      if (found) {
        this.used.add(task.id);
        changes.push(this.reschedule(task, found.date, found.slot));
      } else {
        unplaced.push(task.title);
      }
    }
    if (changes.length === 0) return null;
    const reason =
      `${overdue.length} tarefa(s) ficaram para trás, mas continuam disponíveis.` +
      (unplaced.length ? ` Não encontrei espaço nesta semana para: ${unplaced.join(', ')}.` : '');
    return this.draft({
      type: 'reschedule_overdue',
      title: changes.length === 1 ? 'Reagendar uma tarefa atrasada' : `Reagendar ${changes.length} tarefas atrasadas`,
      explanation: 'Sem pressa: encontrei horários livres para retomar o que ficou pendente, começando pelo mais importante.',
      reason,
      impact: 'As tarefas ganham um horário realista, sem apertar seus compromissos fixos.',
      affectedTaskIds: changes.map((c) => c.taskId),
      proposedChanges: changes,
    });
  }

  /** Tarefas importantes ou com prazo próximo sem dia planejado. */
  private unplannedUrgent(): SuggestionDraft | null {
    const limit = addDays(this.today, PLANNER_LIMITS.urgentDeadlineDays);
    const candidates = this.input.tasks
      .filter(
        (t) =>
          isOpen(t) &&
          !this.used.has(t.id) &&
          !t.isFixed &&
          !t.plannedDate &&
          (t.priority === 'urgent' || t.priority === 'high' || (t.deadline !== null && t.deadline <= limit)),
      )
      .sort(byPriorityThenDeadline)
      .slice(0, PLANNER_LIMITS.maxChangesPerSuggestion);
    const changes: ProposedChange[] = [];
    for (const task of candidates) {
      const found = this.allocate(task, this.today, new Set([task.id]));
      if (!found) continue;
      this.used.add(task.id);
      changes.push(this.reschedule(task, found.date, found.slot));
    }
    if (changes.length === 0) return null;
    return this.draft({
      type: 'schedule_unplanned',
      title: 'Reservar horário para tarefas importantes',
      explanation: 'Algumas tarefas importantes ainda não têm dia. Encontrei espaços livres para elas.',
      reason: 'Prioridade alta ou prazo final próximo, sem horário definido.',
      impact: 'Reduz o risco de perder prazos sem mexer no restante da agenda.',
      affectedTaskIds: changes.map((c) => c.taskId),
      proposedChanges: changes,
    });
  }

  /** Dias com mais trabalho planejado do que tempo disponível. */
  private overload(): SuggestionDraft[] {
    const out: SuggestionDraft[] = [];
    for (const date of this.horizon()) {
      const window = this.window(date);
      const fixed = this.routineBlocks(date);
      const fixedTasks = this.input.tasks
        .filter((t) => isOpen(t) && t.isFixed && t.plannedDate === date)
        .map(taskBlock)
        .filter((b): b is TimeBlock => b !== null);
      const available = availableMinutes(window, [...fixed, ...fixedTasks], this.notBefore(date));
      const flexible = this.input.tasks.filter((t) => isOpen(t) && t.plannedDate === date && !t.isFixed);
      const load = plannedLoadMinutes(flexible, date);
      if (load <= available) continue;

      let excess = load - available;
      const candidates = flexible
        .filter((t) => !this.used.has(t.id) && (!t.deadline || t.deadline > date))
        .sort((a, b) => PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]);
      const changes: ProposedChange[] = [];
      for (const task of candidates) {
        if (excess <= 0 || changes.length >= PLANNER_LIMITS.maxChangesPerSuggestion) break;
        const found = this.allocate(task, addDays(date, 1), new Set([task.id]), date);
        if (!found) continue;
        this.used.add(task.id);
        changes.push(this.reschedule(task, found.date, found.slot));
        excess -= task.estimatedMinutes ?? DEFAULT_BLOCK_MINUTES;
      }
      if (changes.length === 0) continue;
      const isToday = date === this.today;
      out.push(
        this.draft({
          type: isToday ? 'reduce_overload' : 'weekly_redistribution',
          title: isToday ? 'Aliviar o dia de hoje' : `Redistribuir ${formatShortDate(date)}`,
          explanation: `Há cerca de ${load} min planejados para ${describeWhen(date, this.today, null)}, mas só ${available} min livres. Proponho mover tarefas flexíveis e de menor prioridade.`,
          reason: `Excesso estimado de ${load - available} min.`,
          impact: 'Um dia mais realista, com tempo para descanso e imprevistos.',
          affectedTaskIds: changes.map((c) => c.taskId),
          proposedChanges: changes,
          fingerprintExtra: date,
        }),
      );
    }
    return out;
  }

  /** Estimativas sistematicamente baixas (por categoria). */
  private underestimated(): SuggestionDraft | null {
    const groups = new Map<string, number[]>();
    for (const s of this.input.estimateHistory) {
      if (s.estimatedMinutes <= 0 || s.actualSeconds <= 0) continue;
      const key = s.categoryId ?? '_';
      const list = groups.get(key) ?? [];
      list.push(s.actualSeconds / 60 / s.estimatedMinutes);
      groups.set(key, list);
    }
    const changes: ProposedChange[] = [];
    const reasons: string[] = [];
    for (const [key, ratios] of groups) {
      if (ratios.length < PLANNER_LIMITS.underestimateMinSamples) continue;
      const sorted = [...ratios].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      if (median < PLANNER_LIMITS.underestimateRatio) continue;
      const categoryId = key === '_' ? null : key;
      const name = categoryId ? (this.input.categoryNames?.get(categoryId) ?? 'esta categoria') : 'tarefas sem categoria';
      reasons.push(`Em ${name}, as tarefas levam em média ${Math.round(median * 100)}% do tempo estimado.`);
      const targets = this.input.tasks.filter(
        (t) => isOpen(t) && !t.isFixed && !this.used.has(t.id) && t.categoryId === categoryId && t.estimatedMinutes,
      );
      for (const task of targets) {
        if (changes.length >= PLANNER_LIMITS.maxChangesPerSuggestion) break;
        const proposed = Math.min(1440, Math.ceil(((task.estimatedMinutes ?? 0) * median) / 5) * 5);
        if (proposed <= (task.estimatedMinutes ?? 0)) continue;
        this.used.add(task.id);
        const state = {
          plannedDate: task.plannedDate,
          start: task.scheduledStart,
          end: task.scheduledEnd,
          estimatedMinutes: task.estimatedMinutes,
        };
        changes.push({ taskId: task.id, kind: 'update_estimate', from: state, to: { ...state, estimatedMinutes: proposed } });
      }
    }
    if (changes.length === 0) return null;
    return this.draft({
      type: 'adjust_estimate',
      title: 'Ajustar estimativas de tempo',
      explanation: 'Seu histórico mostra que algumas atividades costumam levar mais tempo do que o planejado.',
      reason: reasons.join(' '),
      impact: 'Planejamentos mais realistas e menos sensação de atraso.',
      affectedTaskIds: changes.map((c) => c.taskId),
      proposedChanges: changes,
    });
  }

  /** Objetivos ativos sem atividade recente (informativo, sem alterações automáticas). */
  private idleGoals(): SuggestionDraft[] {
    const idleSince = new Date(this.input.now.getTime() - PLANNER_LIMITS.goalIdleDays * 86_400_000).toISOString();
    return this.input.goals
      .filter((g) => g.percent < 100 && (g.lastActivityAt ?? g.createdAt) < idleSince)
      .slice(0, 3)
      .map((g) => ({
        type: 'goal_without_progress' as const,
        title: `Retomar "${g.title}"`,
        explanation: 'Este objetivo está sem avanço há algum tempo. Que tal planejar um pequeno próximo passo?',
        reason: `Nenhuma etapa ou tarefa vinculada avançou nos últimos ${PLANNER_LIMITS.goalIdleDays} dias.`,
        impact: 'Pequenos passos frequentes mantêm o objetivo vivo.',
        affectedTaskIds: [],
        proposedChanges: [],
        source: 'local' as const,
        fingerprint: `goal_without_progress:${g.id}`,
      }));
  }
}

export function runLocalPlanner(input: PlannerInput): SuggestionDraft[] {
  return new LocalPlanner(input).run();
}

/** Contexto mínimo e anonimizado para a IA externa (spec §9). */
export function buildPlanningContext(input: PlannerInput): PlanningContext {
  const today = toDateKey(input.now);
  const dates = Array.from({ length: input.horizonDays }, (_, i) => addDays(today, i));
  const openTasks = input.tasks.filter(isOpen).slice(0, 60);
  return {
    today,
    now: input.now.toISOString(),
    dayWindow: { wakeTime: input.user.wakeTime, dayEndTime: input.user.dayEndTime },
    tasks: openTasks.map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority,
      status: t.status,
      plannedDate: t.plannedDate,
      start: t.scheduledStart,
      end: t.scheduledEnd,
      estimatedMinutes: t.estimatedMinutes,
      deadline: t.deadline,
      isFixed: t.isFixed,
    })),
    busyBlocks: dates.flatMap((date) =>
      routineBlocksForDate(input.routineItems, date).map((b) => ({
        date,
        start: b.start.toISOString(),
        end: b.end.toISOString(),
        label: b.label,
        fixed: b.fixed,
      })),
    ),
    freeSlots: dates.flatMap((date) => {
      const window = dayWindow(date, input.user.wakeTime, input.user.dayEndTime);
      const busy = [
        ...routineBlocksForDate(input.routineItems, date),
        ...taskBlocksForDate(openTasks, date),
      ];
      return freeSlots(window, busy, 15, date === today ? input.now : undefined).map((s) => ({
        date,
        start: s.start.toISOString(),
        end: s.end.toISOString(),
      }));
    }),
  };
}
