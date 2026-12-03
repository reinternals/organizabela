import { invalidState, notFound } from '@/core/errors';
import type { TimerAction } from '@/domain/providers';
import type { Repositories } from '@/domain/ports';
import { isOpen } from '@/domain/tasks/taskRules';
import {
  isBreak,
  isPomodoroPhase,
  nextPhase,
  phaseSeconds,
  type PomodoroPhase,
} from '@/domain/timer/pomodoro';
import { sessionElapsedSeconds } from '@/domain/timer/timeMath';
import type { PomodoroConfig, Task, TimeSession } from '@/domain/types';

import { requireUser, type AppContext } from '../context';
import { createRunningSession, endSession, pauseSession, resumeSession, setTaskWorkStatus } from './sessionOps';

export interface PomodoroState {
  session: TimeSession | null;
  task: Task | null;
  phase: PomodoroPhase | null;
  cycle: number;
  status: 'idle' | 'running' | 'paused' | 'awaiting_focus';
  elapsedSeconds: number;
  remainingSeconds: number;
  plannedSeconds: number;
  /** Quando a fase atual termina (somente em execução). */
  endsAt: string | null;
  config: PomodoroConfig;
}

/**
 * Notificador opcional (notificação do cronômetro na barra do Android). Recebe o estado
 * consolidado após cada mudança. Falhas nunca interrompem o Pomodoro.
 */
export interface PomodoroNotifier {
  pomodoroChanged(state: PomodoroState): Promise<void>;
}

/** Intervalo após uma pausa em que o próximo foco continua o ciclo. */
const CONTINUE_CYCLE_WINDOW_MS = 60 * 60_000;

/**
 * Pomodoro (spec §6.6). Cada fase é uma sessão persistida com duração planejada.
 * - Pausas não contam como tempo de trabalho (tipos *_break).
 * - Ao fim do foco, a pausa começa automaticamente no instante exato em que o foco terminou,
 *   mesmo que o app estivesse fechado; ao fim da pausa, aguarda a usuária iniciar o próximo foco.
 */
export class PomodoroService {
  constructor(
    private readonly ctx: AppContext,
    private readonly notifier?: PomodoroNotifier,
  ) {}

  private async notify(state: PomodoroState) {
    if (!this.notifier) return;
    try {
      await this.notifier.pomodoroChanged(state);
    } catch (error) {
      this.ctx.logger.warn('Falha ao atualizar a notificação do Pomodoro', { error: String(error) });
    }
  }

  /** Recalcula o estado e atualiza a notificação (ex.: tarefa concluída ou cronômetro manual iniciado). */
  async refreshNotification(): Promise<void> {
    if (!this.notifier) return;
    const state = await this.ctx.uow.run((repos) => this.buildState(repos));
    await this.notify(state);
  }

  /** Executa uma ação tocada na notificação (mesmo estado persistido usado pelo app). */
  async handleNotificationAction(action: TimerAction): Promise<PomodoroState> {
    switch (action) {
      case 'pause':
        return this.pause();
      case 'resume':
        return this.resume();
      case 'stop':
        return this.stop();
      case 'focus': {
        const state = await this.getState();
        if (state.status === 'running' || state.status === 'paused') return state;
        const taskId = state.task?.id ?? state.session?.taskId ?? null;
        if (!taskId) return state;
        return this.startFocus(taskId);
      }
    }
  }

  /**
   * Encerra fases que já terminaram, no instante exato do término, encadeando foco -> pausa.
   * Chamado antes de qualquer leitura de estado; o resultado não depende de timers em memória.
   */
  private settledChanges = 0;

  private async settle(repos: Repositories, config: PomodoroConfig, userId: string): Promise<TimeSession | null> {
    const now = this.ctx.clock.now();
    for (let guard = 0; guard < 4; guard++) {
      const running = await repos.sessions.getRunning(userId);
      if (!running || !isPomodoroPhase(running.type) || !running.plannedSeconds || !running.openSegmentStartedAt) {
        return running;
      }
      const remaining = running.plannedSeconds - running.durationSeconds;
      const phaseEnd = new Date(new Date(running.openSegmentStartedAt).getTime() + Math.max(0, remaining) * 1000);
      if (phaseEnd > now) return running;
      this.settledChanges++;

      const endIso = phaseEnd.toISOString();
      await endSession(this.ctx, repos, running, endIso);
      if (running.type === 'pomodoro_focus') {
        const next = nextPhase(running.type, running.pomodoroCycle ?? 1, config);
        await createRunningSession(this.ctx, repos, {
          userId,
          taskId: running.taskId,
          type: next.phase,
          at: endIso,
          plannedSeconds: phaseSeconds(next.phase, config),
          pomodoroCycle: next.cycle,
        });
        await setTaskWorkStatus(this.ctx, repos, running.taskId, 'paused');
      }
    }
    return repos.sessions.getRunning(userId);
  }

