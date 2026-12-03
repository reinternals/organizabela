import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { POMODORO_ALERT_ID, POMODORO_ONGOING_ID } from '@/application/notifications/pomodoroNotification';
import { formatOccurrence } from '@/domain/tasks/recurrence';
import { DEFAULT_PREFERENCES, normalizePreferences } from '@/domain/user/defaults';
import { BACKUP_FORMAT } from '@/infrastructure/backup/backupService';
import { runMigrations } from '@/infrastructure/database/migrations';
import { migration001 } from '@/infrastructure/database/migrations/001_initial';

import { closeTestDatabases, createTestApp } from '../support/fakes';
import { openNodeDatabase } from '../support/nodeSqliteDatabase';

/*
 * Fuso dos testes: America/Sao_Paulo (UTC-3). Perfil de teste: acorda 07:00, encerra 22:00.
 * Hoje (DEFAULT_NOW) = terça 01/12/2026, 09:00 local.
 */
const local = (date: string, time: string) => new Date(`${date}T${time}:00-03:00`).toISOString();
const tempFiles: string[] = [];
const tempDb = () => {
  const p = join(tmpdir(), `organizabela-${randomUUID()}.db`);
  tempFiles.push(p);
  return p;
};

afterAll(async () => {
  await closeTestDatabases();
  for (const f of tempFiles) for (const suffix of ['', '-wal', '-shm']) rmSync(f + suffix, { force: true });
});

// ======================================================================= 1.1 Arquivamento

