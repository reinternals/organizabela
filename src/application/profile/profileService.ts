import { z } from 'zod';

import { isTimeOfDay } from '@/core/dates';
import { DomainError, notFound, validationError } from '@/core/errors';
import { checkThemeContrast, normalizeHex, resolveThemeColors, THEME_COLOR_KEYS } from '@/domain/appearance/theme';
import { CATEGORY_COLORS, DEFAULT_CATEGORIES, DEFAULT_PREFERENCES, preferencesSchema } from '@/domain/user/defaults';
import type { Category, RoutineItemKind, ThemeColorKey, User, UserPreferences } from '@/domain/types';

import { nowIso, requireUser, type AppContext } from '../context';

const time = z.string().refine(isTimeOfDay, 'Horário inválido (use HH:mm).');

export const onboardingSchema = z.object({
  name: z.string().trim().min(1, 'Como podemos te chamar?').max(80),
  timezone: z.string().min(1).default('America/Sao_Paulo'),
  wakeTime: time,
  dayEndTime: time,
  workDays: z.array(z.number().int().min(0).max(6)).min(1, 'Escolha pelo menos um dia.'),
  /** Nomes das categorias padrão escolhidas. */
  categories: z.array(z.string()).default(DEFAULT_CATEGORIES.map((c) => c.name)),
  customCategories: z.array(z.string().trim().min(1).max(40)).default([]),
  fixedBlocks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(120),
        kind: z.enum(['activity', 'rest', 'meal', 'commitment', 'habit']),
        startTime: time,
        endTime: time,
        weekdays: z.array(z.number().int().min(0).max(6)).min(1),
      }),
    )
    .default([]),
  notificationsEnabled: z.boolean().default(true),
  dailyReviewTime: time.default('21:00'),
});

export type OnboardingInput = z.input<typeof onboardingSchema>;

export const categorySchema = z.object({
  name: z.string().trim().min(1, 'Informe um nome.').max(40, 'Nome muito longo.'),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor inválida.'),
  icon: z.string().min(1).max(40),
});

function firstIssue(error: z.ZodError): DomainError {
  const issue = error.issues[0];
  return validationError(issue?.message ?? 'Dados inválidos.', { field: issue?.path.join('.') });
}

/** Perfil local (spec §6.1): não exige cadastro remoto. */
export class ProfileService {
  constructor(private readonly ctx: AppContext) {}

  getProfile(): Promise<User | null> {
    return this.ctx.uow.repos.users.getCurrent();
  }

  async hasCompletedOnboarding(): Promise<boolean> {
    const user = await this.getProfile();
    return !!user?.onboardingCompleted;
  }

