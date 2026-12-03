import { z } from 'zod';

import { isDateKey } from '@/core/dates';
import { notFound, validationError } from '@/core/errors';
import { computeGoalProgress, type GoalProgress } from '@/domain/goals/goalProgress';
import type { Repositories } from '@/domain/ports';
import type { OccurrencePosition } from '@/domain/tasks/recurrence';
import { matchesSearch } from '@/domain/tasks/search';
import type { TaskInput } from '@/domain/tasks/taskRules';
import { PRIORITIES, type Category, type Goal, type GoalStatus, type GoalStep, type Task } from '@/domain/types';

import { nowIso, requireUser, type AppContext } from '../context';
import type { TaskService } from '../tasks/taskService';

const dateKey = z.string().refine(isDateKey, 'Data inválida.');

export const goalSchema = z
  .object({
    title: z.string().trim().min(1, 'Informe o objetivo.').max(200),
    description: z.string().trim().max(2000).nullable().optional(),
    categoryId: z.string().nullable().optional(),
    priority: z.enum(PRIORITIES as [string, ...string[]]).default('medium'),
    startDate: dateKey.nullable().optional(),
    deadline: dateKey.nullable().optional(),
  })
  .refine((v) => !v.startDate || !v.deadline || v.deadline >= v.startDate, {
    message: 'O prazo precisa ser depois do início.',
    path: ['deadline'],
  });

export const stepSchema = z.object({
  title: z.string().trim().min(1, 'Informe a etapa.').max(200),
  description: z.string().trim().max(2000).nullable().optional(),
});

export type GoalInput = z.input<typeof goalSchema>;

export interface GoalSummary {
  goal: Goal;
  category: Category | null;
  progress: GoalProgress;
  lastActivityAt: string | null;
}

export interface GoalDetails extends GoalSummary {
  steps: (GoalStep & { tasks: Task[] })[];
  /** Posição "k/N" das tarefas recorrentes vinculadas (por id da tarefa). */
  occurrences: Record<string, OccurrencePosition>;
}

export interface LinkCandidate {
  task: Task;
  occurrence: OccurrencePosition | null;
}

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw validationError(issue?.message ?? 'Dados inválidos.', { field: issue?.path.join('.') });
  }
  return r.data;
}

/** Objetivos, etapas e vínculo com tarefas (spec §6.8). */
export class GoalService {
  constructor(
    private readonly ctx: AppContext,
    private readonly tasks: TaskService,
  ) {}

  private async summarize(repos: Repositories, goal: Goal): Promise<GoalDetails> {
    const [steps, links, category] = await Promise.all([
      repos.goals.listSteps(goal.id),
      repos.goals.listLinks(goal.id),
      goal.categoryId ? repos.categories.getById(goal.categoryId) : Promise.resolve(null),
    ]);
    const linkedTasks = await repos.tasks.getByIds([...new Set(links.map((l) => l.taskId))]);
    const byId = new Map(linkedTasks.map((t) => [t.id, t]));
    const progress = computeGoalProgress(steps, links, byId);

    // Última atividade: etapa concluída, tarefa vinculada concluída, ou tempo registrado nelas.
    const candidates: string[] = [];
    for (const s of steps) if (s.completedAt) candidates.push(s.completedAt);
    for (const t of linkedTasks) if (t.completedAt) candidates.push(t.completedAt);
    for (const t of linkedTasks) {
      const sessions = await repos.sessions.listByTask(t.id);
      for (const s of sessions) candidates.push(s.endedAt ?? s.updatedAt);
    }
    const lastActivityAt = candidates.length ? candidates.sort().at(-1)! : null;
    const occurrences = Object.fromEntries(await this.tasks.occurrencePositions(linkedTasks));

    return {
      goal,
      category,
      progress,
      lastActivityAt,
      occurrences,
      steps: steps.map((s) => ({
        ...s,
        tasks: links.filter((l) => l.goalStepId === s.id).map((l) => byId.get(l.taskId)).filter((t): t is Task => !!t),
      })),
    };
  }

  async list(): Promise<GoalSummary[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    const goals = await repos.goals.listByUser(user.id);
    const out: GoalSummary[] = [];
    for (const g of goals) {
      const { steps: _steps, occurrences: _occ, ...summary } = await this.summarize(repos, g);
      out.push(summary);
    }
    return out;
  }

