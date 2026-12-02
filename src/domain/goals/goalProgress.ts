import type { GoalStep, GoalStepTaskLink, Task } from '../types';

export interface StepProgress {
  stepId: string;
  /** 0..1 */
  ratio: number;
  linkedTasks: number;
  completedLinkedTasks: number;
}

export interface GoalProgress {
  /** 0..100 (inteiro) */
  percent: number;
  totalSteps: number;
  completedSteps: number;
  linkedTasks: number;
  completedLinkedTasks: number;
  steps: StepProgress[];
}

/**
 * Progresso do objetivo (spec §6.8): considera etapas e tarefas vinculadas.
 * - Etapa concluída vale 100%.
 * - Etapa pendente com tarefas vinculadas vale a fração de tarefas concluídas
 *   (tarefas canceladas não contam).
 * - O objetivo é a média simples das etapas.
 * - Tarefas são vinculadas a etapas; um objetivo sem etapas tem 0%.
 */
export function computeGoalProgress(
  steps: GoalStep[],
  links: GoalStepTaskLink[],
  tasksById: Map<string, Pick<Task, 'id' | 'status'>>,
): GoalProgress {
  let linkedTotal = 0;
  let linkedDone = 0;

  const stepProgress: StepProgress[] = steps.map((step) => {
    const tasks = links
      .filter((l) => l.goalStepId === step.id)
      .map((l) => tasksById.get(l.taskId))
      .filter((t): t is Pick<Task, 'id' | 'status'> => !!t && t.status !== 'cancelled');
    const done = tasks.filter((t) => t.status === 'completed').length;
    linkedTotal += tasks.length;
    linkedDone += done;

    let ratio: number;
    if (step.status === 'completed') ratio = 1;
    else if (tasks.length > 0) ratio = done / tasks.length;
    else ratio = 0;

    return { stepId: step.id, ratio, linkedTasks: tasks.length, completedLinkedTasks: done };
  });

  const percent =
    stepProgress.length === 0
      ? 0
      : Math.round((stepProgress.reduce((sum, s) => sum + s.ratio, 0) / stepProgress.length) * 100);

  return {
    percent,
    totalSteps: steps.length,
    completedSteps: steps.filter((s) => s.status === 'completed').length,
    linkedTasks: linkedTotal,
    completedLinkedTasks: linkedDone,
    steps: stepProgress,
  };
}