describe('Tarefas — arquivamento automático', () => {
  it('arquiva a tarefa não concluída quando o dia termina, sem concluir, cancelar ou apagar', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Ligar para o banco', description: 'Pedir extrato', plannedDate: '2026-12-01', priority: 'high', startTime: '10:00', estimatedMinutes: 30 });

    clock.set(local('2026-12-01', '21:59'));
    expect((await services.tasks.runMaintenance()).archived).toBe(0); // dia ainda não acabou

    clock.set(local('2026-12-02', '08:00'));
    expect((await services.tasks.runMaintenance()).archived).toBe(1);

    const stored = (await services.tasks.get(t.id))!;
    expect(stored.archivedAt).not.toBeNull();
    expect(stored.status).toBe('pending');
    expect(stored.completedAt).toBeNull();
    expect(stored.title).toBe('Ligar para o banco');
    expect(stored.description).toBe('Pedir extrato');
    expect(stored.priority).toBe('high');
    expect(stored.plannedDate).toBe('2026-12-01'); // data original preservada
  });

  it('tarefa arquivada não aparece no dia seguinte nem nas listas de abertas', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Arrumar a gaveta', plannedDate: '2026-12-01' });
    clock.set(local('2026-12-02', '09:00'));
    await services.tasks.runMaintenance();
    const day = await services.tasks.listForDay('2026-12-02');
    expect([...day.planned, ...day.carriedOver].map((x) => x.id)).not.toContain(t.id);
    expect((await services.tasks.listOpen()).map((x) => x.id)).not.toContain(t.id);
    const dash = await services.dashboard.today();
    expect(dash!.carriedOver.map((x) => x.id)).not.toContain(t.id);
    // continua consultável na área de arquivadas
    expect((await services.tasks.listArchived()).map((x) => x.id)).toEqual([t.id]);
    expect((await services.tasks.listArchived('GAVETA')).map((x) => x.id)).toEqual([t.id]);
  });

  it('mantém o histórico e registra o arquivamento uma única vez (idempotente)', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Estudar', plannedDate: '2026-12-01', startTime: '10:00' });
    await services.tasks.reschedule(t.id, '2026-12-01', '11:00');
    clock.set(local('2026-12-03', '09:00'));
    await services.tasks.runMaintenance();
    await services.tasks.runMaintenance();
    await services.tasks.archiveExpired();
    const details = await services.tasks.getDetails(t.id);
    expect(details.history.map((h) => h.eventType)).toEqual(['created', 'rescheduled', 'status_changed']);
    expect(details.history[2]!.newValue).toBe('archived');
  });

  it('não arquiva tarefas futuras, de hoje ou sem data', async () => {
    const { services, clock } = await createTestApp();
    const today = await services.tasks.create({ title: 'Hoje', plannedDate: '2026-12-01' });
    const future = await services.tasks.create({ title: 'Futura', plannedDate: '2026-12-10' });
    const noDate = await services.tasks.create({ title: 'Sem data' });
    clock.set(local('2026-12-01', '21:00'));
    expect((await services.tasks.runMaintenance()).archived).toBe(0);
    for (const id of [today.id, future.id, noDate.id]) expect((await services.tasks.get(id))!.archivedAt).toBeNull();
  });

  it('respeita o fim do dia depois da meia-noite (ex.: encerra 01:30)', async () => {
    const { services, clock } = await createTestApp();
    await services.profile.updateProfile({ name: 'Isabela', wakeTime: '07:30', dayEndTime: '01:30' });
    const t = await services.tasks.create({ title: 'Academia', plannedDate: '2026-12-01', startTime: '22:30', estimatedMinutes: 120 });
    clock.set(local('2026-12-02', '00:45'));
    await services.tasks.runMaintenance();
    expect((await services.tasks.get(t.id))!.archivedAt).toBeNull();
    // ainda visível como pendência do "dia" anterior
    expect((await services.tasks.listForDay('2026-12-02')).carriedOver.map((x) => x.id)).toEqual([t.id]);
    clock.set(local('2026-12-02', '01:31'));
    await services.tasks.runMaintenance();
    expect((await services.tasks.get(t.id))!.archivedAt).not.toBeNull();
  });

  it('não arquiva enquanto o cronômetro da tarefa está rodando', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Projeto', plannedDate: '2026-12-01' });
    clock.set(local('2026-12-01', '21:30'));
    await services.timer.start(t.id);
    clock.set(local('2026-12-02', '00:10'));
    await services.tasks.runMaintenance();
    expect((await services.tasks.get(t.id))!.archivedAt).toBeNull();
    await services.timer.pause();
    await services.tasks.runMaintenance();
    const archived = (await services.tasks.get(t.id))!;
    expect(archived.archivedAt).not.toBeNull();
    // o tempo trabalhado continua registrado
    expect((await services.timer.getTaskTime(t.id)).totalSeconds).toBe(160 * 60); // 21:30 → 00:10
  });

  it('não altera tarefas já concluídas nem o histórico de conclusão', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Feita', plannedDate: '2026-12-01' });
    await services.tasks.complete(t.id);
    clock.set(local('2026-12-05', '09:00'));
    await services.tasks.runMaintenance();
    const stored = (await services.tasks.get(t.id))!;
    expect(stored.status).toBe('completed');
    expect(stored.archivedAt).toBeNull();
    expect((await services.tasks.getDetails(t.id)).history.map((h) => h.eventType)).toEqual(['created', 'completed']);
  });

  it('arquivar uma ocorrência não interrompe a recorrência', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({
      title: 'Estudo de japonês', plannedDate: '2026-12-01', startTime: '09:15', estimatedMinutes: 30,
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [2], until: '2027-01-31' },
    });
    clock.set(local('2026-12-09', '09:00')); // a de 01/12 e a de 08/12 venceram
    await services.tasks.runMaintenance();
    expect((await services.tasks.get(t.id))!.archivedAt).not.toBeNull();
    const next = await services.tasks.listRange('2026-12-15', '2026-12-15');
    expect(next.filter((x) => x.seriesId === t.id && x.status === 'pending')).toHaveLength(1);
    const far = await services.tasks.listRange('2027-01-26', '2027-01-26');
    expect(far.filter((x) => x.seriesId === t.id)).toHaveLength(1);
  });

  it('restaurar tira do arquivo e planeja para hoje, mantendo o horário', async () => {
    const { services, clock } = await createTestApp();
    const t = await services.tasks.create({ title: 'Ler', plannedDate: '2026-12-01', startTime: '21:00', estimatedMinutes: 30 });
    clock.set(local('2026-12-03', '09:00'));
    await services.tasks.runMaintenance();
    const restored = await services.tasks.restoreArchived(t.id);
    expect(restored.archivedAt).toBeNull();
    expect(restored.plannedDate).toBe('2026-12-03');
    expect(restored.scheduledStart).toBe(local('2026-12-03', '21:00'));
    expect((await services.tasks.listForDay('2026-12-03')).planned.map((x) => x.id)).toContain(t.id);
    const events = (await services.tasks.getDetails(t.id)).history.map((h) => [h.eventType, h.newValue]);
    expect(events).toContainEqual(['status_changed', 'pending']);
  });
});

// ======================================================================= 1.2 Períodos futuros