  async get(id: string): Promise<GoalDetails> {
    const repos = this.ctx.uow.repos;
    const goal = await repos.goals.getById(id);
    if (!goal) throw notFound('Objetivo', id);
    return this.summarize(repos, goal);
  }

  async create(input: GoalInput & { steps?: string[] }): Promise<Goal> {
    const v = parse(goalSchema, input);
    const steps = (input.steps ?? []).map((t) => t.trim()).filter(Boolean);
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      if (v.categoryId && !(await repos.categories.getById(v.categoryId))) throw notFound('Categoria', v.categoryId);
      const now = nowIso(this.ctx);
      const goal: Goal = {
        id: this.ctx.ids(),
        userId: user.id,
        title: v.title,
        description: v.description || null,
        categoryId: v.categoryId ?? null,
        priority: v.priority as Goal['priority'],
        startDate: v.startDate ?? null,
        deadline: v.deadline ?? null,
        status: 'active',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await repos.goals.insert(goal);
      for (const [i, title] of steps.entries()) {
        const s = parse(stepSchema, { title });
        await repos.goals.insertStep({
          id: this.ctx.ids(), goalId: goal.id, title: s.title, description: null, orderIndex: i,
          status: 'pending', completedAt: null, createdAt: now, updatedAt: now,
        });
      }
      return goal;
    });
  }

  async update(id: string, input: GoalInput): Promise<Goal> {
    const v = parse(goalSchema, input);
    return this.ctx.uow.run(async (repos) => {
      const current = await repos.goals.getById(id);
      if (!current) throw notFound('Objetivo', id);
      const updated: Goal = {
        ...current,
        title: v.title,
        description: v.description || null,
        categoryId: v.categoryId ?? null,
        priority: v.priority as Goal['priority'],
        startDate: v.startDate ?? null,
        deadline: v.deadline ?? null,
        updatedAt: nowIso(this.ctx),
      };
      await repos.goals.update(updated);
      return updated;
    });
  }

  setStatus(id: string, status: GoalStatus): Promise<Goal> {
    return this.ctx.uow.run(async (repos) => {
      const current = await repos.goals.getById(id);
      if (!current) throw notFound('Objetivo', id);
      const now = nowIso(this.ctx);
      const updated: Goal = {
        ...current,
        status,
        completedAt: status === 'completed' ? (current.completedAt ?? now) : null,
        updatedAt: now,
      };
      await repos.goals.update(updated);
      return updated;
    });
  }

  delete(id: string): Promise<void> {
    return this.ctx.uow.run(async (repos) => {
      if (!(await repos.goals.getById(id))) throw notFound('Objetivo', id);
      await repos.goals.delete(id); // etapas e vínculos em cascata; as tarefas permanecem
    });
  }

  async addStep(goalId: string, input: { title: string; description?: string | null }): Promise<GoalStep> {
    const v = parse(stepSchema, input);
    return this.ctx.uow.run(async (repos) => {
      if (!(await repos.goals.getById(goalId))) throw notFound('Objetivo', goalId);
      const steps = await repos.goals.listSteps(goalId);
      const now = nowIso(this.ctx);
      const step: GoalStep = {
        id: this.ctx.ids(),
        goalId,
        title: v.title,
        description: v.description || null,
        orderIndex: steps.length === 0 ? 0 : Math.max(...steps.map((s) => s.orderIndex)) + 1,
        status: 'pending',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await repos.goals.insertStep(step);
      return step;
    });
  }

  async updateStep(stepId: string, input: { title: string; description?: string | null }): Promise<GoalStep> {
    const v = parse(stepSchema, input);
    return this.ctx.uow.run(async (repos) => {
      const step = await repos.goals.getStep(stepId);
      if (!step) throw notFound('Etapa', stepId);
      const updated = { ...step, title: v.title, description: v.description || null, updatedAt: nowIso(this.ctx) };
      await repos.goals.updateStep(updated);
      return updated;
    });
  }

  setStepCompleted(stepId: string, completed: boolean): Promise<GoalStep> {
    return this.ctx.uow.run(async (repos) => {
      const step = await repos.goals.getStep(stepId);
      if (!step) throw notFound('Etapa', stepId);
      const now = nowIso(this.ctx);
      const updated: GoalStep = {
        ...step,
        status: completed ? 'completed' : 'pending',
        completedAt: completed ? (step.completedAt ?? now) : null,
        updatedAt: now,
      };
      await repos.goals.updateStep(updated);
      return updated;
    });
  }

  /** Move a etapa uma posição para cima (-1) ou para baixo (+1). */
  moveStep(stepId: string, direction: -1 | 1): Promise<void> {
    return this.ctx.uow.run(async (repos) => {
      const step = await repos.goals.getStep(stepId);
      if (!step) throw notFound('Etapa', stepId);
      const steps = await repos.goals.listSteps(step.goalId);
      const index = steps.findIndex((s) => s.id === stepId);
      const target = steps[index + direction];
      if (!target) return;
      const now = nowIso(this.ctx);
      const ordered = [...steps];
      ordered[index] = target;
      ordered[index + direction] = step;
      for (const [i, s] of ordered.entries()) {
        if (s.orderIndex !== i) await repos.goals.updateStep({ ...s, orderIndex: i, updatedAt: now });
      }
    });
  }

  deleteStep(stepId: string): Promise<void> {
    return this.ctx.uow.run(async (repos) => {
      if (!(await repos.goals.getStep(stepId))) throw notFound('Etapa', stepId);
      await repos.goals.deleteStep(stepId);
    });
  }

  /** Vincula sem duplicar: a mesma tarefa não entra duas vezes no mesmo objetivo. */
  linkTask(stepId: string, taskId: string): Promise<void> {
    return this.ctx.uow.run(async (repos) => {
      const step = await repos.goals.getStep(stepId);
      if (!step) throw notFound('Etapa', stepId);
      if (!(await repos.tasks.getById(taskId))) throw notFound('Tarefa', taskId);
      const links = await repos.goals.listLinks(step.goalId);
      if (links.some((l) => l.taskId === taskId)) return;
      await repos.goals.linkTask({ goalStepId: stepId, taskId }, nowIso(this.ctx));
    });
  }

  /**
   * Tarefas que podem ser vinculadas a uma etapa: TODAS as tarefas da usuária que não estão
   * canceladas nem arquivadas e ainda não estão vinculadas a este objetivo (evita duplicar
   * o progresso). Sem limite de quantidade, de qualquer data ou categoria.
   * A busca ignora maiúsculas/minúsculas e acentos.
   */
  async listLinkCandidates(goalId: string, query = ''): Promise<LinkCandidate[]> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return [];
    const linked = new Set((await repos.goals.listLinks(goalId)).map((l) => l.taskId));
    const all = await repos.tasks.find({ userId: user.id });
    const eligible = all.filter((t) => t.status !== 'cancelled' && !linked.has(t.id) && matchesSearch(t.title, query));
    // Abertas primeiro (pela data), depois as concluídas.
    eligible.sort((a, b) => {
      const ca = a.status === 'completed' ? 1 : 0;
      const cb = b.status === 'completed' ? 1 : 0;
      if (ca !== cb) return ca - cb;
      const da = a.plannedDate ?? '';
      const db = b.plannedDate ?? '';
      if (da !== db) return da < db ? -1 : 1;
      return a.title.localeCompare(b.title, 'pt-BR');
    });
    const positions = await this.tasks.occurrencePositions(eligible);
    return eligible.map((task) => ({ task, occurrence: positions.get(task.id) ?? null }));
  }

  unlinkTask(stepId: string, taskId: string): Promise<void> {
    return this.ctx.uow.run((repos) => repos.goals.unlinkTask({ goalStepId: stepId, taskId }));
  }

  /** Cria uma tarefa já vinculada à etapa. */
  async createTaskForStep(stepId: string, input: TaskInput): Promise<Task> {
    const step = await this.ctx.uow.repos.goals.getStep(stepId);
    if (!step) throw notFound('Etapa', stepId);
    const task = await this.tasks.create(input);
    await this.linkTask(stepId, task.id);
    return task;
  }
}
