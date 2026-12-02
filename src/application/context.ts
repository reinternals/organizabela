import type { Clock } from '@/core/clock';
import { notFound } from '@/core/errors';
import type { IdGenerator } from '@/core/ids';
import type { Logger } from '@/core/logger';
import type { Repositories, UnitOfWork } from '@/domain/ports';
import type { TaskHistoryEvent, User } from '@/domain/types';

/**
 * Dependências comuns dos serviços de aplicação.
 *
 * Regra de concorrência: dentro de `uow.run(fn)`, use APENAS os repositórios recebidos por `fn`.
 * Usar `uow.repos` ou chamar outro `uow.run` dentro de uma transação causaria espera eterna
 * (o banco é serializado).
 */
export interface AppContext {
  uow: UnitOfWork;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
}

export const nowIso = (ctx: AppContext) => ctx.clock.now().toISOString();

export async function requireUser(repos: Repositories): Promise<User> {
  const user = await repos.users.getCurrent();
  if (!user) throw notFound('Perfil', 'current');
  return user;
}

export async function addHistory(
  ctx: AppContext,
  repos: Repositories,
  taskId: string,
  eventType: TaskHistoryEvent,
  oldValue: unknown,
  newValue: unknown,
): Promise<void> {
  const ser = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));
  await repos.taskHistory.add({
    id: ctx.ids(),
    taskId,
    eventType,
    oldValue: ser(oldValue),
    newValue: ser(newValue),
    createdAt: nowIso(ctx),
  });
}
