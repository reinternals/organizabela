import { validateChanges } from '@/domain/assistant/validator';

import { createTestApp, FakeAIProvider } from '../support/fakes';

// Terça, 01/12/2026, 09:00 local. Janela do dia: 07:00–22:00; dias úteis seg–sex.

describe('Assistente local', () => {
  it('sugere reagendar tarefas atrasadas em horários realmente livres', async () => {
    const { services, clock } = await createTestApp();
    const late = await services.tasks.create({ title: 'Relatório', plannedDate: '2026-11-30', estimatedMinutes: 60, priority: 'high' });
    const routine = await services.routines.createRoutine({ name: 'R', recurrenceType: 'daily' });
    await services.routines.addItem(routine.id, { title: 'Trabalho', weekdays: null, startTime: '09:00', endTime: '18:00', isFixed: true });

    const { suggestions, sources } = await services.assistant.generate();
    expect(sources).toEqual(['local']);
    const s = suggestions.find((x) => x.type === 'reschedule_overdue');
    expect(s).toBeDefined();
    expect(s!.title).toBeTruthy();
    expect(s!.explanation).toBeTruthy();
    expect(s!.reason).toBeTruthy();
    expect(s!.impact).toBeTruthy();
    expect(s!.affectedTaskIds).toEqual([late.id]);
    const change = s!.proposedChanges[0]!;
    // Livre hoje: só depois das 18:00 (o trabalho é fixo das 9 às 18)
    expect(change.to.plannedDate).toBe('2026-12-01');
    expect(change.to.start).toBe('2026-12-01T21:00:00.000Z');

    // A tarefa NÃO muda antes da aprovação
    expect((await services.tasks.get(late.id))?.plannedDate).toBe('2026-11-30');

    await services.assistant.accept(s!.id);
    const updated = await services.tasks.get(late.id);
    expect(updated?.plannedDate).toBe('2026-12-01');
    expect(updated?.scheduledStart).toBe('2026-12-01T21:00:00.000Z');
    const history = (await services.tasks.getDetails(late.id)).history.map((h) => h.eventType);
    expect(history).toContain('suggestion_applied');
    clock.advanceMinutes(1);
  });

  it('nunca move compromissos fixos', async () => {
    const { services } = await createTestApp();
    await services.tasks.create({ title: 'Consulta', plannedDate: '2026-11-30', startTime: '10:00', estimatedMinutes: 60, isFixed: true });
    const { suggestions } = await services.assistant.generate();
    const touched = suggestions.flatMap((s) => s.proposedChanges);
    expect(touched).toHaveLength(0);
  });

  it('resolve conflito movendo a tarefa flexível de menor prioridade', async () => {
    const { services } = await createTestApp();
    const fixed = await services.tasks.create({ title: 'Reunião', plannedDate: '2026-12-01', startTime: '14:00', estimatedMinutes: 60, isFixed: true });
    const flex = await services.tasks.create({ title: 'Academia', plannedDate: '2026-12-01', startTime: '14:30', estimatedMinutes: 60, priority: 'low' });
    const { suggestions } = await services.assistant.generate();
    const s = suggestions.find((x) => x.type === 'resolve_conflict')!;
    expect(s.affectedTaskIds).toEqual([flex.id]);
    expect(s.affectedTaskIds).not.toContain(fixed.id);
    const to = s.proposedChanges[0]!.to;
    expect(new Date(to.start!) >= new Date('2026-12-01T18:00:00.000Z') || new Date(to.end!) <= new Date('2026-12-01T17:00:00.000Z')).toBe(true);
  });

  it('detecta dia sobrecarregado e redistribui', async () => {
    const { services } = await createTestApp();
    for (let i = 0; i < 6; i++) {
      await services.tasks.create({ title: `Bloco ${i}`, plannedDate: '2026-12-01', estimatedMinutes: 180, priority: i === 0 ? 'low' : 'medium' });
    }
    const { suggestions } = await services.assistant.generate();
    const s = suggestions.find((x) => x.type === 'reduce_overload');
    expect(s).toBeDefined();
    expect(s!.proposedChanges.every((c) => c.to.plannedDate! > '2026-12-01')).toBe(true);
  });

  it('detecta estimativas subestimadas', async () => {
    const { services, clock } = await createTestApp();
    const user = (await services.profile.getProfile())!;
    const cat = (await services.profile.listCategories()).find((c) => c.name === 'Estudos')!;
    for (let i = 0; i < 3; i++) {
      const t = await services.tasks.create({ title: `Lista ${i}`, categoryId: cat.id, plannedDate: '2026-12-01', estimatedMinutes: 30 });
      await services.timer.start(t.id);
      clock.advanceMinutes(60);
      await services.tasks.complete(t.id);
    }
    const open = await services.tasks.create({ title: 'Lista 4', categoryId: cat.id, plannedDate: '2026-12-02', estimatedMinutes: 30 });
    const { suggestions } = await services.assistant.generate();
    const s = suggestions.find((x) => x.type === 'adjust_estimate');
    expect(s?.proposedChanges[0]).toMatchObject({ taskId: open.id, kind: 'update_estimate', to: { estimatedMinutes: 60 } });
    expect(user.id).toBeTruthy();
  });

  it('aponta objetivos sem progresso', async () => {
    const { services, clock } = await createTestApp();
    await services.goals.create({ title: 'Ler mais', steps: ['Escolher livro'] });
    clock.set('2026-12-20T12:00:00.000Z');
    const { suggestions } = await services.assistant.generate();
    expect(suggestions.some((s) => s.type === 'goal_without_progress' && s.title.includes('Ler mais'))).toBe(true);
  });

  it('rejeitar e adiar respeitam a decisão da usuária', async () => {
    const { services, clock } = await createTestApp();
    await services.tasks.create({ title: 'Atrasada', plannedDate: '2026-11-29', estimatedMinutes: 30 });
    let { suggestions } = await services.assistant.generate();
    await services.assistant.reject(suggestions[0]!.id);
    ({ suggestions } = await services.assistant.generate());
    expect(suggestions).toHaveLength(0); // rejeitada recentemente: não volta

    clock.set('2026-12-09T12:00:00.000Z'); // 8 dias depois
    ({ suggestions } = await services.assistant.generate());
    expect(suggestions).toHaveLength(1);
    await services.assistant.snooze(suggestions[0]!.id);
    ({ suggestions } = await services.assistant.generate());
    expect(suggestions).toHaveLength(0);
    clock.set('2026-12-10T12:00:00.000Z');
    ({ suggestions } = await services.assistant.generate());
    expect(suggestions).toHaveLength(1);
  });

  it('editar uma sugestão revalida o horário escolhido', async () => {
    const { services } = await createTestApp();
    const late = await services.tasks.create({ title: 'Atrasada', plannedDate: '2026-11-30', estimatedMinutes: 60 });
    await services.tasks.create({ title: 'Fixo', plannedDate: '2026-12-01', startTime: '15:00', estimatedMinutes: 60, isFixed: true });
    const { suggestions } = await services.assistant.generate();
    const s = suggestions.find((x) => x.type === 'reschedule_overdue')!;
    const original = s.proposedChanges[0]!;
    const clash = { ...original, to: { ...original.to, plannedDate: '2026-12-01', start: '2026-12-01T18:30:00.000Z', end: '2026-12-01T19:30:00.000Z' } };
    await expect(services.assistant.accept(s.id, [clash])).rejects.toThrow(/coincidiria/);
    const ok = { ...original, to: { ...original.to, plannedDate: '2026-12-02', start: '2026-12-02T13:00:00.000Z', end: '2026-12-02T14:00:00.000Z' } };
    await services.assistant.accept(s.id, [ok]);
    expect((await services.tasks.get(late.id))?.plannedDate).toBe('2026-12-02');
  });

  it('sugestão aceita fica inválida se a tarefa foi concluída', async () => {
    const { services } = await createTestApp();
    const late = await services.tasks.create({ title: 'Atrasada', plannedDate: '2026-11-30', estimatedMinutes: 60 });
    const { suggestions } = await services.assistant.generate();
    await services.tasks.complete(late.id);
    await expect(services.assistant.accept(suggestions[0]!.id)).rejects.toThrow(/concluída/);
  });
});