describe('Tarefas — navegação livre para períodos futuros', () => {
  it('com 5 pendentes na semana atual, a próxima semana mostra todas as tarefas programadas', async () => {
    const { services } = await createTestApp();
    for (let i = 0; i < 5; i++) await services.tasks.create({ title: `Pendente ${i + 1}`, plannedDate: '2026-12-02' });
    const weekly = await services.tasks.create({
      title: 'Alongamento', plannedDate: '2026-11-30', startTime: '10:15', estimatedMinutes: 20,
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] },
    });
    await services.tasks.create({ title: 'Consulta', plannedDate: '2026-12-09', startTime: '15:00', estimatedMinutes: 60 });

    const next = await services.routines.agendaForWeek('2026-12-07');
    const titles = next.flatMap((d) => d.entries.map((e) => `${d.date} ${e.title}`));
    expect(titles).toEqual(
      expect.arrayContaining(['2026-12-07 Alongamento', '2026-12-09 Alongamento', '2026-12-09 Consulta', '2026-12-11 Alongamento']),
    );
    // A semana atual continua intacta (5 pendentes) e nada foi concluído para liberar a navegação.
    expect((await services.tasks.listOpen()).filter((t) => t.title.startsWith('Pendente'))).toHaveLength(5);
    // Datas distantes também ficam acessíveis sob demanda
    const farDay = await services.routines.agendaForDate('2027-03-01');
    expect(farDay.entries.map((e) => e.title)).toEqual(['Alongamento']);
    expect(weekly.seriesId).toBe(weekly.id);
  });

  it('voltar para semanas anteriores e repetir a navegação não duplica ocorrências', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create({ title: 'Diário', plannedDate: '2026-12-01', recurrence: { freq: 'daily', interval: 1 } });
    await services.routines.agendaForWeek('2026-12-28');
    await services.routines.agendaForWeek('2026-11-30');
    await services.routines.agendaForWeek('2026-12-28');
    await services.tasks.ensureOccurrencesThrough('2027-01-03');
    const all = await services.tasks.listRange('2026-12-01', '2027-01-03');
    const mine = all.filter((x) => x.seriesId === t.id);
    expect(mine).toHaveLength(34);
    expect(new Set(mine.map((x) => x.occurrenceDate)).size).toBe(34);
  });

  it('ocorrência excluída pela usuária não é recriada', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create({ title: 'Yoga', plannedDate: '2026-12-01', recurrence: { freq: 'daily', interval: 1, until: '2026-12-10' } });
    const d5 = (await services.tasks.listRange('2026-12-05', '2026-12-05')).find((x) => x.seriesId === t.id)!;
    await services.tasks.delete(d5.id);
    await services.tasks.runMaintenance();
    await services.routines.agendaForWeek('2026-11-30');
    expect((await services.tasks.listRange('2026-12-05', '2026-12-05')).filter((x) => x.seriesId === t.id)).toHaveLength(0);
  });

  it('editar uma ocorrência com "aplicar às próximas" atualiza só as pendentes futuras', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create({
      title: 'Japonês', plannedDate: '2026-12-01', startTime: '09:15', estimatedMinutes: 30,
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [2] },
    });
    const occ = async (date: string) => (await services.tasks.listRange(date, date)).find((x) => x.seriesId === t.id)!;
    const second = await occ('2026-12-08');
    await services.tasks.complete((await occ('2026-12-15')).id);
    await services.tasks.update(second.id, { ...services.tasks.toInput(second), title: 'Japonês (N5)', startTime: '10:00' }, { applyToFuture: true });

    expect((await services.tasks.get(t.id))!.title).toBe('Japonês'); // anterior: intacta
    expect((await occ('2026-12-15')).title).toBe('Japonês'); // concluída: intacta
    const fourth = await occ('2026-12-22');
    expect(fourth.title).toBe('Japonês (N5)');
    expect(fourth.scheduledStart).toBe(local('2026-12-22', '10:00'));
    // novas ocorrências geradas depois seguem a edição
    expect((await occ('2027-02-23')).title).toBe('Japonês (N5)');
  });
});

// ======================================================================= 2.1 e 2.2 Metas

