import { DomainError } from '@/core/errors';
import type { MessagingProvider, ProviderStatus } from '@/domain/providers';

import type { FetchLike } from '../ai/externalAIProvider';

/**
 * Mock: usado quando nenhum canal externo está configurado. Não finge estar conectado;
 * guarda as mensagens em memória (útil em testes) e informa que o canal está desativado.
 */
export class MockMessagingProvider implements MessagingProvider {
  readonly id = 'mock' as const;
  readonly sent: { text: string; kind: string }[] = [];

  constructor(private readonly reason = 'Nenhum canal externo conectado. Os lembretes locais continuam ativos.') {}

  status(): ProviderStatus {
    return { state: 'disabled', reason: this.reason };
  }

  async send(message: { text: string; kind: 'reminder' | 'daily_summary' | 'task_alert' }) {
    this.sent.push(message);
  }
}

/**
 * Telegram via proxy no backend (Supabase Edge Function `telegram`), que guarda o token do bot.
 * Contrato: POST { text, kind } -> 2xx.
 */
export class TelegramMessagingProvider implements MessagingProvider {
  readonly id = 'telegram' as const;
  private lastError: string | null = null;

  constructor(
    private readonly proxyUrl: string,
    private readonly fetcher: FetchLike = fetch as unknown as FetchLike,
    private readonly headers: Record<string, string> = {},
  ) {}

  status(): ProviderStatus {
    return this.lastError ? { state: 'unavailable', reason: this.lastError } : { state: 'available' };
  }

  async send(message: { text: string; kind: 'reminder' | 'daily_summary' | 'task_alert' }) {
    try {
      const response = await this.fetcher(this.proxyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this.headers },
        body: JSON.stringify(message),
      });
      if (!response.ok) throw new Error(`Telegram respondeu ${response.status}`);
      this.lastError = null;
    } catch (error) {
      this.lastError = 'O Telegram não respondeu na última tentativa.';
      throw error;
    }
  }
}

/**
 * WhatsApp Business Cloud API: somente o contrato (spec §6.12). Não simula conexão,
 * não exige credenciais e não usa APIs não oficiais.
 */
export class WhatsAppMessagingProvider implements MessagingProvider {
  readonly id = 'whatsapp' as const;

  status(): ProviderStatus {
    return { state: 'disabled', reason: 'Integração com WhatsApp Business Cloud API ainda não implementada.' };
  }

  async send(): Promise<void> {
    throw new DomainError('integration_unavailable', 'WhatsApp ainda não está disponível.');
  }
}
