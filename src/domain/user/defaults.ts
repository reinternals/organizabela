import { z } from 'zod';

import { isTimeOfDay } from '@/core/dates';

import { isHexColor, THEME_COLOR_KEYS } from '../appearance/theme';
import { DEFAULT_POMODORO, pomodoroConfigSchema } from '../timer/pomodoro';
import type { UserPreferences } from '../types';

export const DEFAULT_PREFERENCES: UserPreferences = {
  workDays: [1, 2, 3, 4, 5],
  weekStartsOn: 1,
  pomodoro: DEFAULT_POMODORO,
  notifications: {
    enabled: true,
    taskReminderMinutesBefore: 10,
    taskStart: true,
    taskOverdue: true,
    habitReminders: true,
    dailyReview: { enabled: true, time: '21:00' },
    weeklyReview: { enabled: true, weekday: 0, time: '18:00' },
  },
  showAssistantOnDashboard: true,
  appearance: { colors: {} },
};

const time = z.string().refine(isTimeOfDay, 'Horário inválido (use HH:mm).');

export const preferencesSchema = z.object({
  workDays: z.array(z.number().int().min(0).max(6)).max(7),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]),
  pomodoro: pomodoroConfigSchema,
  notifications: z.object({
    enabled: z.boolean(),
    taskReminderMinutesBefore: z.number().int().min(0).max(240),
    taskStart: z.boolean(),
    taskOverdue: z.boolean(),
    habitReminders: z.boolean(),
    dailyReview: z.object({ enabled: z.boolean(), time }),
    weeklyReview: z.object({ enabled: z.boolean(), weekday: z.number().int().min(0).max(6), time }),
  }),
  showAssistantOnDashboard: z.boolean(),
  appearance: z.object({
    colors: z.partialRecord(
      z.enum(THEME_COLOR_KEYS as [string, ...string[]]),
      z.string().refine(isHexColor, 'Cor inválida (use #RRGGBB).'),
    ),
  }),
});

/** Mescla preferências salvas com os padrões (tolerante a versões antigas/corrompidas). */
export function normalizePreferences(raw: unknown): UserPreferences {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<UserPreferences>;
  const merged: UserPreferences = {
    ...DEFAULT_PREFERENCES,
    ...r,
    pomodoro: { ...DEFAULT_PREFERENCES.pomodoro, ...(r.pomodoro ?? {}) },
    notifications: {
      ...DEFAULT_PREFERENCES.notifications,
      ...(r.notifications ?? {}),
      dailyReview: { ...DEFAULT_PREFERENCES.notifications.dailyReview, ...(r.notifications?.dailyReview ?? {}) },
      weeklyReview: { ...DEFAULT_PREFERENCES.notifications.weeklyReview, ...(r.notifications?.weeklyReview ?? {}) },
    },
    // Cores inválidas são descartadas individualmente (nunca derrubam as demais preferências).
    appearance: {
      colors: Object.fromEntries(
        Object.entries(r.appearance?.colors ?? {}).filter(
          ([k, v]) => (THEME_COLOR_KEYS as string[]).includes(k) && typeof v === 'string' && isHexColor(v),
        ),
      ),
    },
  };
  const parsed = preferencesSchema.safeParse(merged);
  return parsed.success ? (parsed.data as UserPreferences) : DEFAULT_PREFERENCES;
}

/** Categorias iniciais (spec §6.8) com a paleta pastel. */
export const DEFAULT_CATEGORIES: { name: string; color: string; icon: string }[] = [
  { name: 'Profissional', color: '#DCD2F5', icon: 'briefcase-outline' },
  { name: 'Financeira', color: '#FFF0C7', icon: 'wallet-outline' },
  { name: 'Pessoal', color: '#F8CDE0', icon: 'heart-outline' },
  { name: 'Estudos', color: '#D5EAF8', icon: 'book-outline' },
  { name: 'Saúde e bem-estar', color: '#D7F0E3', icon: 'leaf-outline' },
  { name: 'Espiritualidade', color: '#EBDDF7', icon: 'sparkles-outline' },
  { name: 'Projetos', color: '#FCE3D3', icon: 'rocket-outline' },
];

export const CATEGORY_COLORS = ['#F8CDE0', '#DCD2F5', '#D5EAF8', '#FFF0C7', '#D7F0E3', '#FCE3D3', '#EBDDF7', '#FCE8EF'];
