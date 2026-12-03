import { createTestApp } from '../support/fakes';

describe('Tarefas', () => {
  it('cria, reagenda preservando histórico e conclui sem apagar nada', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create({ title: 'Estudar', plannedDate: '2026-12-01', startTime: '10:00', estimatedMinutes: 60 });
    await services.tasks.reschedule(t.id, '2026-12-02', '15:00');
    await services.tasks.complete(t.id);

    const details = await services.tasks.getDetails(t.id);
    expect(details.task.status).toBe('completed');
    expect(details.task.plannedDate).toBe('2026-12-02');
    expect(details.history.map((h) => h.eventType)).toEqual(['created', 'rescheduled', 'completed']);
    const rescheduled = details.history[1]!;
    expect(JSON.parse(rescheduled.oldValue!).plannedDate).toBe('2026-12-01');
    expect(JSON.parse(rescheduled.newValue!).plannedDate).toBe('2026-12-02');
  });

  it('antes do fim do dia, a tarefa de ontem ainda aparece; depois é arquivada (nunca concluída ou apagada)', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Ligar para o banco', plannedDate: '2026-12-01' });
    // 02/12 às 00:30 local: o dia termina às 22:00 (perfil de teste), então 01/12 já acabou.
    clock.set('2026-12-02T03:30:00.000Z');
    await services.tasks.runMaintenance();
    const day = await services.tasks.listForDay('2026-12-02');
    expect(day.carriedOver).toEqual([]);
    const stored = await services.tasks.get(t.id);
    expect(stored?.status).toBe('pending'); // não vira concluída nem cancelada
    expect(stored?.archivedAt).not.toBeNull();
  });

  it('não conclui tarefas automaticamente', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'X', plannedDate: '2026-12-01', estimatedMinutes: 10 });
    await services.timer.start(t.id);
    clock.advanceMinutes(120);
    await services.dashboard.today();
    expect((await services.tasks.get(t.id))?.status).toBe('in_progress');
  });

  it('cria a próxima ocorrência de tarefa recorrente ao concluir', async () => {
    const { services } = await createTestApp();
    const habit = await services.tasks.create({
      title: 'Beber água',
      plannedDate: '2026-12-01',
      startTime: '08:00',
      estimatedMinutes: 5,
      isHabit: true,
      recurrence: { freq: 'daily', interval: 1 },
    });
    const { next } = await services.tasks.complete(habit.id);
    expect(next?.plannedDate).toBe('2026-12-02');
    expect(next?.seriesId).toBe(habit.id);
    expect(next?.scheduledStart).toBe('2026-12-02T11:00:00.000Z');
    // reabrir e concluir de novo não duplica a próxima ocorrência
    await services.tasks.reopen(habit.id);
    const again = await services.tasks.complete(habit.id);
    expect(again.next?.id).toBe(next?.id);
    const day2 = await services.tasks.listRange('2026-12-02', '2026-12-02');
    expect(day2.filter((t) => t.seriesId === habit.id)).toHaveLength(1);
  });

  it('valida categoria inexistente', async () => {
    const { services } = await createTestApp();
    await expect(services.tasks.create({ title: 'x', categoryId: 'nao-existe' })).rejects.toThrow(/Categoria/);
  });
});

describe('Rotina e agenda', () => {
  it('monta a agenda do dia com rotina, tarefas e conflitos', async () => {
    const { services } = await createTestApp();
    const routine = await services.routines.createRoutine({ name: 'Semana', recurrenceType: 'weekly' });
    await services.routines.addItem(routine.id, {
      title: 'Trabalho', kind: 'commitment', weekdays: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '12:00', isFixed: true,
    });
    await services.routines.addItem(routine.id, { title: 'Almoço', kind: 'meal', weekdays: null, startTime: '12:00', endTime: '13:00' });
    await services.tasks.create({ title: 'Reunião extra', plannedDate: '2026-12-01', startTime: '11:30', estimatedMinutes: 60 });
    await services.tasks.create({ title: 'Sem horário', plannedDate: '2026-12-01' });

    const agenda = await services.routines.agendaForDate('2026-12-01');
    expect(agenda.entries.map((e) => e.title)).toEqual(['Trabalho', 'Reunião extra', 'Almoço']);
    expect(agenda.conflicts).toEqual(
      expect.arrayContaining([
        { a: 'Trabalho', b: 'Reunião extra' },
        { a: 'Reunião extra', b: 'Almoço' },
      ]),
    );
    expect(agenda.unscheduled.map((t) => t.title)).toEqual(['Sem horário']);

    const week = await services.routines.agendaForWeek('2026-11-30');
    expect(week).toHaveLength(7);
    // sábado: só o almoço (diário)
    expect(week[5]!.entries.map((e) => e.title)).toEqual(['Almoço']);
  });

  it('valida horários da rotina', async () => {
    const { services } = await createTestApp();
    const r = await services.routines.createRoutine({ name: 'R', recurrenceType: 'daily' });
    await expect(
      services.routines.addItem(r.id, { title: 'x', weekdays: null, startTime: '10:00', endTime: '10:00' }),
    ).rejects.toThrow(/diferente do início/);
    // fim antes do início = termina no dia seguinte (válido)
    const [night] = await services.routines.addItem(r.id, { title: 'Plantão', weekdays: null, startTime: '22:00', endTime: '05:00' });
    expect(night!.endTime).toBe('29:00');
    await expect(
      services.routines.addItem(r.id, { title: 'y', weekdays: null, startTime: '22:00', endTime: '06:00' }),
    ).rejects.toThrow(/até 05:59/);
  });
});

