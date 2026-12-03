import { loadConfig } from '@/core/config/appConfig';
import { computeGoalProgress } from '@/domain/goals/goalProgress';
import { buildReport, periodRange } from '@/domain/reports/reports';
import { dayWindow, findConflicts, findSlot, freeSlots } from '@/domain/schedule/scheduling';
import { canTransition, computeSchedule, overdueReason, parseTaskInput } from '@/domain/tasks/taskRules';
import { DEFAULT_POMODORO, nextPhase, phaseSeconds } from '@/domain/timer/pomodoro';
import { clippedSeconds, computeTaskTimeStats, sessionElapsedSeconds } from '@/domain/timer/timeMath';
import type { GoalStep, Task } from '@/domain/types';
import { normalizePreferences, DEFAULT_PREFERENCES } from '@/domain/user/defaults';

const baseTask = (over: Partial<Task> = {}): Task => ({
  id: 't',
  userId: 'u',
  categoryId: null,
  title: 'T',
  description: null,
  status: 'pending',
  priority: 'medium',
  plannedDate: null,
  scheduledStart: null,
  scheduledEnd: null,
  estimatedMinutes: null,
  deadline: null,
  recurrence: null,
  seriesId: null,
  archivedAt: null,
  occurrenceDate: null,
  occurrenceIndex: null,
  occurrenceSlot: null,
  isHabit: false,
  isFixed: false,
  completedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('validação de tarefas', () => {
  it('exige título e normaliza', () => {
    expect(() => parseTaskInput({ title: '   ' })).toThrow('Informe um título.');
    expect(parseTaskInput({ title: '  Estudar ' }).title).toBe('Estudar');
  });

  it('exige dia para horário e recorrência; hábito exige recorrência', () => {
    expect(() => parseTaskInput({ title: 'x', startTime: '10:00' })).toThrow(/dia/);
    expect(() => parseTaskInput({ title: 'x', recurrence: { freq: 'daily', interval: 1 } })).toThrow(/dia inicial/);
    expect(() => parseTaskInput({ title: 'x', plannedDate: '2026-12-01', isHabit: true })).toThrow(/Hábitos/);
  });

  it('rejeita duração e prazo inválidos', () => {
    expect(() => parseTaskInput({ title: 'x', estimatedMinutes: 0 })).toThrow(/mínima/);
    expect(() => parseTaskInput({ title: 'x', plannedDate: '2026-12-05', deadline: '2026-12-01' })).toThrow(/prazo/);
  });

  it('calcula início e fim agendados', () => {
    expect(computeSchedule('2026-12-01', '09:30', 45)).toEqual({
      scheduledStart: '2026-12-01T12:30:00.000Z',
      scheduledEnd: '2026-12-01T13:15:00.000Z',
    });
    expect(computeSchedule('2026-12-01', null, 45)).toEqual({ scheduledStart: null, scheduledEnd: null });
  });

  it('controla transições de status', () => {
    expect(canTransition('pending', 'completed')).toBe(true);
    expect(canTransition('completed', 'in_progress')).toBe(false);
    expect(canTransition('cancelled', 'pending')).toBe(true);
  });

  it('identifica atraso sem alterar a tarefa', () => {
    const now = new Date('2026-12-01T15:00:00.000Z'); // 12:00 local
    expect(overdueReason(baseTask({ plannedDate: '2026-11-30' }), now)).toBe('planned_date_passed');
    expect(overdueReason(baseTask({ deadline: '2026-11-29', plannedDate: '2026-12-01' }), now)).toBe('deadline_passed');
    expect(
      overdueReason(baseTask({ plannedDate: '2026-12-01', scheduledStart: '2026-12-01T12:00:00.000Z', scheduledEnd: '2026-12-01T13:00:00.000Z' }), now),
    ).toBe('scheduled_time_passed');
    expect(overdueReason(baseTask({ plannedDate: '2026-11-30', status: 'completed', completedAt: 'x' }), now)).toBeNull();
  });
});

describe('cálculo de tempo', () => {
  const now = new Date('2026-12-01T12:10:00.000Z');

  it('soma trechos fechados e o trecho aberto', () => {
    expect(sessionElapsedSeconds({ status: 'running', durationSeconds: 300, openSegmentStartedAt: '2026-12-01T12:00:00.000Z' }, now)).toBe(900);
    expect(sessionElapsedSeconds({ status: 'paused', durationSeconds: 300, openSegmentStartedAt: null }, now)).toBe(300);
  });

  it('recorta trechos na janela', () => {
    const from = new Date('2026-12-01T12:05:00.000Z');
    const to = new Date('2026-12-01T13:00:00.000Z');
    expect(clippedSeconds('2026-12-01T12:00:00.000Z', null, from, to, now)).toBe(300);
    expect(clippedSeconds('2026-12-01T11:00:00.000Z', '2026-12-01T11:30:00.000Z', from, to, now)).toBe(0);
  });

  it('estatísticas da tarefa', () => {
    const stats = computeTaskTimeStats(30, 1200, { status: 'running', durationSeconds: 0, openSegmentStartedAt: '2026-12-01T12:00:00.000Z' }, now);
    expect(stats.totalSeconds).toBe(1800);
    expect(stats.remainingSeconds).toBe(0);
    expect(stats.overrunSeconds).toBe(0);
  });
});

describe('Pomodoro', () => {
  it('usa 25/5/15 e pausa longa após 4 ciclos', () => {
    expect(phaseSeconds('pomodoro_focus', DEFAULT_POMODORO)).toBe(1500);
    expect(nextPhase('pomodoro_focus', 1, DEFAULT_POMODORO)).toEqual({ phase: 'pomodoro_short_break', cycle: 1 });
    expect(nextPhase('pomodoro_focus', 4, DEFAULT_POMODORO)).toEqual({ phase: 'pomodoro_long_break', cycle: 4 });
    expect(nextPhase('pomodoro_short_break', 1, DEFAULT_POMODORO)).toEqual({ phase: 'pomodoro_focus', cycle: 2 });
  });
});

describe('progresso de objetivos', () => {
  const step = (id: string, status: 'pending' | 'completed'): GoalStep => ({
    id, goalId: 'g', title: id, description: null, orderIndex: 0, status,
    completedAt: status === 'completed' ? 'x' : null, createdAt: 'x', updatedAt: 'x',
  });

  it('considera etapas e tarefas vinculadas', () => {
    const steps = [step('s1', 'completed'), step('s2', 'pending'), step('s3', 'pending')];
    const links = [
      { goalStepId: 's2', taskId: 'a' },
      { goalStepId: 's2', taskId: 'b' },
      { goalStepId: 's2', taskId: 'c' }, // cancelada: não conta
    ];
    const tasks = new Map([
      ['a', { id: 'a', status: 'completed' as const }],
      ['b', { id: 'b', status: 'pending' as const }],
      ['c', { id: 'c', status: 'cancelled' as const }],
    ]);
    const p = computeGoalProgress(steps, links, tasks);
    // (1 + 0.5 + 0) / 3 = 50%
    expect(p.percent).toBe(50);
    expect(p.completedSteps).toBe(1);
    expect(p.linkedTasks).toBe(2);
    expect(p.completedLinkedTasks).toBe(1);
  });

  it('objetivo sem etapas tem 0%', () => {
    expect(computeGoalProgress([], [], new Map()).percent).toBe(0);
  });
});

describe('agenda', () => {
  it('encontra intervalos livres e conflitos', () => {
    const window = dayWindow('2026-12-01', '08:00', '12:00');
    const busy = [
      { start: new Date('2026-12-01T12:00:00.000Z'), end: new Date('2026-12-01T13:00:00.000Z') }, // 09-10 local
    ];
    const slots = freeSlots(window, busy);
    expect(slots.map((s) => [s.start.toISOString(), s.end.toISOString()])).toEqual([
      ['2026-12-01T11:00:00.000Z', '2026-12-01T12:00:00.000Z'],
      ['2026-12-01T13:00:00.000Z', '2026-12-01T15:00:00.000Z'],
    ]);
    expect(findSlot(slots, 90)?.start.toISOString()).toBe('2026-12-01T13:00:00.000Z');

    const conflicts = findConflicts([
      { start: new Date(0), end: new Date(60_000), label: 'a', fixed: true, source: 'routine', refId: 'a' },
      { start: new Date(30_000), end: new Date(90_000), label: 'b', fixed: false, source: 'task', refId: 'b' },
      { start: new Date(90_000), end: new Date(120_000), label: 'c', fixed: false, source: 'task', refId: 'c' },
    ]);
    expect(conflicts.map((c) => [c.a.refId, c.b.refId])).toEqual([['a', 'b']]);
  });

  it('não oferece horário no passado', () => {
    const window = dayWindow('2026-12-01', '08:00', '12:00');
    const slots = freeSlots(window, [], 15, new Date('2026-12-01T14:00:00.000Z'));
    expect(slots[0]!.start.toISOString()).toBe('2026-12-01T14:00:00.000Z');
  });
});

describe('relatórios', () => {
  it('agrega planejado x realizado e por categoria', () => {
    const report = buildReport({
      from: '2026-12-01',
      to: '2026-12-01',
      now: new Date('2026-12-02T00:00:00.000Z'),
      plannedTasks: [
        baseTask({ id: 'a', plannedDate: '2026-12-01', estimatedMinutes: 60, status: 'completed', completedAt: '2026-12-01T15:00:00.000Z' }),
        baseTask({ id: 'b', plannedDate: '2026-12-01', estimatedMinutes: 30, isHabit: true }),
        baseTask({ id: 'c', plannedDate: '2026-12-01', estimatedMinutes: 30, status: 'cancelled' }),
      ],
      completedTasks: [baseTask({ id: 'a', status: 'completed', completedAt: '2026-12-01T15:00:00.000Z' })],
      segments: [
        { sessionId: 's', taskId: 'a', categoryId: 'cat', startedAt: '2026-12-01T12:00:00.000Z', endedAt: '2026-12-01T13:00:00.000Z' },
        // começa no dia anterior: só conta a parte do dia
        { sessionId: 's2', taskId: 'a', categoryId: null, startedAt: '2026-12-01T02:30:00.000Z', endedAt: '2026-12-01T03:30:00.000Z' },
      ],
      categories: [{ id: 'cat', userId: 'u', name: 'Estudos', color: '#D5EAF8', icon: 'x', isActive: true, createdAt: 'x', updatedAt: 'x' }],
      goals: [],
    });
    expect(report.plannedMinutes).toBe(90);
    expect(report.workedSeconds).toBe(3600 + 1800);
    expect(report.completedCount).toBe(1);
    expect(report.pendingCount).toBe(1);
    expect(report.cancelledCount).toBe(1);
    expect(report.byCategory[0]).toMatchObject({ name: 'Estudos', seconds: 3600 });
    expect(report.habits).toEqual({ done: 0, total: 1, rate: 0 });
  });

  it('calcula períodos', () => {
    expect(periodRange('week', '2026-12-03', 1)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});

describe('configuração', () => {
  it('sem variáveis, roda em modo local sem integrações', () => {
    const c = loadConfig({});
    expect(c.mode).toBe('local');
    expect([c.supabase.enabled, c.externalAI.enabled, c.telegram.enabled, c.whatsapp.enabled]).toEqual([false, false, false, false]);
    expect(c.warnings).toEqual([]);
  });

  it('modo inválido cai para local com aviso', () => {
    const c = loadConfig({ APP_MODE: 'turbo' });
    expect(c.mode).toBe('local');
    expect(c.warnings[0]).toMatch(/inválido/);
  });

  it('flag ligada sem parâmetros não habilita a integração', () => {
    const c = loadConfig({ APP_MODE: 'hybrid', ENABLE_EXTERNAL_AI: 'true', ENABLE_TELEGRAM: 'true', TELEGRAM_PROXY_URL: 'nao-e-url' });
    expect(c.externalAI.enabled).toBe(false);
    expect(c.telegram.enabled).toBe(false);
    expect(c.warnings).toHaveLength(2);
  });

  it('modo local ignora integrações ligadas', () => {
    const c = loadConfig({ ENABLE_EXTERNAL_AI: 'true', AI_PROXY_URL: 'https://x.supabase.co/functions/v1/assistant' });
    expect(c.externalAI.enabled).toBe(false);
  });

  it('habilita quando completo', () => {
    const c = loadConfig({ APP_MODE: 'hybrid', ENABLE_EXTERNAL_AI: '1', AI_PROXY_URL: 'https://x.supabase.co/functions/v1/assistant' });
    expect(c.externalAI.enabled).toBe(true);
  });

  it('preferências corrompidas voltam ao padrão', () => {
    expect(normalizePreferences('lixo')).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences({ pomodoro: { focusMinutes: 50 } }).pomodoro.focusMinutes).toBe(50);
    expect(normalizePreferences({ pomodoro: { focusMinutes: -1 } })).toEqual(DEFAULT_PREFERENCES);
  });
});
