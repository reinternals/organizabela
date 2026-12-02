import type { NotificationPermission, NotificationProvider } from '@/domain/providers';

/** Para plataformas sem notificações locais (ex.: web). O app segue funcionando normalmente. */
export class NoopNotificationProvider implements NotificationProvider {
  readonly id = 'noop';

  async getPermission(): Promise<NotificationPermission> {
    return 'unsupported';
  }

  async requestPermission(): Promise<NotificationPermission> {
    return 'unsupported';
  }

  async schedule(): Promise<string> {
    throw new Error('Notificações não suportadas nesta plataforma.');
  }

  async cancel(): Promise<void> {}

  async cancelAll(): Promise<void> {}
}