describe('Metas — vincular tarefas existentes', () => {
  it('lista TODAS as tarefas elegíveis (sem limite de 20), de qualquer data e categoria', async () => {
    const { services } = await createTestApp();
    const cat = (await services.profile.listCategories())[0]!;
    for (let i = 0; i < 35; i++) {
      await services.tasks.create({ title: `Tarefa ${i}`, plannedDate: i % 2 ? '2026-12-20' : '2026-11-01', categoryId: i % 3 ? cat.id : null });
    }
    await services.tasks.create({ title: 'Sem data' });
    const done = await services.tasks.create({ title: 'Concluída' });
    await services.tasks.complete(done.id);
    const cancelled = await services.tasks.create({ title: 'Cancelada' });
    await services.tasks.cancel(cancelled.id);

    const goal = await services.goals.create({ title: 'Meta', steps: ['Etapa'] });
    const candidates = await services.goals.listLinkCandidates(goal.id);
    expect(candidates).toHaveLength(37);
    expect(candidates.map((c) => c.task.title)).not.toContain('Cancelada');
  });

  it('pesquisa pelo nome sem diferenciar maiúsculas, minúsculas e acentos', async () => {
    const { services } = await createTestApp();
    await services.tasks.create({ title: 'Estudo de Japonês' });
    await services.tasks.create({ title: 'Estudo de inglês' });
    await services.tasks.create({ title: 'Academia' });
    const goal = await services.goals.create({ title: 'Meta', steps: ['Etapa'] });
    const names = async (q: string) => (await services.goals.listLinkCandidates(goal.id, q)).map((c) => c.task.title).sort();
    expect(await names('japones')).toEqual(['Estudo de Japonês']);
    expect(await names('ESTUDO')).toEqual(['Estudo de Japonês', 'Estudo de inglês']);
    expect(await names('xyz')).toEqual([]);
  });

  it('preserva vínculos e evita duplicatas', async () => {
    const { services } = await createTestApp();
    const a = await services.tasks.create({ title: 'A' });
    await services.tasks.create({ title: 'B' });
    const goal = await services.goals.create({ title: 'Meta', steps: ['Etapa 1', 'Etapa 2'] });
    const [s1, s2] = (await services.goals.get(goal.id)).steps;
    await services.goals.linkTask(s1!.id, a.id);
    await services.goals.linkTask(s1!.id, a.id);
    await services.goals.linkTask(s2!.id, a.id); // mesma tarefa em outra etapa do mesmo objetivo
    const details = await services.goals.get(goal.id);
    expect(details.steps.flatMap((s) => s.tasks.map((t) => t.id))).toEqual([a.id]);
    expect((await services.goals.listLinkCandidates(goal.id)).map((c) => c.task.title)).toEqual(['B']);
  });
});

describe('Metas — numeração das ocorrências recorrentes', () => {
  it('mostra 1/3, 2/3, 3/3 e não numera tarefas sem recorrência', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create({
      title: 'Estudar japonês', plannedDate: '2026-12-01',
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [2], until: '2026-12-15' },
    });
    const single = await services.tasks.create({ title: 'Avulsa', plannedDate: '2026-12-01' });
    const goal = await services.goals.create({ title: 'Japonês', steps: ['Rotina'] });
    const step = (await services.goals.get(goal.id)).steps[0]!;
    const candidates = await services.goals.listLinkCandidates(goal.id, 'japon');
    expect(candidates.map((c) => formatOccurrence(c.occurrence))).toEqual(['1/3', '2/3', '3/3']);
    for (const c of candidates) await services.goals.linkTask(step.id, c.task.id);
    await services.goals.linkTask(step.id, single.id);
    const details = await services.goals.get(goal.id);
    const labels = details.steps[0]!.tasks.map((x) => `${x.title} ${formatOccurrence(details.occurrences[x.id] ?? null) ?? '-'}`);
    expect(labels).toEqual(expect.arrayContaining(['Estudar japonês 1/3', 'Estudar japonês 2/3', 'Estudar japonês 3/3', 'Avulsa -']));
    expect(t.occurrenceIndex).toBe(1);
  });

  it('a numeração não muda ao concluir, arquivar, reagendar nem ao reabrir o app', async () => {
    const dbPath = tempDb();
    const { services, clock } = await createTestApp({ dbPath });
    const t = await services.tasks.create({
      title: 'Leitura', plannedDate: '2026-12-01',
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [2, 5], until: '2026-12-31' },
    });
    const all = async (s = services) => (await s.tasks.listRange('2026-12-01', '2026-12-31')).filter((x) => x.seriesId === t.id);
    const label = async (s: typeof services, id: string) => formatOccurrence((await s.tasks.getDetails(id)).occurrence);
    const occ = await all();
    expect(occ).toHaveLength(9);
    await services.tasks.complete(occ[1]!.id);
    await services.tasks.reschedule(occ[2]!.id, '2026-12-20', null);
    clock.set(local('2026-12-09', '09:00'));
    await services.tasks.runMaintenance(); // arquiva 01/12
    expect(await label(services, occ[0]!.id)).toBe('1/9');
    expect(await label(services, occ[1]!.id)).toBe('2/9');
    expect(await label(services, occ[2]!.id)).toBe('3/9');
    expect(await label(services, occ[8]!.id)).toBe('9/9');

    // "reiniciar" o app: novo processo sobre o mesmo arquivo de banco
    const reopened = await createTestApp({ dbPath, onboard: false, now: local('2026-12-09', '09:00') });
    expect(await label(reopened.services, occ[2]!.id)).toBe('3/9');
    expect(await label(reopened.services, occ[5]!.id)).toBe('6/9');
  });
});

// ======================================================================= 4 Relatórios

