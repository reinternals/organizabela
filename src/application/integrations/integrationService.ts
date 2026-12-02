import type { AppConfig } from '@/core/config/appConfig';
import type { MessagingProvider, ProviderStatus, SyncProvider, SyncResult } from '@/domain/providers';

import type { AppContext } from '../context';

export interface IntegrationStatus {
  id: 'supabase' | 'externalAI' | 'telegram' | 'whatsapp';
  label: string;
  description: string;
  status: ProviderStatus;
}

function fromConfig(enabled: boolean, reason: string | undefined, runtime?: ProviderStatus): ProviderStatus {
  if (!enabled) return { state: 'disabled', reason: reason ?? 'Integração não configurada.' };
  return runtime ?? { state: 'available' };
}

/** Estado das integrações opcionais e sincronização (spec §3, §6.11, §6.12). */
export class IntegrationService {
  private lastSync: SyncResult | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly config: AppConfig,
    private readonly sync: SyncProvider,
    private readonly messaging: MessagingProvider,
    private readonly aiStatus: () => ProviderStatus,
  ) {}

  get mode() {
    return this.config.mode;
  }

  get warnings() {
    return this.config.warnings;
  }

  list(): IntegrationStatus[] {
    const c = this.config;
    return [
      {
        id: 'supabase',
        label: 'Sincronização (Supabase)',
        description: 'Cópia dos dados na nuvem. Os dados locais continuam sendo a fonte principal.',
        status: fromConfig(c.supabase.enabled, c.supabase.reason, this.sync.status()),
      },
      {
        id: 'externalAI',
        label: 'IA externa',
        description: 'Complementa o assistente local. Sem ela, as sugestões vêm do motor local.',
        status: fromConfig(c.externalAI.enabled, c.externalAI.reason, this.aiStatus()),
      },
      {
        id: 'telegram',
        label: 'Telegram',
        description: 'Lembretes e resumo diário pelo Telegram. Os lembretes locais funcionam sem ele.',
        status: fromConfig(c.telegram.enabled, c.telegram.reason, this.messaging.id === 'telegram' ? this.messaging.status() : undefined),
      },
      {
        id: 'whatsapp',
        label: 'WhatsApp',
        description: 'Preparado para a API oficial do WhatsApp Business (ainda não disponível).',
        status: { state: 'disabled', reason: c.whatsapp.reason ?? 'Ainda não disponível.' },
      },
    ];
  }

  async pendingChanges(): Promise<number> {
    try {
      return await this.ctx.uow.repos.outbox.pendingCount();
    } catch {
      return 0;
    }
  }

  get lastSyncResult() {
    return this.lastSync;
  }

  /** Sincroniza agora (no modo local, apenas informa). Nunca lança erro. */
  async syncNow(): Promise<SyncResult> {
    try {
      this.lastSync = await this.sync.sync();
    } catch (error) {
      this.ctx.logger.warn('Sincronização falhou', { error: String(error) });
      this.lastSync = { pushed: 0, failed: 0, state: 'error', message: 'Não foi possível sincronizar agora. Nada foi perdido.' };
    }
    return this.lastSync;
  }

  /** Envia uma mensagem de teste pelo canal externo, se disponível. */
  async sendTestMessage(): Promise<{ ok: boolean; message: string }> {
    const status = this.messaging.status();
    if (status.state !== 'available') return { ok: false, message: status.reason };
    try {
      await this.messaging.send({ text: 'Olá! Este é um teste do seu assistente. 🎀', kind: 'reminder' });
      return { ok: true, message: 'Mensagem enviada.' };
    } catch (error) {
      this.ctx.logger.warn('Falha no envio de teste', { error: String(error) });
      return { ok: false, message: 'O canal externo não respondeu. Os lembretes locais continuam funcionando.' };
    }
  }
}
