import { addDays, toDateKey } from '@/core/dates';
import { DomainError } from '@/core/errors';

import type { AppContext } from '../context';
import type { GoalService } from '../goals/goalService';
import type { RoutineService } from '../routines/routineService';
import type { TaskService } from '../tasks/taskService';

/**
 * Dados de demonstração OPCIONAIS (spec §3.1), criados somente quando a usuária pede em
 * Configurações. Ficam identificados com "(exemplo)" para nunca se confundirem com dados reais.
 */
export class DemoDataService {
  constructor(
    private readonly ctx: AppContext,
    private readonly tasks: TaskService,
    private readonly routines: RoutineService,
    private readonly goals: GoalService,
  ) {}

  async create(): Promise<{ tasks: number }> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    if (!user) throw new DomainError('invalid_state', 'Crie seu perfil antes de adicionar exemplos.');
    const categories = await this.ctx.uow.repos.categories.listByUser(user.id);
    const cat = (name: string) => categories.find((c) => c.name === name)?.id ?? null;
    const today = toDateKey(this.ctx.clock.now());
    const tomorrow = addDays(today, 1);

    const routine = await this.routines.createRoutine({ name: 'Rotina de exemplo', recurrenceType: 'daily' });
    await this.routines.addItem(routine.id, { title: 'Almoço (exemplo)', kind: 'meal', weekdays: null, startTime: '12:00', endTime: '13:00', isFixed: true });

    const created = [
      await this.tasks.create({ title: 'Revisar planejamento da semana (exemplo)', categoryId: cat('Profissional'), priority: 'high', plannedDate: today, startTime: '14:00', estimatedMinutes: 45 }),
      await this.tasks.create({ title: 'Ler 20 páginas (exemplo)', categoryId: cat('Estudos'), plannedDate: today, estimatedMinutes: 30, isHabit: true, recurrence: { freq: 'daily', interval: 1 } }),
      await this.tasks.create({ title: 'Organizar gastos do mês (exemplo)', categoryId: cat('Financeira'), plannedDate: tomorrow, estimatedMinutes: 40 }),
      await this.tasks.create({ title: 'Caminhada leve (exemplo)', categoryId: cat('Saúde e bem-estar'), plannedDate: today, startTime: '18:30', estimatedMinutes: 30 }),
    ];

    const goal = await this.goals.create({
      title: 'Concluir um curso online (exemplo)',
      categoryId: cat('Estudos'),
      steps: ['Escolher o curso', 'Assistir aos módulos', 'Fazer o projeto final'],
    });
    const details = await this.goals.get(goal.id);
    const firstStep = details.steps[0];
    if (firstStep) await this.goals.linkTask(firstStep.id, created[1]!.id);

    return { tasks: created.length };
  }
}
