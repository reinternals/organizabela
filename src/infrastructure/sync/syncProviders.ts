import type { ProviderStatus, SyncProvider, SyncResult } from '@/domain/providers';
import type { SyncOutboxRepository } from '@/domain/ports';

/**
 * Modo local: nada é enviado. As alterações continuam registradas em `sync_outbox`
 * (via gatilhos SQLite) e poderão ser enviadas quando a sincronização for habilitada.
 */
export class NoopSyncProvider implements SyncProvider {
  readonly id = 'noop' as const;

  constructor(
    private readonly outbox: SyncOutboxRepository,
    private readonly reason = 'Sincronização desativada: seus dados ficam somente neste aparelho.',
  ) {}

  status(): ProviderStatus {
    return { state: 'disabled', reason: this.reason };
  }

  async sync(): Promise<SyncResult> {
    const pending = await this.outbox.pendingCount();
    return {
      pushed: 0,
      failed: 0,
      state: 'disabled',
      message: pending > 0 ? `${pending} alteração(ões) guardadas localmente.` : 'Tudo salvo neste aparelho.',
    };
  }
}
