import { invalidState, notFound } from '@/core/errors';
import { isOpen } from '@/domain/tasks/taskRules';
import { computeTaskTimeStats, sessionElapsedSeconds, type TaskTimeStats } from '@/domain/timer/timeMath';
import { isPomodoroSession, type Task, type TimeSegment, type TimeSession } from '@/domain/types';

import { requireUser, type AppContext } from '../context';
import { createRunningSession, endSession, pauseSession, resumeSession, setTaskWorkStatus } from './sessionOps';

export interface ActiveTimer {
  session: TimeSession;
  task: Task | null;
  elapsedSeconds: number;
}

/**
 * Cronômetro individual por tarefa (spec §6.5).
 * - Uma única sessão em execução por usuária: iniciar outra tarefa pausa a anterior na mesma transação.
 * - O tempo vem de timestamps persistidos, então sobrevive a bloqueio de tela, app fechado,
 *   reinicialização do aparelho e falta de internet.
 */
export class TimerService {
  /** Avisado depois que o cronômetro encerra um Pomodoro (para atualizar a notificação). */
  private afterPomodoroInterrupted: (() => Promise<void>) | null = null;

  constructor(private readonly ctx: AppContext) {}

  onPomodoroInterrupted(fn: () => Promise<void>) {
    this.afterPomodoroInterrupted = fn;
  }

  /** Inicia (ou retoma) o cronômetro de uma tarefa. Idempotente se ela já estiver rodando. */
  async start(taskId: string): Promise<TimeSession> {
    let interruptedPomodoro = false;
    const session = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const task = await repos.tasks.getById(taskId);
      if (!task) throw notFound('Tarefa', taskId);
      if (!isOpen(task)) throw invalidState('Reabra a tarefa para registrar tempo nela.');
      const at = this.ctx.clock.now().toISOString();

      const running = await repos.sessions.getRunning(user.id);
      if (running && running.taskId === taskId && running.type === 'manual') return running;
      if (running) {
        if (isPomodoroSession(running.type)) {
          await endSession(this.ctx, repos, running, at);
          interruptedPomodoro = true;
        } else await pauseSession(this.ctx, repos, running, at);
        if (running.taskId !== taskId) await setTaskWorkStatus(this.ctx, repos, running.taskId, 'paused');
      }

      let session: TimeSession;
      const open = await repos.sessions.getOpenForTask(taskId);
      if (open && open.type === 'manual') {
        session = await resumeSession(this.ctx, repos, open, at);
      } else {
        if (open) {
          await endSession(this.ctx, repos, open, at); // sessão de Pomodoro pausada desta tarefa
          interruptedPomodoro = true;
        }
        session = await createRunningSession(this.ctx, repos, { userId: user.id, taskId, type: 'manual', at });
      }
      await setTaskWorkStatus(this.ctx, repos, taskId, 'in_progress');
      return session;
    });
    if (interruptedPomodoro && this.afterPomodoroInterrupted) {
      try {
        await this.afterPomodoroInterrupted();
      } catch (error) {
        this.ctx.logger.warn('Falha ao atualizar a notificação do Pomodoro', { error: String(error) });
      }
    }
    return session;
  }

  /** Pausa a sessão em execução (se houver). */
  pause(): Promise<TimeSession | null> {
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const running = await repos.sessions.getRunning(user.id);
      if (!running) return null;
      const paused = await pauseSession(this.ctx, repos, running, this.ctx.clock.now().toISOString());
      await setTaskWorkStatus(this.ctx, repos, running.taskId, 'paused');
      return paused;
    });
  }

  /** Retoma a sessão pausada de uma tarefa. */
  resume(taskId: string): Promise<TimeSession> {
    return this.start(taskId);
  }

  /** Encerra uma sessão e registra o tempo. A tarefa NÃO é concluída automaticamente. */
  stop(sessionId: string): Promise<TimeSession> {
    return this.ctx.uow.run(async (repos) => {
      const session = await repos.sessions.getById(sessionId);
      if (!session) throw notFound('Sessão', sessionId);
      const ended = await endSession(this.ctx, repos, session, this.ctx.clock.now().toISOString());
      await setTaskWorkStatus(this.ctx, repos, session.taskId, 'paused');
      return ended;
    });
  }

  /** Sessão em execução ou, se não houver, a pausada mais recente. */
  async getActive(): Promise<ActiveTimer | null> {
    const repos = this.ctx.uow.repos;
    const user = await repos.users.getCurrent();
    if (!user) return null;
    const open = await repos.sessions.listOpen(user.id);
    const session = open.find((s) => s.type === 'manual') ?? null;
    if (!session) return null;
    const task = session.taskId ? await repos.tasks.getById(session.taskId) : null;
    return { session, task, elapsedSeconds: sessionElapsedSeconds(session, this.ctx.clock.now()) };
  }

  /** Sessões abertas (manuais) — útil para listar tarefas pausadas com tempo em aberto. */
  async listOpenManual(): Promise<TimeSession[]> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    if (!user) return [];
    return (await this.ctx.uow.repos.sessions.listOpen(user.id)).filter((s) => s.type === 'manual');
  }

  async getTaskTime(taskId: string): Promise<TaskTimeStats> {
    const repos = this.ctx.uow.repos;
    const task = await repos.tasks.getById(taskId);
    if (!task) throw notFound('Tarefa', taskId);
    const closed = (await repos.sessions.closedWorkSecondsByTask([taskId])).get(taskId) ?? 0;
    const open = await repos.sessions.getOpenForTask(taskId);
    const openWork = open && (open.type === 'manual' || open.type === 'pomodoro_focus') ? open : null;
    return computeTaskTimeStats(task.estimatedMinutes, closed, openWork, this.ctx.clock.now());
  }

  /** Estatísticas de várias tarefas de uma vez (listas). */
  async getTasksTime(tasks: Task[]): Promise<Map<string, TaskTimeStats>> {
    const repos = this.ctx.uow.repos;
    const closed = await repos.sessions.closedWorkSecondsByTask(tasks.map((t) => t.id));
    const user = await repos.users.getCurrent();
    const open = user ? await repos.sessions.listOpen(user.id) : [];
    const now = this.ctx.clock.now();
    const out = new Map<string, TaskTimeStats>();
    for (const task of tasks) {
      const s = open.find((o) => o.taskId === task.id && (o.type === 'manual' || o.type === 'pomodoro_focus')) ?? null;
      out.set(task.id, computeTaskTimeStats(task.estimatedMinutes, closed.get(task.id) ?? 0, s, now));
    }
    return out;
  }

  async listSessions(taskId: string): Promise<(TimeSession & { segments: TimeSegment[]; elapsedSeconds: number })[]> {
    const repos = this.ctx.uow.repos;
    const sessions = await repos.sessions.listByTask(taskId);
    const now = this.ctx.clock.now();
    return Promise.all(
      sessions.map(async (s) => ({
        ...s,
        segments: await repos.sessions.listSegments(s.id),
        elapsedSeconds: sessionElapsedSeconds(s, now),
      })),
    );
  }
}
