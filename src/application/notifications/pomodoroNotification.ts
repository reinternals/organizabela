import { formatClock, toTimeOfDay } from '@/core/dates';
import type { TimerNotificationContent } from '@/domain/providers';
import { nextPhase, PHASE_LABEL, phaseSeconds } from '@/domain/timer/pomodoro';

import type { PomodoroState } from '../timer/pomodoroService';

/** Identificador fixo da notificação do cronômetro: nunca há duas na barra. */
export const POMODORO_ONGOING_ID = 'organizabela-pomodoro';
/** Aviso de fim da pausa (quando o foco termina com o app fechado, a pausa começa sozinha). */
export const POMODORO_ALERT_ID = 'organizabela-pomodoro-alert';

export interface PomodoroNotificationPlan {
  /** O que exibir agora (null = remover). */
  now: TimerNotificationContent | null;
  /** Substituição agendada da mesma notificação no fim da fase atual. */
  atPhaseEnd: { content: TimerNotificationContent; at: Date } | null;
  /** Aviso agendado do fim da pausa seguinte (somente durante o foco). */
  breakEndAlert: { content: TimerNotificationContent; at: Date } | null;
}

const PHASE_ICON = { pomodoro_focus: '🍅', pomodoro_short_break: '☕', pomodoro_long_break: '🌙' } as const;

/**
 * Plano de notificações do Pomodoro a partir do estado persistido (timestamps).
 * O texto usa o horário de término ("termina às 14:25"): continua correto com o app fechado,
 * sem depender de um contador em memória. Pausado, mostra o tempo restante congelado.
 */
export function planPomodoroNotifications(state: PomodoroState, now: Date): PomodoroNotificationPlan {
  const empty: PomodoroNotificationPlan = { now: null, atPhaseEnd: null, breakEndAlert: null };
  if (!state.phase || !state.session || (state.status !== 'running' && state.status !== 'paused')) return empty;

  const phase = state.phase;
  const task = state.task?.title ?? null;
  const label = phase === 'pomodoro_focus' ? `Foco · ciclo ${state.cycle}` : PHASE_LABEL[phase];
  const title = `${PHASE_ICON[phase]} ${label}`;

  if (state.status === 'paused') {
    return {
      ...empty,
      now: {
        title: `⏸ ${label} (pausado)`,
        body: `${task ? `${task} · ` : ''}faltam ${formatClock(state.remainingSeconds)}`,
        actions: ['resume', 'stop'],
        sticky: true,
        alert: false,
      },
    };
  }

  const endsAt = new Date(now.getTime() + state.remainingSeconds * 1000);
  const current: TimerNotificationContent = {
    title,
    body: phase === 'pomodoro_focus'
      ? `${task ? `${task} · ` : ''}termina às ${toTimeOfDay(endsAt)}`
      : `Volte ao foco às ${toTimeOfDay(endsAt)}`,
    actions: ['pause', 'stop'],
    sticky: true,
    alert: false,
  };

  const breakOver: TimerNotificationContent = {
    title: '🍅 Pausa terminou',
    body: task ? `Pronta para mais um foco em "${task}"?` : 'Pronta para o próximo foco?',
    actions: task ? ['focus'] : [],
    sticky: false,
    alert: true,
  };

  if (phase !== 'pomodoro_focus') {
    return { now: current, atPhaseEnd: { content: breakOver, at: endsAt }, breakEndAlert: null };
  }

  // Fim do foco: a pausa começa automaticamente no instante exato (mesma regra do PomodoroService).
  const next = nextPhase(phase, state.cycle, state.config);
  const breakEndsAt = new Date(endsAt.getTime() + phaseSeconds(next.phase, state.config) * 1000);
  return {
    now: current,
    atPhaseEnd: {
      at: endsAt,
      content: {
        title: `${PHASE_ICON[next.phase]} ${PHASE_LABEL[next.phase]}`,
        body: `Foco concluído${task ? ` em "${task}"` : ''}! Pausa até ${toTimeOfDay(breakEndsAt)}.`,
        actions: ['pause', 'stop'],
        sticky: false,
        alert: true,
      },
    },
    breakEndAlert: { content: breakOver, at: breakEndsAt },
  };
}
