import { randomUUID } from 'node:crypto';

import { createServices, type Services } from '@/bootstrap/services';
import { selectProviders } from '@/bootstrap/providerFactory';
import { ManualClock } from '@/core/clock';
import { loadConfig, type RawEnv } from '@/core/config/appConfig';
import { silentLogger } from '@/core/logger';
import type {
  AIProvider,
  LocalNotificationRequest,
  NotificationPermission,
  NotificationProvider,
  PlanningContext,
  ProviderStatus,
  SuggestionDraft,
  TimerAction,
  TimerNotificationContent,
} from '@/domain/providers';
import { runMigrations } from '@/infrastructure/database/migrations';

import { BASE_ONBOARDING, DEFAULT_NOW } from './harness';
import { openNodeDatabase } from './nodeSqliteDatabase';

/** Provider de notificações em memória, com permissão configurável e falha opcional. */
export class FakeNotificationProvider implements NotificationProvider {
  readonly id = 'fake';
  permission: NotificationPermission = 'granted';
  fail = false;
  readonly scheduled = new Map<string, LocalNotificationRequest>();
  private seq = 0;

  async getPermission() {
    return this.permission;
  }

  async requestPermission() {
    return this.permission;
  }

  async schedule(request: LocalNotificationRequest) {
    if (this.fail) throw new Error('falha simulada');
    const id = `n${++this.seq}`;
    this.scheduled.set(id, request);
    return id;
  }

  async cancel(id: string) {
    this.scheduled.delete(id);
    this.timerScheduled.delete(id);
  }

  async cancelAll() {
    this.scheduled.clear();
    this.timerScheduled.clear();
  }

  /** Notificações exibidas agora na barra (por identificador fixo). */
  readonly presented = new Map<string, TimerNotificationContent>();
  /** Substituições agendadas (identificador -> conteúdo e instante). */
  readonly timerScheduled = new Map<string, { content: TimerNotificationContent; at: Date }>();
  presentCalls = 0;
  private actionListeners: ((a: TimerAction) => void)[] = [];

  async present(identifier: string, content: TimerNotificationContent) {
    this.presentCalls++;
    this.presented.set(identifier, content);
  }

  async scheduleAt(identifier: string, content: TimerNotificationContent, at: Date) {
    this.timerScheduled.set(identifier, { content, at });
  }

  async dismiss(identifier: string) {
    this.presented.delete(identifier);
    this.timerScheduled.delete(identifier);
  }

  onTimerAction(listener: (a: TimerAction) => void) {
    this.actionListeners.push(listener);
    return () => {
      this.actionListeners = this.actionListeners.filter((l) => l !== listener);
    };
  }

  /** Simula o toque em um botão da notificação com o app aberto. */
  tap(action: TimerAction) {
    for (const l of this.actionListeners) l(action);
  }
}

/** IA externa simulada: devolve rascunhos fixos, falha ou demora. */
export class FakeAIProvider implements AIProvider {
  readonly id = 'external' as const;
  mode: 'ok' | 'fail' | 'hang' = 'ok';
  drafts: SuggestionDraft[] = [];
  lastContext: PlanningContext | null = null;

  status(): ProviderStatus {
    return { state: 'available' };
  }

  async suggest(context: PlanningContext) {
    this.lastContext = context;
    if (this.mode === 'fail') throw new Error('rede indisponível');
    if (this.mode === 'hang') return new Promise<SuggestionDraft[]>(() => {});
    return this.drafts;
  }
}

export interface TestApp {
  services: Services;
  clock: ManualClock;
  notifications: FakeNotificationProvider;
}

const openDatabases: { close(): Promise<void> }[] = [];

/** Fecha todos os bancos abertos (necessário no Windows antes de apagar arquivos). */
export async function closeTestDatabases() {
  while (openDatabases.length) await openDatabases.pop()!.close();
}

/** Monta o app completo (mesma composição do aparelho) sobre SQLite real. */
export async function createTestApp(
  opts: { now?: string; env?: RawEnv; ai?: AIProvider | null; onboard?: boolean; dbPath?: string } = {},
): Promise<TestApp> {
  const db = openNodeDatabase(opts.dbPath);
  openDatabases.push(db);
  await runMigrations(db);
  const clock = new ManualClock(opts.now ?? DEFAULT_NOW);
  const notifications = new FakeNotificationProvider();
  const config = loadConfig(opts.env ?? {});
  const providers = selectProviders(config);
  const services = createServices({
    db,
    config,
    clock,
    ids: () => randomUUID(),
    logger: silentLogger,
    notificationProvider: notifications,
    externalAI: opts.ai === undefined ? providers.externalAI : opts.ai,
    messaging: providers.messaging,
    sync: providers.sync,
  });
  if (opts.onboard !== false) await services.profile.completeOnboarding(BASE_ONBOARDING);
  return { services, clock, notifications };
}
