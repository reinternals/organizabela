import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type {
  LocalNotificationRequest,
  NotificationPermission,
  NotificationProvider,
} from '@/domain/providers';

const CHANNEL_ID = 'lembretes';

function mapPermission(status: Notifications.NotificationPermissionsStatus): NotificationPermission {
  if (status.granted) return 'granted';
  // eslint-disable-next-line import/namespace -- reexportado via `export *` (falso positivo do plugin)
  if (status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  if (status.status === 'denied') return 'denied';
  return 'undetermined';
}

/** Notificações locais via expo-notifications (funcionam no Expo Go e offline). */
export class ExpoNotificationProvider implements NotificationProvider {
  readonly id = 'expo-local';
  private channelReady: Promise<void> | null = null;
  /** Canal próprio criado com sucesso; senão o Android usa o canal padrão ("Miscellaneous"). */
  private channelOk = false;

  constructor() {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }

  /**
   * Android 8+: canal recomendado; no Android 13+ o pedido de permissão só aparece após existir um canal.
   * Configuração mínima (nome, importância, descrição): opções extras já causaram NullPointerException
   * no módulo nativo do Expo Go. Se ainda assim falhar, seguimos sem canal próprio — o Android usa o
   * canal padrão e o app continua agendando lembretes. Tenta uma vez por sessão do app.
   */
  private ensureChannel(): Promise<void> {
    if (Platform.OS !== 'android') return Promise.resolve();
    this.channelReady ??= Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Lembretes',
      description: 'Lembretes de tarefas, hábitos, revisões e Pomodoro',
      // eslint-disable-next-line import/namespace -- reexportado via `export *` (falso positivo do plugin)
      importance: Notifications.AndroidImportance.HIGH,
    })
      .then(() => {
        this.channelOk = true;
      })
      .catch((error: unknown) => {
        this.channelOk = false;
        console.warn('[notificações] canal próprio indisponível; usando o canal padrão do Android', String(error));
      });
    return this.channelReady;
  }

  async getPermission(): Promise<NotificationPermission> {
    await this.ensureChannel();
    return mapPermission(await Notifications.getPermissionsAsync());
  }

  async requestPermission(): Promise<NotificationPermission> {
    await this.ensureChannel();
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    return mapPermission(
      await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } }),
    );
  }

  async schedule(request: LocalNotificationRequest): Promise<string> {
    await this.ensureChannel();
    const channel = Platform.OS === 'android' && this.channelOk ? { channelId: CHANNEL_ID } : {};
    let trigger: Notifications.NotificationTriggerInput;
    switch (request.trigger.type) {
      case 'date':
        trigger = { type: Notifications.SchedulableTriggerInputTypes.DATE, date: request.trigger.date, ...channel };
        break;
      case 'daily':
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: request.trigger.hour,
          minute: request.trigger.minute,
          ...channel,
        };
        break;
      case 'weekly':
        trigger = {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          // expo-notifications: 1 = domingo ... 7 = sábado
          weekday: request.trigger.weekday + 1,
          hour: request.trigger.hour,
          minute: request.trigger.minute,
          ...channel,
        };
        break;
    }
    return Notifications.scheduleNotificationAsync({
      content: { title: request.title, body: request.body, data: request.data ?? {} },
      trigger,
    });
  }

  cancel(externalId: string): Promise<void> {
    return Notifications.cancelScheduledNotificationAsync(externalId);
  }

  cancelAll(): Promise<void> {
    return Notifications.cancelAllScheduledNotificationsAsync();
  }
}
