import { z } from 'zod';

import type { PomodoroConfig, SessionType } from '../types';

export const DEFAULT_POMODORO: PomodoroConfig = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
};

export const pomodoroConfigSchema = z.object({
  focusMinutes: z.number().int().min(1, 'Foco mínimo: 1 minuto.').max(180, 'Foco máximo: 180 minutos.'),
  shortBreakMinutes: z.number().int().min(1).max(60),
  longBreakMinutes: z.number().int().min(1).max(120),
  cyclesBeforeLongBreak: z.number().int().min(1).max(12),
});

export type PomodoroPhase = 'pomodoro_focus' | 'pomodoro_short_break' | 'pomodoro_long_break';

export const PHASE_LABEL: Record<PomodoroPhase, string> = {
  pomodoro_focus: 'Foco',
  pomodoro_short_break: 'Pausa curta',
  pomodoro_long_break: 'Pausa longa',
};

export function isPomodoroPhase(type: SessionType): type is PomodoroPhase {
  return type === 'pomodoro_focus' || type === 'pomodoro_short_break' || type === 'pomodoro_long_break';
}

export function phaseSeconds(phase: PomodoroPhase, config: PomodoroConfig): number {
  switch (phase) {
    case 'pomodoro_focus':
      return config.focusMinutes * 60;
    case 'pomodoro_short_break':
      return config.shortBreakMinutes * 60;
    case 'pomodoro_long_break':
      return config.longBreakMinutes * 60;
  }
}

/**
 * Próxima fase. Foco n -> pausa (longa quando n é múltiplo de `cyclesBeforeLongBreak`).
 * Pausa n -> foco n+1.
 */
export function nextPhase(
  current: PomodoroPhase,
  cycle: number,
  config: PomodoroConfig,
): { phase: PomodoroPhase; cycle: number } {
  if (current === 'pomodoro_focus') {
    const long = cycle % config.cyclesBeforeLongBreak === 0;
    return { phase: long ? 'pomodoro_long_break' : 'pomodoro_short_break', cycle };
  }
  return { phase: 'pomodoro_focus', cycle: cycle + 1 };
}

export const isBreak = (phase: PomodoroPhase) => phase !== 'pomodoro_focus';