describe('Assistente com IA externa', () => {
  it('descarta sugestões da IA que inventam horários ou mexem em tarefas fixas', async () => {
    const ai = new FakeAIProvider();
    const { services } = await createTestApp({ ai });
    const fixed = await services.tasks.create({ title: 'Fixa', plannedDate: '2026-12-01', startTime: '10:00', estimatedMinutes: 60, isFixed: true });
    const flex = await services.tasks.create({ title: 'Flex', plannedDate: '2026-12-01', estimatedMinutes: 60 });
    const base = { explanation: 'e', reason: 'r', impact: 'i', source: 'external_ai' as const };
    const state = { plannedDate: '2026-12-01', start: null, end: null, estimatedMinutes: 60 };
    ai.drafts = [
      { ...base, type: 'resolve_conflict', title: 'Mover fixa', fingerprint: 'a', affectedTaskIds: [fixed.id],
        proposedChanges: [{ taskId: fixed.id, kind: 'reschedule', from: state, to: { ...state, start: '2026-12-01T20:00:00.000Z', end: '2026-12-01T21:00:00.000Z' } }] },
      { ...base, type: 'schedule_unplanned', title: 'Horário sobre a fixa', fingerprint: 'b', affectedTaskIds: [flex.id],
        proposedChanges: [{ taskId: flex.id, kind: 'reschedule', from: state, to: { ...state, start: '2026-12-01T13:00:00.000Z', end: '2026-12-01T14:00:00.000Z' } }] },
      { ...base, type: 'schedule_unplanned', title: 'Madrugada', fingerprint: 'c', affectedTaskIds: [flex.id],
        proposedChanges: [{ taskId: flex.id, kind: 'reschedule', from: state, to: { ...state, start: '2026-12-02T06:00:00.000Z', end: '2026-12-02T07:00:00.000Z' } }] },
      { ...base, type: 'schedule_unplanned', title: 'Tarefa inexistente', fingerprint: 'd', affectedTaskIds: ['fantasma'], proposedChanges: [] },
      { ...base, type: 'schedule_unplanned', title: 'Boa', fingerprint: 'e', affectedTaskIds: [flex.id],
        proposedChanges: [{ taskId: flex.id, kind: 'reschedule', from: state, to: { ...state, start: '2026-12-01T17:00:00.000Z', end: '2026-12-01T18:00:00.000Z' } }] },
    ];
    const result = await services.assistant.generate();
    expect(result.sources).toEqual(['local', 'external_ai']);
    expect(result.discarded).toBe(4);
    expect(result.suggestions.map((s) => s.title)).toContain('Boa');
    // contexto enviado é mínimo: sem perfil, descrições ou histórico
    expect(Object.keys(ai.lastContext!)).toEqual(['today', 'now', 'dayWindow', 'tasks', 'busyBlocks', 'freeSlots']);
    expect(JSON.stringify(ai.lastContext)).not.toContain('Isabela');
  });

  it('continua funcionando com o motor local se a IA falhar', async () => {
    const ai = new FakeAIProvider();
    ai.mode = 'fail';
    const { services } = await createTestApp({ ai });
    await services.tasks.create({ title: 'Atrasada', plannedDate: '2026-11-30', estimatedMinutes: 30 });
    const result = await services.assistant.generate();
    expect(result.sources).toEqual(['local']);
    expect(result.notice).toMatch(/assistente local/);
    expect(result.suggestions.length).toBeGreaterThan(0);
  });
});

