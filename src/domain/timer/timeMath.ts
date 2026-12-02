import { secondsBetween } from '@/core/dates';

import type { Iso, TimeSession } from '../types';

/**
 * Tempo efetivo de uma sessão calculado SOMENTE a partir de timestamps persistidos
 * (spec §6.5): soma dos trechos fechados + trecho aberto até `now`.
 * Nenhum contador em memória participa do cálculo.
 */
export function sessionElapsedSeconds(
  session: Pick<TimeSession, 'status' | 'durationSeconds' | 'openSegmentStartedAt'>,
  now: Date,
): number {
  const open = session.status === 'running' && session.openSegmentStartedAt ? secondsBetween(session.openSegmentStartedAt, now) : 0;
  return session.durationSeconds + open;
}

/** Segundos de um trecho [start, end ?? now) contidos na janela [from, to). */
export function clippedSeconds(start: Iso, end: Iso | null, from: Date, to: Date, now: Date): number {
  const s = Math.max(new Date(start).getTime(), from.getTime());
  const e = Math.min(end ? new Date(end).getTime() : now.getTime(), to.getTime(), now.getTime());
  return e > s ? Math.floor((e - s) / 1000) : 0;
}

export interface TaskTimeStats {
  /** Tempo planejado (estimativa) em segundos. */
  plannedSeconds: number | null;
  /** Total acumulado de trabalho (inclui a sessão em andamento). */
  totalSeconds: number;
  /** Tempo da sessão aberta (em execução ou pausada). */
  currentSessionSeconds: number;
  /** Estimativa restante; null sem estimativa. */
  remainingSeconds: number | null;
  /** Quanto passou da estimativa (0 se dentro). */
  overrunSeconds: number;
}

export function computeTaskTimeStats(
  estimatedMinutes: number | null,
  closedSeconds: number,
  openSession: Pick<TimeSession, 'status' | 'durationSeconds' | 'openSegmentStartedAt'> | null,
  now: Date,
): TaskTimeStats {
  const current = openSession ? sessionElapsedSeconds(openSession, now) : 0;
  // `closedSeconds` já inclui os trechos fechados da sessão aberta; somamos só o trecho em execução.
  const runningPart = openSession ? current - openSession.durationSeconds : 0;
  const total = closedSeconds + runningPart;
  const planned = estimatedMinutes ? estimatedMinutes * 60 : null;
  return {
    plannedSeconds: planned,
    totalSeconds: total,
    currentSessionSeconds: current,
    remainingSeconds: planned === null ? null : Math.max(0, planned - total),
    overrunSeconds: planned === null ? 0 : Math.max(0, total - planned),
  };
}
