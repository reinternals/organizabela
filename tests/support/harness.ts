import { randomUUID } from 'node:crypto';

import type { AppContext } from '@/application/context';
import { ProfileService, type OnboardingInput } from '@/application/profile/profileService';
import { ManualClock } from '@/core/clock';
import { silentLogger } from '@/core/logger';
import type { SqlDatabase } from '@/infrastructure/database/SqlDatabase';
import { runMigrations } from '@/infrastructure/database/migrations';
import { SQLiteUnitOfWork } from '@/infrastructure/repositories';

import { openNodeDatabase } from './nodeSqliteDatabase';

/** Fuso dos testes: America/Sao_Paulo (UTC-3, sem horário de verão). */
export const DEFAULT_NOW = '2026-12-01T12:00:00.000Z'; // terça, 09:00 local

export interface TestEnv {
  db: SqlDatabase;
  clock: ManualClock;
  ctx: AppContext;
}

export async function createTestEnv(opts: { now?: string; dbPath?: string } = {}): Promise<TestEnv> {
  const db = openNodeDatabase(opts.dbPath);
  await runMigrations(db);
  const clock = new ManualClock(opts.now ?? DEFAULT_NOW);
  const ctx: AppContext = { uow: new SQLiteUnitOfWork(db), clock, ids: () => randomUUID(), logger: silentLogger };
  return { db, clock, ctx };
}

export const BASE_ONBOARDING: OnboardingInput = {
  name: 'Isabela',
  timezone: 'America/Sao_Paulo',
  wakeTime: '07:00',
  dayEndTime: '22:00',
  workDays: [1, 2, 3, 4, 5],
};

export async function createOnboardedEnv(opts: { now?: string; onboarding?: Partial<OnboardingInput>; dbPath?: string } = {}) {
  const env = await createTestEnv(opts);
  const profile = new ProfileService(env.ctx);
  const user = await profile.completeOnboarding({ ...BASE_ONBOARDING, ...opts.onboarding });
  return { ...env, profile, user };
}
