import { endOfDayExclusive, startOfDay, toDateKey, type DateKey } from '@/core/dates';
import { notFound, validationError } from '@/core/errors';
import { buildReport, periodRange, type Report, type ReportPeriod } from '@/domain/reports/reports';
import { OPEN_STATUSES } from '@/domain/tasks/taskRules';
import type { DailyReview } from '@/domain/types';

import type { GoalService } from '../goals/goalService';
import type { OccurrenceProvider } from '../tasks/taskService';
import { nowIso, requireUser, type AppContext } from '../context';

/** Relatórios diário, semanal e mensal (spec §6.9) — somente dados locais. */
export class ReportService {
  constructor(
    private readonly ctx: AppContext,
    private readonly goals: GoalService,
    private readonly occurrences?: OccurrenceProvider,
  ) {}

  async build(period: ReportPeriod, date: DateKey = toDateKey(this.ctx.clock.now())): Promise<Report & { period: ReportPeriod }> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) throw notFound('Perfil', 'current');
    const { from, to } = periodRange(period, date, user.preferences.weekStartsOn);
    await this.occurrences?.ensureOccurrencesThrough(to);
    const fromIso = startOfDay(from).toISOString();
    const toIso = endOfDayExclusive(to).toISOString();

    const [plannedTasks, archivedTasks, completedTasks, segments, categories, goals] = await Promise.all([
      repos.tasks.find({ userId: user.id, plannedFrom: from, plannedTo: to }),
      repos.tasks.find({ userId: user.id, plannedFrom: from, plannedTo: to, archived: 'only' }),
      repos.tasks.findCompletedBetween(user.id, fromIso, toIso),
      repos.sessions.listWorkSegmentsBetween(user.id, fromIso, toIso),
      repos.categories.listByUser(user.id, true),
      this.goals.list(),
    ]);

    const report = buildReport({
      from,
      to,
      now: this.ctx.clock.now(),
      plannedTasks,
      archivedCount: archivedTasks.length,
      completedTasks,
      segments,
      categories,
      goals: goals
        .filter((g) => g.goal.status === 'active' || g.goal.status === 'completed')
        .map((g) => ({ id: g.goal.id, title: g.goal.title, percent: g.progress.percent })),
    });
    return { ...report, period };
  }
}

/** Revisão diária (tabela daily_reviews): fechamento do dia com notas e humor. */
export class DailyReviewService {
  constructor(private readonly ctx: AppContext) {}

  async get(date: DateKey): Promise<DailyReview | null> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    if (!user) return null;
    return this.ctx.uow.repos.dailyReviews.getByDate(user.id, date);
  }

  save(date: DateKey, input: { notes?: string | null; moodRating?: number | null }): Promise<DailyReview> {
    if (input.moodRating !== undefined && input.moodRating !== null && (input.moodRating < 1 || input.moodRating > 5)) {
      return Promise.reject(validationError('O humor vai de 1 a 5.'));
    }
    if (input.notes && input.notes.length > 4000) return Promise.reject(validationError('Anotação muito longa.'));
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const from = startOfDay(date).toISOString();
      const to = endOfDayExclusive(date).toISOString();
      const completed = await repos.tasks.findCompletedBetween(user.id, from, to);
      const pending = await repos.tasks.find({ userId: user.id, statuses: OPEN_STATUSES, plannedFrom: date, plannedTo: date });
      const existing = await repos.dailyReviews.getByDate(user.id, date);
      const now = nowIso(this.ctx);
      const review: DailyReview = {
        id: existing?.id ?? this.ctx.ids(),
        userId: user.id,
        reviewDate: date,
        completedTasks: completed.length,
        pendingTasks: pending.length,
        notes: input.notes?.trim() || null,
        moodRating: input.moodRating ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await repos.dailyReviews.upsert(review);
      return review;
    });
  }

  async listBetween(from: DateKey, to: DateKey): Promise<DailyReview[]> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    if (!user) return [];
    return this.ctx.uow.repos.dailyReviews.listBetween(user.id, from, to);
  }
}
