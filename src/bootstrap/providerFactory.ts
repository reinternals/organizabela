import type { AppConfig } from '@/core/config/appConfig';
import type { AIProvider, MessagingProvider, SyncProvider } from '@/domain/providers';
import type { AppContext } from '@/application/context';

import { ExternalAIProvider } from '@/infrastructure/ai/externalAIProvider';
import { MockMessagingProvider, TelegramMessagingProvider } from '@/infrastructure/messaging/messagingProviders';
import { NoopSyncProvider } from '@/infrastructure/sync/syncProviders';

/**
 * Escolhe as implementações conforme a configuração validada. Qualquer integração ausente
 * ou incompleta cai para a implementação local/noop — o app nunca depende delas para iniciar.
 */
export function selectProviders(config: AppConfig): {
  externalAI: AIProvider | null;
  messaging: MessagingProvider;
  sync: (ctx: AppContext) => SyncProvider;
} {
  const anonHeaders: Record<string, string> =
    config.supabase.anonKey ? { apikey: config.supabase.anonKey, Authorization: `Bearer ${config.supabase.anonKey}` } : {};

  const externalAI =
    config.externalAI.enabled && config.externalAI.proxyUrl
      ? new ExternalAIProvider(config.externalAI.proxyUrl, undefined, anonHeaders)
      : null;

  const messaging =
    config.telegram.enabled && config.telegram.proxyUrl
      ? new TelegramMessagingProvider(config.telegram.proxyUrl, undefined, anonHeaders)
      : new MockMessagingProvider();

  const sync = (ctx: AppContext): SyncProvider => {
    if (config.supabase.enabled) {
      // A sincronização com Supabase está planejada (Fase 8). Até lá, as alterações
      // ficam registradas na fila local e nada é perdido.
      return new NoopSyncProvider(
        ctx.uow.repos.outbox,
        'Sincronização com Supabase ainda não disponível nesta versão. Alterações guardadas localmente.',
      );
    }
    return new NoopSyncProvider(ctx.uow.repos.outbox);
  };

  return { externalAI, messaging, sync };
}