  private async buildState(repos: Repositories): Promise<PomodoroState> {
    const user = await requireUser(repos);
    const config = user.preferences.pomodoro;
    await this.settle(repos, config, user.id);
    const now = this.ctx.clock.now();
    const latest = await repos.sessions.getLatestPomodoro(user.id);
    const task = latest?.taskId ? await repos.tasks.getById(latest.taskId) : null;

    if (!latest || !isPomodoroPhase(latest.type)) {
      return { session: null, task: null, phase: null, cycle: 1, status: 'idle', elapsedSeconds: 0, remainingSeconds: 0, plannedSeconds: 0, endsAt: null, config };
    }
    const planned = latest.plannedSeconds ?? phaseSeconds(latest.type, config);
    if (latest.status === 'ended') {
      const recentBreak = isBreak(latest.type) && latest.endedAt && now.getTime() - new Date(latest.endedAt).getTime() < CONTINUE_CYCLE_WINDOW_MS;
      return {
        session: latest,
        task: task && isOpen(task) ? task : null,
        phase: recentBreak ? 'pomodoro_focus' : null,
        cycle: recentBreak ? (latest.pomodoroCycle ?? 1) + 1 : 1,
        status: recentBreak && task && isOpen(task) ? 'awaiting_focus' : 'idle',
        elapsedSeconds: 0,
        remainingSeconds: 0,
        plannedSeconds: 0,
        endsAt: null,
        config,
      };
    }
    const elapsed = Math.min(planned, sessionElapsedSeconds(latest, now));
    const remaining = Math.max(0, planned - elapsed);
    return {
      session: latest,
      task,
      phase: latest.type,
      cycle: latest.pomodoroCycle ?? 1,
      status: latest.status === 'running' ? 'running' : 'paused',
      elapsedSeconds: elapsed,
      remainingSeconds: remaining,
      plannedSeconds: planned,
      endsAt: latest.status === 'running' ? new Date(now.getTime() + remaining * 1000).toISOString() : null,
      config,
    };
  }

  /** Estado atual (já consolidado). Se alguma fase terminou desde a última leitura, atualiza a notificação. */
  async getState(): Promise<PomodoroState> {
    const before = this.settledChanges;
    const state = await this.ctx.uow.run((repos) => this.buildState(repos));
    if (this.settledChanges !== before) await this.notify(state);
    return state;
  }

