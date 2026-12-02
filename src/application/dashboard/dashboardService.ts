import { endOfDayExclusive, startOfDay, toDateKey } from '@/core/dates';
import { clippedSeconds } from '@/domain/timer/timeMath';
import type { Suggestion, Task, User } from '@/domain/types';

import type { AssistantService } from '../assistant/assistantService';
import type { AgendaEntry, RoutineService } from '../routines/routineService';
import type { TaskService } from '../tasks/taskService';
import type { ActiveTimer, TimerService } from '../timer/timerService';
import type { AppContext } from '../context';

export interface DashboardData {
  user: User;
  date: string;
  greeting: string;
  progress: { done: number; total: number; percent: number };
  completedToday: Task[];
  pendingToday: Task[];
  carriedOver: Task[];
  upcoming: AgendaEntry[];
  activeTimer: ActiveTimer | null;
  workedTodaySeconds: number;
  suggestions: Suggestion[];
}

export function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Resumo do dia para a tela Início (spec §6.2). */
export class DashboardService {
  constructor(
    private readonly ctx: AppContext,
    private readonly tasks: TaskService,
    private readonly routines: RoutineService,
    private readonly timer: TimerService,
    private readonly assistant: AssistantService,
  ) {}

  async today(): Promise<DashboardData | null> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return null;
    const now = this.ctx.clock.now();
    const date = toDateKey(now);

    const [day, agenda, activeTimer, suggestions] = await Promise.all([
      this.tasks.listForDay(date),
      this.routines.agendaForDate(date),
      this.timer.getActive(),
      user.preferences.showAssistantOnDashboard ? this.assistant.listPending() : Promise.resolve([]),
    ]);

    // Concluídas hoje = concluídas com completed_at hoje (inclusive as que eram de outros dias).
    const completedToday = await repos.tasks.findCompletedBetween(
      user.id,
      startOfDay(date).toISOString(),
      endOfDayExclusive(date).toISOString(),
    );
    const pendingToday = day.planned.filter((t) => t.status !== 'completed');
    const total = completedToday.length + pendingToday.length + day.carriedOver.length;

    const segments = await repos.sessions.listWorkSegmentsBetween(
      user.id,
      startOfDay(date).toISOString(),
      endOfDayExclusive(date).toISOString(),
    );
    const worked = segments.reduce(
      (sum, s) => sum + clippedSeconds(s.startedAt, s.endedAt, startOfDay(date), endOfDayExclusive(date), now),
      0,
    );

    return {
      user,
      date,
      greeting: greetingFor(now),
      progress: { done: completedToday.length, total, percent: total === 0 ? 0 : Math.round((completedToday.length / total) * 100) },
      completedToday,
      pendingToday,
      carriedOver: day.carriedOver,
      upcoming: agenda.entries.filter((e) => e.end > now && !(e.task && e.task.status === 'completed')).slice(0, 3),
      activeTimer,
      workedTodaySeconds: worked,
      suggestions: suggestions.slice(0, 2),
    };
  }
}
