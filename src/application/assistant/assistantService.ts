import { addDays, combine, toDateKey } from '@/core/dates';
import { DomainError, invalidState, notFound } from '@/core/errors';
import { runLocalPlanner, buildPlanningContext, type PlannerInput } from '@/domain/assistant/planner';
import { validateChanges, type ValidationContext } from '@/domain/assistant/validator';
import type { Repositories } from '@/domain/ports';
import type { AIProvider, SuggestionDraft } from '@/domain/providers';
import { OPEN_STATUSES } from '@/domain/tasks/taskRules';
import type { ProposedChange, Suggestion, Task } from '@/domain/types';

import { addHistory, nowIso, requireUser, type AppContext } from '../context';
import type { GoalService } from '../goals/goalService';
import type { TaskChangeListener } from '../tasks/taskService';

export interface GenerateResult {
  suggestions: Suggestion[];
  /** Fonte usada: só local, ou local + IA externa. */
  sources: ('local' | 'external_ai')[];
  /** Aviso amigável quando a IA externa falhou (o motor local seguiu funcionando). */
  notice: string | null;
  /** Rascunhos descartados pela validação determinística. */
  discarded: number;
}

const HORIZON_DAYS = 7;
const REJECT_COOLDOWN_MS = 7 * 86_400_000;
const EXTERNAL_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Assistente inteligente (spec §6.7).
 * - Motor local determinístico sempre disponível; IA externa é complemento opcional.
 * - Toda sugestão (local ou externa) é validada por regras determinísticas antes de ser exibida
 *   e novamente no momento de aplicar.
 * - Nada é alterado sem aprovação explícita (aceitar / editar e aceitar).
 */
export class AssistantService {
  private listener?: TaskChangeListener;

  constructor(
    private readonly ctx: AppContext,
    private readonly goals: GoalService,
    private readonly externalAI: AIProvider | null,
  ) {}

  setTaskListener(listener: TaskChangeListener) {
    this.listener = listener;
  }

  externalStatus() {
    return this.externalAI?.status() ?? { state: 'disabled' as const, reason: 'IA externa não configurada.' };
  }

  private async plannerInput(repos: Repositories): Promise<PlannerInput> {
    const user = await requireUser(repos);
    const now = this.ctx.clock.now();
    const today = toDateKey(now);
    const horizonEnd = addDays(today, HORIZON_DAYS - 1);

    const open = await repos.tasks.find({ userId: user.id, statuses: OPEN_STATUSES });
    const scheduled = await repos.tasks.find({ userId: user.id, plannedFrom: today, plannedTo: horizonEnd });
    const byId = new Map<string, Task>();
    for (const t of [...open, ...scheduled]) byId.set(t.id, t);

    // Histórico de estimativas: concluídas nos últimos 30 dias, com estimativa.
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    // Limite superior exclusivo: +1s para incluir o que foi concluído neste instante.
    const until = new Date(now.getTime() + 1000).toISOString();
    const done = (await repos.tasks.findCompletedBetween(user.id, since, until)).filter((t) => t.estimatedMinutes);
    const worked = await repos.sessions.closedWorkSecondsByTask(done.map((t) => t.id));

    const goals = (await this.goals.list())
      .filter((g) => g.goal.status === 'active')
      .map((g) => ({
        id: g.goal.id,
        title: g.goal.title,
        createdAt: g.goal.createdAt,
        lastActivityAt: g.lastActivityAt,
        percent: g.progress.percent,
      }));
    const categories = await repos.categories.listByUser(user.id, true);

    return {
      now,
      horizonDays: HORIZON_DAYS,
      user: { wakeTime: user.wakeTime, dayEndTime: user.dayEndTime, workDays: user.preferences.workDays },
      tasks: [...byId.values()],
      routineItems: await repos.routines.listActiveItems(user.id),
      estimateHistory: done
        .filter((t) => (worked.get(t.id) ?? 0) > 0)
        .map((t) => ({ taskId: t.id, categoryId: t.categoryId, estimatedMinutes: t.estimatedMinutes!, actualSeconds: worked.get(t.id)! })),
      goals,
      categoryNames: new Map(categories.map((c) => [c.id, c.name])),
    };
  }

