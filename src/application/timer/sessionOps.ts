import { secondsBetween } from '@/core/dates';
import type { Repositories } from '@/domain/ports';
import { isOpen } from '@/domain/tasks/taskRules';
import { isWorkSession, type SessionType, type TaskStatus, type TimeSession } from '@/domain/types';

import { addHistory, type AppContext } from '../context';

/*
 * Operações atômicas sobre sessões de tempo, sempre executadas dentro de uma transação.
 * O tempo é derivado de timestamps persistidos (segmentos): pausar/encerrar fecha o
 * segmento aberto e acumula seus segundos em `duration_seconds`.
 */

/** Fecha o segmento aberto em `at` e devolve quantos segundos ele somou. */
async function closeSegment(repos: Repositories, session: TimeSession, at: string): Promise<number> {
  const closed = await repos.sessions.closeOpenSegment(session.id, at);
  return closed && closed.endedAt ? secondsBetween(closed.startedAt, closed.endedAt) : 0;
}

export async function pauseSession(ctx: AppContext, repos: Repositories, session: TimeSession, at: string): Promise<TimeSession> {
  if (session.status !== 'running') return session;
  const added = await closeSegment(repos, session, at);
  const updated: TimeSession = {
    ...session,
    status: 'paused',
    pausedAt: at,
    durationSeconds: session.durationSeconds + added,
    openSegmentStartedAt: null,
    updatedAt: ctx.clock.now().toISOString(),
  };
  await repos.sessions.update(updated);
  return updated;
}

export async function resumeSession(ctx: AppContext, repos: Repositories, session: TimeSession, at: string): Promise<TimeSession> {
  if (session.status !== 'paused') return session;
  await repos.sessions.openSegment({ id: ctx.ids(), sessionId: session.id, startedAt: at, endedAt: null });
  const updated: TimeSession = {
    ...session,
    status: 'running',
    pausedAt: null,
    openSegmentStartedAt: at,
    updatedAt: ctx.clock.now().toISOString(),
  };
  await repos.sessions.update(updated);
  return updated;
}

export async function endSession(ctx: AppContext, repos: Repositories, session: TimeSession, at: string): Promise<TimeSession> {
  if (session.status === 'ended') return session;
  const added = session.status === 'running' ? await closeSegment(repos, session, at) : 0;
  const updated: TimeSession = {
    ...session,
    status: 'ended',
    pausedAt: null,
    endedAt: at,
    durationSeconds: session.durationSeconds + added,
    openSegmentStartedAt: null,
    updatedAt: ctx.clock.now().toISOString(),
  };
  await repos.sessions.update(updated);
  if (session.taskId && isWorkSession(session.type) && updated.durationSeconds > 0) {
    await addHistory(ctx, repos, session.taskId, 'time_logged', null, {
      sessionId: session.id,
      type: session.type,
      seconds: updated.durationSeconds,
    });
  }
  return updated;
}

export async function createRunningSession(
  ctx: AppContext,
  repos: Repositories,
  params: {
    userId: string;
    taskId: string | null;
    type: SessionType;
    at: string;
    plannedSeconds?: number | null;
    pomodoroCycle?: number | null;
  },
): Promise<TimeSession> {
  const session: TimeSession = {
    id: ctx.ids(),
    userId: params.userId,
    taskId: params.taskId,
    type: params.type,
    status: 'running',
    startedAt: params.at,
    pausedAt: null,
    endedAt: null,
    durationSeconds: 0,
    plannedSeconds: params.plannedSeconds ?? null,
    pomodoroCycle: params.pomodoroCycle ?? null,
    notes: null,
    openSegmentStartedAt: params.at,
    createdAt: ctx.clock.now().toISOString(),
    updatedAt: ctx.clock.now().toISOString(),
  };
  await repos.sessions.insert(session);
  await repos.sessions.openSegment({ id: ctx.ids(), sessionId: session.id, startedAt: params.at, endedAt: null });
  return session;
}

/** Ajusta o status da tarefa ao estado do cronômetro (somente se ela estiver aberta). */
export async function setTaskWorkStatus(ctx: AppContext, repos: Repositories, taskId: string | null, status: TaskStatus) {
  if (!taskId) return;
  const task = await repos.tasks.getById(taskId);
  if (!task || !isOpen(task) || task.status === status) return;
  await repos.tasks.update({ ...task, status, updatedAt: ctx.clock.now().toISOString() });
  await addHistory(ctx, repos, taskId, 'status_changed', task.status, status);
}

/** Encerra qualquer sessão aberta da tarefa (ao concluir/cancelar/excluir). */
export async function endOpenSessionsForTask(ctx: AppContext, repos: Repositories, taskId: string, at: string) {
  const open = await repos.sessions.getOpenForTask(taskId);
  if (open) await endSession(ctx, repos, open, at);
}
