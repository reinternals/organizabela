import { createTestApp } from '../support/fakes';

async function setup() {
  const app = await createTestApp();
  const task = await app.services.tasks.create({ title: 'Escrever capítulo', plannedDate: '2026-12-01', estimatedMinutes: 120 });
  return { ...app, task };
}

describe('Pomodoro', () => {
  it('foco de 25 min vira pausa curta automaticamente, mesmo com o app fechado', async () => {
    const { services, clock, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    clock.advanceMinutes(27); // app "fechado": ninguém chamou nada durante o foco

    const state = await services.pomodoro.getState();
    expect(state.phase).toBe('pomodoro_short_break');
    expect(state.status).toBe('running');
    expect(state.elapsedSeconds).toBe(120); // pausa começou no instante exato do fim do foco
    // só o foco conta como trabalho
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(1500);
  });

  it('pausas não contam como tempo de trabalho e o ciclo continua', async () => {
    const { services, clock, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    clock.advanceMinutes(31); // 25 foco + 5 pausa + 1
    let state = await services.pomodoro.getState();
    expect(state.status).toBe('awaiting_focus');
    expect(state.cycle).toBe(2);

    await services.pomodoro.startFocus(task.id);
    state = await services.pomodoro.getState();
    expect(state.cycle).toBe(2);
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(1500);
  });

  it('pausa longa após 4 focos', async () => {
    const { services, clock, task } = await setup();
    for (let i = 0; i < 4; i++) {
      await services.pomodoro.startFocus(task.id);
      clock.advanceMinutes(25);
      const s = await services.pomodoro.getState();
      expect(s.phase).toBe(i === 3 ? 'pomodoro_long_break' : 'pomodoro_short_break');
      if (i < 3) clock.advanceMinutes(5);
    }
    const s = await services.pomodoro.getState();
    expect(s.plannedSeconds).toBe(15 * 60);
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(4 * 1500);
  });

  it('pausar e retomar não contam o tempo parado', async () => {
    const { services, clock, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    clock.advanceMinutes(10);
    await services.pomodoro.pause();
    clock.advanceMinutes(60);
    let s = await services.pomodoro.getState();
    expect(s.status).toBe('paused');
    expect(s.remainingSeconds).toBe(15 * 60);
    await services.pomodoro.resume();
    clock.advanceMinutes(5);
    s = await services.pomodoro.getState();
    expect(s.remainingSeconds).toBe(10 * 60);
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(15 * 60);
  });

  it('pular foco inicia pausa; parar encerra', async () => {
    const { services, clock, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    clock.advanceMinutes(3);
    let s = await services.pomodoro.skip();
    expect(s.phase).toBe('pomodoro_short_break');
    s = await services.pomodoro.stop();
    expect(s.status).toBe('idle');
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(180);
  });

  it('agenda e cancela o aviso de fim de fase', async () => {
    const { services, notifications, task } = await setup();
    await services.pomodoro.startFocus(task.id);
    expect([...notifications.scheduled.values()].some((n) => n.title.includes('Pomodoro'))).toBe(true);
    await services.pomodoro.pause();
    expect([...notifications.scheduled.values()].some((n) => n.title.includes('Pomodoro'))).toBe(false);
  });

  it('cronômetro manual e Pomodoro respeitam a sessão única', async () => {
    const { services, clock, task } = await setup();
    const other = await services.tasks.create({ title: 'Outra', plannedDate: '2026-12-01' });
    await services.timer.start(other.id);
    clock.advanceMinutes(5);
    await services.pomodoro.startFocus(task.id);
    const open = await services.timer.listOpenManual();
    expect(open.find((s) => s.taskId === other.id)?.status).toBe('paused');
    clock.advanceMinutes(5);
    await services.timer.start(other.id); // encerra o Pomodoro em andamento
    const s = await services.pomodoro.getState();
    expect(s.status).toBe('idle');
    expect((await services.timer.getTaskTime(task.id)).totalSeconds).toBe(300);
  });
});