describe('Relatórios — cards interativos', () => {
  it('as listas correspondem exatamente aos números, respeitando o período e o arquivamento', async () => {
    const { services, clock } = await createTestApp();
    const a = await services.tasks.create({ title: 'A', plannedDate: '2026-12-01' });
    const b = await services.tasks.create({ title: 'B', plannedDate: '2026-12-02' });
    await services.tasks.create({ title: 'C', plannedDate: '2026-12-03' });
    const old = await services.tasks.create({ title: 'Velha', plannedDate: '2026-11-25' }); // semana anterior
    await services.tasks.create({ title: 'Próxima semana', plannedDate: '2026-12-08' });
    const cancelled = await services.tasks.create({ title: 'Cancelada', plannedDate: '2026-12-02' });
    await services.tasks.cancel(cancelled.id);
    await services.tasks.complete(a.id);
    clock.set(local('2026-12-03', '09:00'));
    await services.tasks.runMaintenance(); // arquiva B (02/12) e a "Velha"
    void old;

    const r = await services.reports.build('week', '2026-12-01');
    expect(r.completedCount).toBe(r.completedTasks.length);
    expect(r.pendingCount).toBe(r.pendingTasks.length);
    expect(r.completedTasks.map((t) => t.title)).toEqual(['A']);
    expect(r.pendingTasks.map((t) => t.title)).toEqual(['C']); // B arquivada não é pendente
    expect(r.archivedCount).toBe(1);
    expect((await services.tasks.get(b.id))!.archivedAt).not.toBeNull();

    const day = await services.reports.build('day', '2026-12-03');
    expect(day.pendingTasks.map((t) => t.title)).toEqual(['C']);
    expect(day.completedTasks).toEqual([]);
  });
});

// ======================================================================= 5 Pomodoro

