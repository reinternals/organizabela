import { TaskService } from '@/application/tasks/taskService';
import { TimerService } from '@/application/timer/timerService';

import { createOnboardedEnv } from '../support/harness';

async function setup() {
  const env = await createOnboardedEnv();
  const tasks = new TaskService(env.ctx);
  const timer = new TimerService(env.ctx);
  const a = await tasks.create({ title: 'Relatório', plannedDate: '2026-12-01', estimatedMinutes: 60 });
  const b = await tasks.create({ title: 'E-mails', plannedDate: '2026-12-01', estimatedMinutes: 30 });
  return { ...env, tasks, timer, a, b };
}

describe('TimerService', () => {
  it('calcula o tempo a partir de timestamps, sem contar pausas', async () => {
    const { timer, clock, a } = await setup();
    await timer.start(a.id);
    clock.advanceMinutes(10);
    await timer.pause();
    clock.advanceMinutes(30); // pausa: não conta
    await timer.resume(a.id);
    clock.advanceMinutes(5);

    const stats = await timer.getTaskTime(a.id);
    expect(stats.totalSeconds).toBe(15 * 60);
    expect(stats.currentSessionSeconds).toBe(15 * 60);
    expect(stats.plannedSeconds).toBe(60 * 60);
    expect(stats.remainingSeconds).toBe(45 * 60);
  });

  it('mantém apenas uma sessão em execução: iniciar outra tarefa pausa a anterior', async () => {
    const { timer, tasks, clock, a, b } = await setup();
    await timer.start(a.id);
    clock.advanceMinutes(10);
    await timer.start(b.id);
    clock.advanceMinutes(5);

    const open = await timer.listOpenManual();
    expect(open.filter((s) => s.status === 'running')).toHaveLength(1);
    expect(open.find((s) => s.status === 'running')?.taskId).toBe(b.id);
    expect((await timer.getTaskTime(a.id)).totalSeconds).toBe(600);
    expect((await timer.getTaskTime(b.id)).totalSeconds).toBe(300);
    expect((await tasks.get(a.id))?.status).toBe('paused');
    expect((await tasks.get(b.id))?.status).toBe('in_progress');

    // Voltar para A retoma a mesma sessão (acumulando).
    await timer.start(a.id);
    clock.advanceMinutes(2);
    expect((await timer.getTaskTime(a.id)).totalSeconds).toBe(720);
  });

  it('é idempotente ao iniciar a tarefa que já está rodando', async () => {
    const { timer, a } = await setup();
    const s1 = await timer.start(a.id);
    const s2 = await timer.start(a.id);
    expect(s2.id).toBe(s1.id);
  });

  it('encerrar registra a sessão e não conclui a tarefa', async () => {
    const { timer, tasks, clock, a } = await setup();
    const s = await timer.start(a.id);
    clock.advanceMinutes(20);
    const ended = await timer.stop(s.id);
    expect(ended.status).toBe('ended');
    expect(ended.durationSeconds).toBe(1200);
    const task = await tasks.get(a.id);
    expect(task?.status).toBe('paused');
    expect(task?.completedAt).toBeNull();

    const history = (await tasks.getDetails(a.id)).history.map((h) => h.eventType);
    expect(history).toContain('time_logged');

    const sessions = await timer.listSessions(a.id);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.segments).toHaveLength(1);
  });

  it('não conta tempo negativo se o relógio do aparelho voltar', async () => {
    const { timer, clock, a } = await setup();
    await timer.start(a.id);
    clock.advanceMinutes(-30);
    expect((await timer.getTaskTime(a.id)).totalSeconds).toBe(0);
    await timer.pause();
    expect((await timer.getTaskTime(a.id)).totalSeconds).toBe(0);
  });

  it('concluir a tarefa encerra a sessão aberta', async () => {
    const { timer, tasks, clock, a } = await setup();
    await timer.start(a.id);
    clock.advanceMinutes(7);
    await tasks.complete(a.id);
    expect(await timer.getActive()).toBeNull();
    expect((await timer.getTaskTime(a.id)).totalSeconds).toBe(420);
  });

  it('não permite cronometrar tarefa concluída', async () => {
    const { timer, tasks, a } = await setup();
    await tasks.complete(a.id);
    await expect(timer.start(a.id)).rejects.toThrow(/Reabra/);
  });
});