  private validationContext(input: PlannerInput): ValidationContext {
    return {
      now: input.now,
      wakeTime: input.user.wakeTime,
      dayEndTime: input.user.dayEndTime,
      tasks: input.tasks,
      routineItems: input.routineItems,
    };
  }

  /** Gera novas sugestões e substitui as pendentes anteriores (que ficam como "expiradas" no histórico). */
  async generate(): Promise<GenerateResult> {
    const input = await this.plannerInput(this.ctx.uow.repos);
    const drafts: SuggestionDraft[] = runLocalPlanner(input);
    const sources: GenerateResult['sources'] = ['local'];
    let notice: string | null = null;

    if (this.externalAI && this.externalAI.status().state === 'available') {
      try {
        const external = await withTimeout(this.externalAI.suggest(buildPlanningContext(input)), EXTERNAL_TIMEOUT_MS);
        drafts.push(...external.map((d) => ({ ...d, source: 'external_ai' as const })));
        sources.push('external_ai');
      } catch (error) {
        this.ctx.logger.warn('IA externa indisponível; usando apenas o motor local', { error: String(error) });
        notice = 'A IA externa não respondeu agora. As sugestões abaixo vêm do assistente local.';
      }
    }

    // Validação determinística: descarta qualquer rascunho com mudanças inválidas.
    const vctx = this.validationContext(input);
    const knownIds = new Set(input.tasks.map((t) => t.id));
    const valid = drafts.filter(
      (d) => d.affectedTaskIds.every((id) => knownIds.has(id)) && validateChanges(d.proposedChanges, vctx).ok,
    );
    const discarded = drafts.length - valid.length;

    const suggestions = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const now = this.ctx.clock.now();
      const nowStr = now.toISOString();

      // Pendentes antigas expiram (o estado mudou); adiadas voltam quando o prazo passa.
      for (const s of await repos.suggestions.listByStatus(user.id, ['pending', 'snoozed'])) {
        if (s.status === 'pending' || (s.snoozedUntil && s.snoozedUntil <= nowStr)) {
          await repos.suggestions.update({ ...s, status: 'expired', decidedAt: nowStr });
        }
      }

      const created: Suggestion[] = [];
      const seen = new Set<string>();
      for (const d of valid) {
        if (seen.has(d.fingerprint)) continue;
        seen.add(d.fingerprint);
        const history = await repos.suggestions.findByFingerprint(user.id, d.fingerprint);
        const blocked = history.some(
          (h) =>
            (h.status === 'rejected' && h.decidedAt && now.getTime() - new Date(h.decidedAt).getTime() < REJECT_COOLDOWN_MS) ||
            (h.status === 'snoozed' && h.snoozedUntil && h.snoozedUntil > nowStr),
        );
        if (blocked) continue;
        const suggestion: Suggestion = {
          ...d,
          id: this.ctx.ids(),
          userId: user.id,
          status: 'pending',
          snoozedUntil: null,
          createdAt: nowStr,
          decidedAt: null,
          appliedAt: null,
        };
        await repos.suggestions.insert(suggestion);
        created.push(suggestion);
      }
      return created;
    });

    return { suggestions, sources, notice, discarded };
  }

  async listPending(): Promise<Suggestion[]> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    if (!user) return [];
    return this.ctx.uow.repos.suggestions.listByStatus(user.id, ['pending']);
  }

  async get(id: string): Promise<Suggestion> {
    const s = await this.ctx.uow.repos.suggestions.getById(id);
    if (!s) throw notFound('Sugestão', id);
    return s;
  }

  /** Revalida mudanças (eventualmente editadas pela usuária) contra o estado atual. */
  async validate(changes: ProposedChange[]) {
    const input = await this.plannerInput(this.ctx.uow.repos);
    const extra = await this.ctx.uow.repos.tasks.getByIds(changes.map((c) => c.taskId));
    const tasks = new Map(input.tasks.map((t) => [t.id, t]));
    for (const t of extra) tasks.set(t.id, t);
    return validateChanges(changes, { ...this.validationContext(input), tasks: [...tasks.values()] });
  }

  /**
   * Aceita a sugestão (opcionalmente com mudanças editadas) e aplica as alterações
   * em uma única transação, registrando cada uma no histórico da tarefa.
   */
  async accept(id: string, editedChanges?: ProposedChange[]): Promise<Suggestion> {
    const suggestion = await this.get(id);
    if (suggestion.status !== 'pending') throw invalidState('Esta sugestão não está mais pendente.');
    const changes = editedChanges ?? suggestion.proposedChanges;
    if (editedChanges) {
      const allowed = new Set(suggestion.affectedTaskIds);
      if (editedChanges.some((c) => !allowed.has(c.taskId))) {
        throw new DomainError('validation', 'A edição só pode alterar as tarefas desta sugestão.');
      }
    }
    const check = await this.validate(changes);
    if (!check.ok) {
      throw new DomainError('conflict', check.errors[0] ?? 'A sugestão não é mais válida.', { errors: check.errors });
    }

    const changedTasks: Task[] = [];
    const applied = await this.ctx.uow.run(async (repos) => {
      const now = nowIso(this.ctx);
      for (const change of changes) {
        const task = await repos.tasks.getById(change.taskId);
        if (!task) throw notFound('Tarefa', change.taskId);
        const updated: Task =
          change.kind === 'update_estimate'
            ? {
                ...task,
                estimatedMinutes: change.to.estimatedMinutes,
                scheduledEnd:
                  task.scheduledStart && change.to.estimatedMinutes
                    ? new Date(new Date(task.scheduledStart).getTime() + change.to.estimatedMinutes * 60_000).toISOString()
                    : task.scheduledEnd,
                updatedAt: now,
              }
            : {
                ...task,
                plannedDate: change.to.plannedDate,
                scheduledStart: change.to.start,
                scheduledEnd: change.to.end,
                updatedAt: now,
              };
        await repos.tasks.update(updated);
        await addHistory(this.ctx, repos, task.id, 'suggestion_applied', change.from, { ...change.to, suggestionId: id });
        changedTasks.push(updated);
      }
      const accepted: Suggestion = {
        ...suggestion,
        proposedChanges: changes,
        status: 'accepted',
        decidedAt: now,
        appliedAt: now,
      };
      await repos.suggestions.update(accepted);
      return accepted;
    });

    for (const t of changedTasks) {
      try {
        await this.listener?.taskChanged(t);
      } catch (error) {
        this.ctx.logger.warn('Falha ao atualizar avisos após sugestão', { error: String(error) });
      }
    }
    return applied;
  }

  async reject(id: string): Promise<Suggestion> {
    return this.ctx.uow.run(async (repos) => {
      const s = await repos.suggestions.getById(id);
      if (!s) throw notFound('Sugestão', id);
      if (s.status !== 'pending') throw invalidState('Esta sugestão não está mais pendente.');
      const updated: Suggestion = { ...s, status: 'rejected', decidedAt: nowIso(this.ctx) };
      await repos.suggestions.update(updated);
      return updated;
    });
  }

  /** Adia: some da lista até `until` (padrão: amanhã, no horário de acordar). */
  async snooze(id: string, until?: Date): Promise<Suggestion> {
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const s = await repos.suggestions.getById(id);
      if (!s) throw notFound('Sugestão', id);
      if (s.status !== 'pending') throw invalidState('Esta sugestão não está mais pendente.');
      const tomorrow = addDays(toDateKey(this.ctx.clock.now()), 1);
      const when = until ?? combine(tomorrow, user.wakeTime);
      const updated: Suggestion = { ...s, status: 'snoozed', snoozedUntil: when.toISOString(), decidedAt: nowIso(this.ctx) };
      await repos.suggestions.update(updated);
      return updated;
    });
  }
}