  /** Cria o perfil, categorias e (opcional) uma rotina com horários fixos, em uma única transação. */
  completeOnboarding(input: OnboardingInput): Promise<User> {
    const parsed = onboardingSchema.safeParse(input);
    if (!parsed.success) return Promise.reject(firstIssue(parsed.error));
    const v = parsed.data;
    if (v.dayEndTime === v.wakeTime) {
      return Promise.reject(validationError('O fim do dia precisa ser diferente do horário de acordar.'));
    }
    for (const b of v.fixedBlocks) {
      if (b.endTime <= b.startTime) return Promise.reject(validationError(`"${b.title}": o fim precisa ser depois do início.`));
    }

    return this.ctx.uow.run(async (repos) => {
      if (await repos.users.getCurrent()) throw new DomainError('conflict', 'O perfil já foi criado.');
      const now = nowIso(this.ctx);
      const user: User = {
        id: this.ctx.ids(),
        name: v.name,
        email: null,
        timezone: v.timezone,
        wakeTime: v.wakeTime,
        dayEndTime: v.dayEndTime,
        preferences: {
          ...DEFAULT_PREFERENCES,
          workDays: [...new Set(v.workDays)].sort(),
          notifications: {
            ...DEFAULT_PREFERENCES.notifications,
            enabled: v.notificationsEnabled,
            dailyReview: { enabled: v.notificationsEnabled, time: v.dailyReviewTime },
          },
        },
        onboardingCompleted: true,
        createdAt: now,
        updatedAt: now,
      };
      await repos.users.insert(user);

      const chosen = DEFAULT_CATEGORIES.filter((c) => v.categories.includes(c.name));
      const custom = v.customCategories
        .filter((name) => !chosen.some((c) => c.name.toLowerCase() === name.toLowerCase()))
        .map((name, i) => ({ name, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length]!, icon: 'pricetag-outline' }));
      for (const c of [...chosen, ...custom]) {
        await repos.categories.insert({ id: this.ctx.ids(), userId: user.id, ...c, isActive: true, createdAt: now, updatedAt: now });
      }

      if (v.fixedBlocks.length > 0) {
        const routineId = this.ctx.ids();
        await repos.routines.insert({
          id: routineId,
          userId: user.id,
          name: 'Minha semana',
          recurrenceType: 'weekly',
          active: true,
          startDate: null,
          endDate: null,
          createdAt: now,
          updatedAt: now,
        });
        for (const b of v.fixedBlocks) {
          for (const weekday of [...new Set(b.weekdays)]) {
            await repos.routines.insertItem({
              id: this.ctx.ids(),
              routineId,
              taskId: null,
              title: b.title,
              kind: b.kind as RoutineItemKind,
              categoryId: null,
              weekday,
              startTime: b.startTime,
              endTime: b.endTime,
              isFixed: true,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
      }
      return user;
    });
  }

  updateProfile(input: { name: string; wakeTime: string; dayEndTime: string; email?: string | null }): Promise<User> {
    const schema = z.object({
      name: z.string().trim().min(1, 'Informe seu nome.').max(80),
      wakeTime: time,
      dayEndTime: time,
      email: z.email('E-mail inválido.').nullable().optional(),
    });
    const parsed = schema.safeParse(input);
    if (!parsed.success) return Promise.reject(firstIssue(parsed.error));
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const updated: User = {
        ...user,
        name: parsed.data.name,
        wakeTime: parsed.data.wakeTime,
        dayEndTime: parsed.data.dayEndTime,
        email: parsed.data.email === undefined ? user.email : parsed.data.email,
        updatedAt: nowIso(this.ctx),
      };
      await repos.users.update(updated);
      return updated;
    });
  }

  updatePreferences(patch: Partial<UserPreferences>): Promise<User> {
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const merged = { ...user.preferences, ...patch };
      const parsed = preferencesSchema.safeParse(merged);
      if (!parsed.success) throw firstIssue(parsed.error);
      const updated: User = { ...user, preferences: parsed.data as UserPreferences, updatedAt: nowIso(this.ctx) };
      await repos.users.update(updated);
      return updated;
    });
  }

  /**
   * Salva as cores personalizadas. Valida o formato e o contraste mínimo de todas as
   * combinações usadas na interface: uma paleta ilegível não é aceita.
   * Objeto vazio = paleta original.
   */
  updateAppearance(colors: Partial<Record<ThemeColorKey, string>>): Promise<User> {
    const clean: Partial<Record<ThemeColorKey, string>> = {};
    for (const [key, value] of Object.entries(colors)) {
      if (!(THEME_COLOR_KEYS as string[]).includes(key) || !value) continue;
      const hex = normalizeHex(value);
      if (!hex) return Promise.reject(validationError(`Cor inválida: ${value}. Use o formato #RRGGBB.`));
      clean[key as ThemeColorKey] = hex;
    }
    const issues = checkThemeContrast(resolveThemeColors(clean));
    if (issues.length > 0) {
      return Promise.reject(validationError(`Contraste insuficiente. ${issues[0]!.message}`, { issues }));
    }
    return this.updatePreferences({ appearance: { colors: clean } });
  }

  // ------------------------------------------------------------------ categorias

  async listCategories(includeInactive = false): Promise<Category[]> {
    const user = await this.getProfile();
    if (!user) return [];
    return this.ctx.uow.repos.categories.listByUser(user.id, includeInactive);
  }

  createCategory(input: { name: string; color: string; icon?: string }): Promise<Category> {
    const parsed = categorySchema.safeParse({ icon: 'pricetag-outline', ...input });
    if (!parsed.success) return Promise.reject(firstIssue(parsed.error));
    return this.ctx.uow.run(async (repos) => {
      const user = await requireUser(repos);
      const existing = await repos.categories.listByUser(user.id, true);
      if (existing.some((c) => c.name.toLowerCase() === parsed.data.name.toLowerCase())) {
        throw new DomainError('conflict', 'Já existe uma categoria com esse nome.');
      }
      const now = nowIso(this.ctx);
      const category: Category = { id: this.ctx.ids(), userId: user.id, ...parsed.data, isActive: true, createdAt: now, updatedAt: now };
      await repos.categories.insert(category);
      return category;
    });
  }

  updateCategory(id: string, input: { name: string; color: string; icon: string; isActive: boolean }): Promise<Category> {
    const parsed = categorySchema.safeParse(input);
    if (!parsed.success) return Promise.reject(firstIssue(parsed.error));
    return this.ctx.uow.run(async (repos) => {
      const current = await repos.categories.getById(id);
      if (!current) throw notFound('Categoria', id);
      const others = await repos.categories.listByUser(current.userId, true);
      if (others.some((c) => c.id !== id && c.name.toLowerCase() === parsed.data.name.toLowerCase())) {
        throw new DomainError('conflict', 'Já existe uma categoria com esse nome.');
      }
      const updated: Category = { ...current, ...parsed.data, isActive: input.isActive, updatedAt: nowIso(this.ctx) };
      await repos.categories.update(updated);
      return updated;
    });
  }
}