describe('Objetivos', () => {
  it('cria etapas, vincula tarefas e calcula progresso com dados reais', async () => {
    const { services } = await createTestApp();
    const goal = await services.goals.create({ title: 'Aprender inglês', steps: ['Curso', 'Conversação'] });
    const details = await services.goals.get(goal.id);
    const [s1, s2] = details.steps;
    const task = await services.goals.createTaskForStep(s1!.id, { title: 'Aula 1', plannedDate: '2026-12-01' });
    await services.goals.createTaskForStep(s1!.id, { title: 'Aula 2' });
    await services.tasks.complete(task.id);

    let progress = (await services.goals.get(goal.id)).progress;
    expect(progress.percent).toBe(25); // etapa 1: 1/2, etapa 2: 0

    await services.goals.setStepCompleted(s2!.id, true);
    progress = (await services.goals.get(goal.id)).progress;
    expect(progress.percent).toBe(75);

    const list = await services.goals.list();
    expect(list[0]!.lastActivityAt).not.toBeNull();

    await services.goals.moveStep(s2!.id, -1);
    expect((await services.goals.get(goal.id)).steps.map((s) => s.title)).toEqual(['Conversação', 'Curso']);

    // excluir objetivo mantém as tarefas
    await services.goals.delete(goal.id);
    expect(await services.tasks.get(task.id)).not.toBeNull();
  });
});

describe('Relatórios', () => {
  it('gera relatório diário com tempo planejado x realizado', async () => {
    const { services, clock } = await createTestApp();
    const a = await services.tasks.create({ title: 'A', plannedDate: '2026-12-01', estimatedMinutes: 30 });
    await services.tasks.create({ title: 'B', plannedDate: '2026-12-01', estimatedMinutes: 15 });
    await services.timer.start(a.id);
    clock.advanceMinutes(40);
    await services.tasks.complete(a.id);

    const report = await services.reports.build('day', '2026-12-01');
    expect(report.plannedMinutes).toBe(45);
    expect(report.workedSeconds).toBe(2400);
    expect(report.completedCount).toBe(1);
    expect(report.pendingCount).toBe(1);

    const week = await services.reports.build('week', '2026-12-01');
    expect(week.from).toBe('2026-11-30');
    expect(week.byDay).toHaveLength(7);
  });

  it('salva a revisão diária', async () => {
    const { services } = await createTestApp();
    const review = await services.reviews.save('2026-12-01', { notes: 'Dia bom', moodRating: 4 });
    expect(review.moodRating).toBe(4);
    const again = await services.reviews.save('2026-12-01', { notes: 'Dia ótimo', moodRating: 5 });
    expect(again.id).toBe(review.id);
    await expect(services.reviews.save('2026-12-01', { moodRating: 9 })).rejects.toThrow(/1 a 5/);
  });
});

describe('Perfil', () => {
  it('onboarding cria categorias padrão e horários fixos', async () => {
    const { services } = await createTestApp({ onboard: false });
    expect(await services.profile.hasCompletedOnboarding()).toBe(false);
    await services.profile.completeOnboarding({
      name: 'Isa',
      wakeTime: '06:30',
      dayEndTime: '23:00',
      workDays: [1, 2, 3, 4, 5],
      fixedBlocks: [{ title: 'Faculdade', kind: 'commitment', startTime: '19:00', endTime: '22:00', weekdays: [1, 3] }],
    });
    expect(await services.profile.hasCompletedOnboarding()).toBe(true);
    const categories = await services.profile.listCategories();
    expect(categories.map((c) => c.name)).toContain('Espiritualidade');
    const routines = await services.routines.listRoutines();
    expect(routines[0]!.items).toHaveLength(2);
    expect(routines[0]!.items.every((i) => i.isFixed)).toBe(true);
    await expect(services.profile.completeOnboarding({ name: 'X', wakeTime: '06:00', dayEndTime: '22:00', workDays: [1] })).rejects.toThrow(/já foi criado/);
  });

  it('valida preferências do Pomodoro', async () => {
    const { services } = await createTestApp();
    const user = (await services.profile.getProfile())!;
    await expect(
      services.profile.updatePreferences({ pomodoro: { ...user.preferences.pomodoro, focusMinutes: 0 } }),
    ).rejects.toThrow(/Foco mínimo/);
    const updated = await services.profile.updatePreferences({ pomodoro: { ...user.preferences.pomodoro, focusMinutes: 50 } });
    expect(updated.preferences.pomodoro.focusMinutes).toBe(50);
  });
});