  /** Inicia um foco para a tarefa. Continua o ciclo se a última pausa terminou há pouco. */
  async startFocus(taskId: string): Promise<PomodoroState> {
    const state = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const config = user.preferences.pomodoro;
      const task = await repos.tasks.getById(taskId);
      if (!task) throw notFound('Tarefa', taskId);
      if (!isOpen(task)) throw invalidState('Reabra a tarefa para focar nela.');
      await this.settle(repos, config, user.id);
      const at = this.ctx.clock.now().toISOString();

      // Continua o ciclo se a pausa terminou recentemente.
      const latest = await repos.sessions.getLatestPomodoro(user.id);
      let cycle = 1;
      if (latest && isBreak(latest.type as PomodoroPhase) && latest.endedAt &&
        this.ctx.clock.now().getTime() - new Date(latest.endedAt).getTime() < CONTINUE_CYCLE_WINDOW_MS) {
        cycle = (latest.pomodoroCycle ?? 1) + 1;
      }

      // Encerra qualquer Pomodoro aberto e pausa o cronômetro manual em execução.
      for (const open of await repos.sessions.listOpen(user.id)) {
        if (isPomodoroPhase(open.type)) {
          await endSession(this.ctx, repos, open, at);
          if (open.taskId !== taskId) await setTaskWorkStatus(this.ctx, repos, open.taskId, 'paused');
        } else if (open.status === 'running') {
          await pauseSession(this.ctx, repos, open, at);
          if (open.taskId !== taskId) await setTaskWorkStatus(this.ctx, repos, open.taskId, 'paused');
        }
      }
      // Sessão manual pausada desta tarefa: encerrada para não haver duas sessões abertas na tarefa.
      const openForTask = await repos.sessions.getOpenForTask(taskId);
      if (openForTask) await endSession(this.ctx, repos, openForTask, at);

      await createRunningSession(this.ctx, repos, {
        userId: user.id,
        taskId,
        type: 'pomodoro_focus',
        at,
        plannedSeconds: phaseSeconds('pomodoro_focus', config),
        pomodoroCycle: cycle,
      });
      await setTaskWorkStatus(this.ctx, repos, taskId, 'in_progress');
      return this.buildState(repos);
    });
    await this.notify(state);
    return state;
  }

  async pause(): Promise<PomodoroState> {
    const state = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const running = await this.settle(repos, user.preferences.pomodoro, user.id);
      if (running && isPomodoroPhase(running.type)) {
        await pauseSession(this.ctx, repos, running, this.ctx.clock.now().toISOString());
        if (running.type === 'pomodoro_focus') await setTaskWorkStatus(this.ctx, repos, running.taskId, 'paused');
      }
      return this.buildState(repos);
    });
    await this.notify(state);
    return state;
  }

  async resume(): Promise<PomodoroState> {
    const state = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const latest = await repos.sessions.getLatestPomodoro(user.id);
      if (!latest || latest.status !== 'paused') return this.buildState(repos);
      const at = this.ctx.clock.now().toISOString();
      const running = await repos.sessions.getRunning(user.id);
      if (running) {
        await pauseSession(this.ctx, repos, running, at);
        await setTaskWorkStatus(this.ctx, repos, running.taskId, 'paused');
      }
      await resumeSession(this.ctx, repos, latest, at);
      if (latest.type === 'pomodoro_focus') await setTaskWorkStatus(this.ctx, repos, latest.taskId, 'in_progress');
      return this.buildState(repos);
    });
    await this.notify(state);
    return state;
  }

  /** Pula a fase atual: foco -> pausa (automática); pausa -> aguarda próximo foco. */
  async skip(): Promise<PomodoroState> {
    const state = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const config = user.preferences.pomodoro;
      await this.settle(repos, config, user.id);
      const latest = await repos.sessions.getLatestPomodoro(user.id);
      if (!latest || latest.status === 'ended' || !isPomodoroPhase(latest.type)) return this.buildState(repos);
      const at = this.ctx.clock.now().toISOString();
      await endSession(this.ctx, repos, latest, at);
      if (latest.type === 'pomodoro_focus') {
        const running = await repos.sessions.getRunning(user.id);
        if (running) {
          await pauseSession(this.ctx, repos, running, at);
          await setTaskWorkStatus(this.ctx, repos, running.taskId, 'paused');
        }
        const next = nextPhase(latest.type, latest.pomodoroCycle ?? 1, config);
        await createRunningSession(this.ctx, repos, {
          userId: user.id,
          taskId: latest.taskId,
          type: next.phase,
          at,
          plannedSeconds: phaseSeconds(next.phase, config),
          pomodoroCycle: next.cycle,
        });
        await setTaskWorkStatus(this.ctx, repos, latest.taskId, 'paused');
      }
      return this.buildState(repos);
    });
    await this.notify(state);
    return state;
  }

  /** Encerra o Pomodoro atual sem iniciar a próxima fase. */
  async stop(): Promise<PomodoroState> {
    const state = await this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      await this.settle(repos, user.preferences.pomodoro, user.id);
      const latest = await repos.sessions.getLatestPomodoro(user.id);
      if (latest && latest.status !== 'ended') {
        await endSession(this.ctx, repos, latest, this.ctx.clock.now().toISOString());
        await setTaskWorkStatus(this.ctx, repos, latest.taskId, 'paused');
      }
      const s = await this.buildState(repos);
      return { ...s, status: 'idle' as const, phase: null };
    });
    await this.notify(state);
    return state;
  }
}
