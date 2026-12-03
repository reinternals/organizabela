import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  isTimerAction,
  type LocalNotificationRequest,
  type NotificationPermission,
  type NotificationProvider,
  type TimerAction,
  type TimerNotificationContent,
} from '@/domain/providers';

const CHANNEL_ID = 'lembretes';
/** Canal silencioso para o cronômetro (atualizações sem som). */
const TIMER_CHANNEL_ID = 'cronometro';
const TIMER_KIND = 'pomodoro_timer';

const ACTION_TITLE: Record<TimerAction, string> = {
  pause: 'Pausar',
  resume: 'Retomar',
  stop: 'Encerrar',
  focus: 'Próximo foco',
};

/** Categoria (conjunto de botões) por combinação de ações. */
const CATEGORIES: Record<string, TimerAction[]> = {
  timer_running: ['pause', 'stop'],
  timer_paused: ['resume', 'stop'],
  timer_done: ['focus'],
};

function categoryFor(actions: TimerAction[]): string | undefined {
  const key = actions.join(',');
  return Object.keys(CATEGORIES).find((c) => CATEGORIES[c]!.join(',') === key);
}

function mapPermission(status: Notifications.NotificationPermissionsStatus): NotificationPermission {
  if (status.granted) return 'granted';
  // eslint-disable-next-line import/namespace -- reexportado via `export *` (falso positivo do plugin)
  if (status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  if (status.status === 'denied') return 'denied';
  return 'undetermined';
}

/** Notificações locais via expo-notifications (funcionam offline). */
export class ExpoNotificationProvider implements NotificationProvider {
  readonly id = 'expo-local';
  private channelReady: Promise<void> | null = null;
  /** Canal próprio criado com sucesso; senão o Android usa o canal padrão ("Miscellaneous"). */
  private channelOk = false;
  private timerChannelOk = false;
  private categoriesReady: Promise<void> | null = null;

  constructor() {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data as Record<string, unknown> | undefined;
        // Cronômetro com o app aberto: fica só na barra, sem banner nem som.
        const quietTimer = data?.kind === TIMER_KIND && data?.alert !== 'true';
        return {
          shouldShowBanner: !quietTimer,
          shouldShowList: true,
          shouldPlaySound: !quietTimer,
          shouldSetBadge: false,
        };
      },
    });
  }

  /**
   * Android 8+: canais recomendados; no Android 13+ o pedido de permissão só aparece após existir um canal.
   * Configuração mínima (nome, importância, descrição): opções extras já causaram NullPointerException
   * no módulo nativo do Expo Go. Se ainda assim falhar, seguimos com o canal padrão.
   */
  private ensureChannel(): Promise<void> {
    if (Platform.OS !== 'android') return Promise.resolve();
    this.channelReady ??= (async () => {
      try {
        await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
          name: 'Lembretes',
          description: 'Lembretes de tarefas, hábitos, revisões e fim das fases do Pomodoro',
          // eslint-disable-next-line import/namespace -- reexportado via `export *` (falso positivo do plugin)
          importance: Notifications.AndroidImportance.HIGH,
        });
        this.channelOk = true;
      } catch (error) {
        console.warn('[notificações] canal próprio indisponível; usando o canal padrão do Android', String(error));
      }
      try {
        await Notifications.setNotificationChannelAsync(TIMER_CHANNEL_ID, {
          name: 'Cronômetro',
          description: 'Pomodoro em andamento (sem som)',
          // eslint-disable-next-line import/namespace -- reexportado via `export *` (falso positivo do plugin)
          importance: Notifications.AndroidImportance.LOW,
        });
        this.timerChannelOk = true;
      } catch (error) {
        console.warn('[notificações] canal do cronômetro indisponível', String(error));
      }
    })();
    return this.channelReady;
  }

  /** Botões das notificações do cronômetro. As ações rodam sem abrir o app (Android). */
  private ensureCategories(): Promise<void> {
    this.categoriesReady ??= (async () => {
      for (const [id, actions] of Object.entries(CATEGORIES)) {
        try {
          await Notifications.setNotificationCategoryAsync(
            id,
            actions.map((a) => ({ identifier: a, buttonTitle: ACTION_TITLE[a], options: { opensAppToForeground: false } })),
          );
        } catch (error) {
          console.warn('[notificações] não foi possível registrar os botões', id, String(error));
        }
      }
    })();
    return this.categoriesReady;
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

  private timerContent(content: TimerNotificationContent): Notifications.NotificationContentInput {
    const category = categoryFor(content.actions);
    return {
      title: content.title,
      body: content.body,
      data: { kind: TIMER_KIND, alert: String(content.alert) },
      sticky: content.sticky,
      autoDismiss: !content.sticky,
      ...(category ? { categoryIdentifier: category } : {}),
    };
  }

  private channelFor(content: TimerNotificationContent): string | undefined {
    if (Platform.OS !== 'android') return undefined;
    if (!content.alert && this.timerChannelOk) return TIMER_CHANNEL_ID;
    return this.channelOk ? CHANNEL_ID : undefined;
  }

  async present(identifier: string, content: TimerNotificationContent): Promise<void> {
    await Promise.all([this.ensureChannel(), this.ensureCategories()]);
    const channelId = this.channelFor(content);
    // Mesmo identificador = o Android substitui a notificação existente (sem duplicar).
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: this.timerContent(content),
      trigger: channelId ? { channelId } : null,
    });
  }

  async scheduleAt(identifier: string, content: TimerNotificationContent, date: Date): Promise<void> {
    await Promise.all([this.ensureChannel(), this.ensureCategories()]);
    await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => undefined);
    const channelId = this.channelFor(content);
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: this.timerContent(content),
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, ...(channelId ? { channelId } : {}) },
    });
  }

  async dismiss(identifier: string): Promise<void> {
    await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => undefined);
    await Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
  }

  onTimerAction(listener: (action: TimerAction) => void): () => void {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (isTimerAction(response.actionIdentifier)) listener(response.actionIdentifier);
    });
    return () => sub.remove();
  }
}