describe('Validador determinístico', () => {
  it('bloqueia horários no passado e fora da janela', () => {
    const task = {
      id: 't', userId: 'u', categoryId: null, title: 'T', description: null, status: 'pending' as const, priority: 'medium' as const,
      plannedDate: '2026-12-01', scheduledStart: null, scheduledEnd: null, estimatedMinutes: 60, deadline: null, recurrence: null,
      seriesId: null, isHabit: false, isFixed: false, completedAt: null, archivedAt: null, occurrenceDate: null, occurrenceIndex: null, occurrenceSlot: null,
      createdAt: 'x', updatedAt: 'x',
    };
    const ctx = { now: new Date('2026-12-01T12:00:00.000Z'), wakeTime: '07:00', dayEndTime: '22:00', tasks: [task], routineItems: [] };
    const from = { plannedDate: '2026-12-01', start: null, end: null, estimatedMinutes: 60 };
    const past = validateChanges([{ taskId: 't', kind: 'reschedule', from, to: { ...from, start: '2026-12-01T10:00:00.000Z', end: '2026-12-01T11:00:00.000Z' } }], ctx);
    expect(past.ok).toBe(false);
    const late = validateChanges([{ taskId: 't', kind: 'reschedule', from, to: { ...from, start: '2026-12-02T01:30:00.000Z', end: '2026-12-02T02:30:00.000Z' } }], ctx);
    expect(late.ok).toBe(false);
    const ok = validateChanges([{ taskId: 't', kind: 'reschedule', from, to: { ...from, start: '2026-12-01T14:00:00.000Z', end: '2026-12-01T15:00:00.000Z' } }], ctx);
    expect(ok).toEqual({ ok: true, errors: [] });
  });
});