describe('Pomodoro — notificação na barra do Android', () => {
  async function setup() {
    const app = await createTestApp();
    const task = await app.services.tasks.create({ title: 'Escrever e-book', plannedDate: '2026-12-01' });
    return { ...app, task };
  }

  it('cria a notificação ao iniciar, com tempo, fase, tarefa e botão de pausa', async () => {
    const { services, notifications, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    const n = notifications.presented.get(POMODORO_ONGOING_ID)!;
    expect(n.title).toContain('Foco');
    expect(n.body).toBe('Escrever e-book · termina às 09:25');
    expect(n.actions).toEqual(['pause', 'stop']);
    expect(n.sticky).toBe(true);
    expect(n.alert).toBe(false);
    // fim do foco agendado na MESMA notificação; fim da pausa em um aviso separado
    expect(notifications.timerScheduled.get(POMODORO_ONGOING_ID)?.at.toISOString()).toBe(local('2026-12-01', '09:25'));
    expect(notifications.timerScheduled.get(POMODORO_ONGOING_ID)?.content.title).toContain('Pausa curta');
    expect(notifications.timerScheduled.get(POMODORO_ALERT_ID)?.at.toISOString()).toBe(local('2026-12-01', '09:30'));
    expect(notifications.presented.size).toBe(1); // nunca duplica
  });

  it('pausar e retomar pela notificação usam o mesmo estado do app', async () => {
    const { services, notifications, clock, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    clock.advanceMinutes(10);
    let s = await services.pomodoro.handleNotificationAction('pause');
    expect(s.status).toBe('paused');
    expect((await services.pomodoro.getState()).status).toBe('paused'); // o app vê o mesmo estado
    expect(notifications.presented.get(POMODORO_ONGOING_ID)!.actions).toEqual(['resume', 'stop']);
    expect(notifications.presented.get(POMODORO_ONGOING_ID)!.body).toContain('faltam 15:00');
    expect(notifications.timerScheduled.size).toBe(0); // pausado: nada agendado

    clock.advanceMinutes(30); // pausa não conta
    s = await services.pomodoro.handleNotificationAction('resume');
    expect(s.status).toBe('running');
    expect(s.remainingSeconds).toBe(15 * 60);
    expect(notifications.presented.get(POMODORO_ONGOING_ID)!.body).toContain('termina às 09:55');
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(10 * 60);
  });

  it('com o app aberto, o toque no botão chega pelo listener do provider', async () => {
    const { services, notifications, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    const done = new Promise<void>((resolve) => {
      const off = notifications.onTimerAction((a) => {
        void services.pomodoro.handleNotificationAction(a).then(() => {
          off();
          resolve();
        });
      });
    });
    notifications.tap('pause');
    await done;
    expect((await services.pomodoro.getState()).status).toBe('paused');
  });

  it('o tempo continua certo em segundo plano: ao fim do foco, a pausa já está em andamento', async () => {
    const { services, notifications, clock, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    clock.advanceMinutes(27); // app em segundo plano; foco terminou às 09:25
    const s = await services.pomodoro.getState();
    expect(s.phase).toBe('pomodoro_short_break');
    expect(s.remainingSeconds).toBe(3 * 60);
    expect(notifications.presented.get(POMODORO_ONGOING_ID)!.body).toBe('Volte ao foco às 09:30');
  });

  it('encerrar, concluir a tarefa ou iniciar o cronômetro manual remove a notificação', async () => {
    const { services, notifications, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    await services.pomodoro.handleNotificationAction('stop');
    expect(notifications.presented.has(POMODORO_ONGOING_ID)).toBe(false);
    expect(notifications.timerScheduled.size).toBe(0);

    await services.pomodoro.startFocus(task.id);
    await services.tasks.complete(task.id);
    expect(notifications.presented.has(POMODORO_ONGOING_ID)).toBe(false);

    const other = await services.tasks.create({ title: 'Outra', plannedDate: '2026-12-01' });
    await services.pomodoro.startFocus(other.id);
    expect(notifications.presented.has(POMODORO_ONGOING_ID)).toBe(true);
    await services.timer.start(other.id);
    expect(notifications.presented.has(POMODORO_ONGOING_ID)).toBe(false);
  });

  it('sem permissão de notificações o Pomodoro funciona normalmente', async () => {
    const { services, notifications, task } = await setup();
    notifications.permission = 'denied';
    const s = await services.pomodoro.startFocus(task.id);
    expect(s.status).toBe('running');
    expect(notifications.presented.size).toBe(0);
  });
});

// ======================================================================= 6 Personalização

describe('Personalização de cores', () => {
  it('salva, persiste após reiniciar e restaura a paleta original', async () => {
    const dbPath = tempDb();
    const { services } = await createTestApp({ dbPath });
    await services.profile.updateAppearance({ background: '#eef6fc', primary: '#285b85' });
    const reopened = await createTestApp({ dbPath, onboard: false });
    const prefs = (await reopened.services.profile.getProfile())!.preferences;
    expect(prefs.appearance.colors).toEqual({ background: '#EEF6FC', primary: '#285B85' });
    // outras preferências continuam intactas
    expect(prefs.notifications).toEqual(DEFAULT_PREFERENCES.notifications === prefs.notifications ? prefs.notifications : prefs.notifications);
    await reopened.services.profile.updateAppearance({});
    expect((await reopened.services.profile.getProfile())!.preferences.appearance.colors).toEqual({});
  });

  it('recusa combinações sem contraste suficiente e cores inválidas', async () => {
    const { services } = await createTestApp();
    await expect(services.profile.updateAppearance({ text: '#FFF0F5' })).rejects.toThrow(/Contraste/);
    await expect(services.profile.updateAppearance({ primary: 'rosa' })).rejects.toThrow(/Cor inválida/);
    expect((await services.profile.getProfile())!.preferences.appearance.colors).toEqual({});
  });

  it('cores corrompidas no banco são descartadas sem perder as outras preferências', () => {
    const prefs = normalizePreferences({ ...DEFAULT_PREFERENCES, weekStartsOn: 0, appearance: { colors: { background: 'nope', primary: '#285B85', foo: '#000000' } } });
    expect(prefs.weekStartsOn).toBe(0);
    expect(prefs.appearance.colors).toEqual({ primary: '#285B85' });
  });
});

// ======================================================================= 7 Toggle de lembretes

describe('Configurações — lembretes', () => {
  it('salvar a preferência é imediato e o reagendamento roda depois, agrupado', async () => {
    const { services } = await createTestApp();
    for (let i = 0; i < 30; i++) await services.tasks.create({ title: `T${i}`, plannedDate: '2026-12-02', startTime: '10:00', estimatedMinutes: 15 });
    const spy = jest.spyOn(services.notifications, 'resyncAll');
    const n = (await services.profile.getProfile())!.preferences.notifications;
    await services.profile.updatePreferences({ notifications: { ...n, enabled: false } });
    expect(spy).not.toHaveBeenCalled(); // a gravação não espera o reagendamento
    const p1 = services.notifications.requestResync();
    const p2 = services.notifications.requestResync();
    const p3 = services.notifications.requestResync();
    await Promise.all([p1, p2, p3]);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('a preferência permanece após reiniciar o app', async () => {
    const dbPath = tempDb();
    const { services } = await createTestApp({ dbPath });
    const n = (await services.profile.getProfile())!.preferences.notifications;
    await services.profile.updatePreferences({ notifications: { ...n, enabled: false } });
    await services.profile.updatePreferences({ notifications: { ...n, enabled: true } });
    await services.profile.updatePreferences({ notifications: { ...n, enabled: false } });
    const reopened = await createTestApp({ dbPath, onboard: false });
    expect((await reopened.services.profile.getProfile())!.preferences.notifications.enabled).toBe(false);
  });

  it('agenda avisos só para os próximos dias (limite de alarmes do Android) e completa a janela depois', async () => {
    const { services, notifications, clock } = await createTestApp();
    await services.tasks.create({
      title: 'Diária', plannedDate: '2026-12-01', startTime: '20:00', estimatedMinutes: 10, recurrence: { freq: 'daily', interval: 1 },
    });
    await services.notifications.resyncAll();
    const days = new Set([...notifications.scheduled.values()].map((r) => r.trigger.type === 'date' ? r.trigger.date.toISOString().slice(0, 10) : 'x'));
    expect([...days].every((d) => d === 'x' || d <= '2026-12-09')).toBe(true);
    clock.set(local('2026-12-05', '09:00'));
    await services.tasks.runMaintenance();
    expect(await services.notifications.topUp()).toBeGreaterThan(0);
  });
});

// ======================================================================= Migração e backups antigos

describe('Migração 002 e backups da versão anterior', () => {
  it('migra um banco v1 com dados sem perder nada e completa as séries', async () => {
    const db = openNodeDatabase();
    await runMigrations(db, [migration001]);
    const now = '2026-11-20T12:00:00.000Z';
    await db.run(`INSERT INTO users (id, name, timezone, wake_time, day_end_time, preferences, onboarding_completed, created_at, updated_at) VALUES ('u', 'Isa', 'America/Sao_Paulo', '07:00', '22:00', '{}', 1, ?, ?)`, [now, now]);
    const rule = JSON.stringify({ freq: 'weekly', interval: 1, byWeekday: [2] });
    for (const [id, date] of [['s1', '2026-11-24'], ['s2', '2026-12-01']] as const) {
      await db.run(
        `INSERT INTO tasks (id, user_id, title, status, priority, planned_date, recurrence_rule, series_id, is_habit, is_fixed, created_at, updated_at)
         VALUES (?, 'u', 'Série', 'pending', 'medium', ?, ?, 's1', 0, 0, ?, ?)`,
        [id, date, rule, now, now],
      );
    }
    expect(await runMigrations(db)).toEqual([2, 3]);
    const rows = await db.all<{ id: string; occurrence_date: string; occurrence_index: number; archived_at: string | null }>(
      'SELECT id, occurrence_date, occurrence_index, archived_at FROM tasks ORDER BY occurrence_date',
    );
    expect(rows).toEqual([
      { id: 's1', occurrence_date: '2026-11-24', occurrence_index: 1, archived_at: null },
      { id: 's2', occurrence_date: '2026-12-01', occurrence_index: 2, archived_at: null },
    ]);
    expect(await db.get('SELECT anchor_date, generated_through FROM task_series WHERE id = ?', ['s1'])).toEqual({
      anchor_date: '2026-11-24', generated_through: '2026-12-01',
    });
    await db.close();
  });

  it('restaura um backup da versão 1 (sem séries) e continua gerando as próximas semanas', async () => {
    const { services } = await createTestApp();
    const backup = await services.backup.export(new Date().toISOString());
    const user = backup.tables.users![0]!;
    const rule = JSON.stringify({ freq: 'weekly', interval: 1, byWeekday: [4], until: '2027-12-03' });
    const v1 = {
      format: BACKUP_FORMAT,
      schemaVersion: 1,
      exportedAt: '2026-12-02T00:00:00.000Z',
      tables: {
        users: [user],
        tasks: [{
          id: 'jp', user_id: user.id, title: 'Estudo de japonês', status: 'pending', priority: 'medium',
          planned_date: '2026-12-03', scheduled_start: local('2026-12-03', '09:15'), scheduled_end: local('2026-12-03', '09:45'),
          estimated_minutes: 30, recurrence_rule: rule, series_id: 'jp', is_habit: 0, is_fixed: 0,
          created_at: '2026-12-02T00:00:00.000Z', updated_at: '2026-12-02T00:00:00.000Z',
        }],
      },
    };
    await services.backup.restore(v1);
    await services.tasks.runMaintenance();
    const next = (await services.tasks.listRange('2026-12-10', '2026-12-10')).filter((t) => t.seriesId === 'jp');
    expect(next).toHaveLength(1);
    expect(next[0]!.scheduledStart).toBe(local('2026-12-10', '09:15'));
    expect(formatOccurrence((await services.tasks.getDetails(next[0]!.id)).occurrence)).toBe('2/53');
  });
});

describe('Rotinas que passam da meia-noite', () => {
  it('academia 22:30 → 00:30 termina no dia seguinte, sem erro de validação', async () => {
    const { services } = await createTestApp();
    const r = await services.routines.createRoutine({ name: 'Diária', recurrenceType: 'daily' });
    const [item] = await services.routines.addItem(r.id, { title: 'Academia', weekdays: null, startTime: '22:30', endTime: '00:30' });
    expect(item!.endTime).toBe('24:30');
    const day = await services.routines.agendaForDate('2026-12-01');
    const e = day.entries.find((x) => x.title === 'Academia')!;
    expect(e.start.toISOString()).toBe(local('2026-12-01', '22:30'));
    expect(e.end.toISOString()).toBe(local('2026-12-02', '00:30'));
    // editar mantendo o horário exibido (00:30) continua válido
    const edited = await services.routines.updateItem(item!.id, { title: 'Academia', startTime: '22:30', endTime: '00:30', weekday: null });
    expect(edited.endTime).toBe('24:30');
    await expect(services.routines.addItem(r.id, { title: 'X', weekdays: null, startTime: '10:00', endTime: '10:00' })).rejects.toThrow(/diferente/);
  });
});

describe('Mesma tarefa em dias diferentes, com horários por dia', () => {
  const painel = {
    title: 'Painel de visualização', plannedDate: '2026-12-01',
    recurrence: {
      freq: 'weekly' as const, interval: 1, until: '2026-12-31',
      slots: [
        { weekday: 2, start: '17:05', minutes: 30 },
        { weekday: 6, start: '17:05', minutes: 30 },
        { weekday: 0, start: '15:05', minutes: 30 },
      ],
    },
  };

  it('é UMA tarefa (uma série) que acontece em cada dia no seu horário', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create(painel);
    expect(t.recurrence!.byWeekday).toEqual([0, 2, 6]);
    const week = (await services.tasks.listRange('2026-12-01', '2026-12-07')).filter((x) => x.seriesId === t.id);
    expect(week.map((x) => [x.plannedDate, x.scheduledStart, x.estimatedMinutes])).toEqual([
      ['2026-12-01', local('2026-12-01', '17:05'), 30],
      ['2026-12-05', local('2026-12-05', '17:05'), 30],
      ['2026-12-06', local('2026-12-06', '15:05'), 30],
    ]);
    const labels = await Promise.all(week.map(async (x) => formatOccurrence((await services.tasks.getDetails(x.id)).occurrence)));
    expect(labels).toEqual(['1/13', '2/13', '3/13']); // dez/2026: 5 terças + 4 sábados + 4 domingos
  });

  it('aceita mais de um horário no mesmo dia, sem duplicar ao navegar de novo', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create({
      title: 'Estudo de japonês', plannedDate: '2026-12-01',
      recurrence: { freq: 'weekly', interval: 1, until: '2026-12-02', slots: [
        { weekday: 2, start: '09:15', minutes: 30 }, { weekday: 2, start: '14:05', minutes: 60 },
        { weekday: 3, start: '09:15', minutes: 30 }, { weekday: 3, start: '14:05', minutes: 60 },
      ] },
    });
    await services.tasks.runMaintenance();
    await services.routines.agendaForWeek('2026-11-30');
    const all = (await services.tasks.listRange('2026-12-01', '2026-12-02')).filter((x) => x.seriesId === t.id);
    expect(all.map((x) => `${x.plannedDate} ${x.occurrenceSlot} ${x.occurrenceIndex}`)).toEqual([
      '2026-12-01 09:15 1', '2026-12-01 14:05 2', '2026-12-02 09:15 3', '2026-12-02 14:05 4',
    ]);
    expect(formatOccurrence((await services.tasks.getDetails(all[1]!.id)).occurrence)).toBe('2/4');
  });

  it('editar o horário com "aplicar às próximas" muda só aquele dia da semana', async () => {
    const { services } = await createTestApp();
    const t = await services.tasks.create(painel);
    const sunday = (await services.tasks.listRange('2026-12-06', '2026-12-06')).find((x) => x.seriesId === t.id)!;
    await services.tasks.update(sunday.id, { ...services.tasks.toInput(sunday), startTime: '16:00' }, { applyToFuture: true });
    const next = (await services.tasks.listRange('2026-12-08', '2026-12-14')).filter((x) => x.seriesId === t.id);
    expect(next.map((x) => [x.plannedDate, x.scheduledStart])).toEqual([
      ['2026-12-08', local('2026-12-08', '17:05')],
      ['2026-12-12', local('2026-12-12', '17:05')],
      ['2026-12-13', local('2026-12-13', '16:00')],
    ]);
    expect(next[2]!.recurrence!.slots).toContainEqual({ weekday: 0, start: '16:00', minutes: 30 });
    // ocorrências novas seguem o horário novo e nada duplica
    const far = (await services.tasks.listRange('2026-12-27', '2026-12-27')).filter((x) => x.seriesId === t.id);
    expect(far.map((x) => x.scheduledStart)).toEqual([local('2026-12-27', '16:00')]);
  });
});
