/**
 * Ações da notificação do Pomodoro com o app em segundo plano ou fechado (Android).
 *
 * O expo-notifications executa esta tarefa (via expo-task-manager) quando um botão da
 * notificação com `opensAppToForeground: false` é tocado e o app não está em primeiro plano.
 * A tarefa abre o MESMO banco local e chama o MESMO PomodoroService usado pela interface:
 * não há estado paralelo. Precisa ser definida no escopo do módulo, carregado pelo `index.ts`.
 *
 * Com o app aberto, as ações chegam pelo listener registrado no AppProvider.
 */
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import { getAppServices } from '@/bootstrap/appServices';
import { consoleLogger } from '@/core/logger';
import { isTimerAction } from '@/domain/providers';

export const POMODORO_ACTION_TASK = 'organizabela-pomodoro-action';

/** Extrai a ação tocada do payload da tarefa (resposta de notificação). */
export function actionFromPayload(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.actionIdentifier === 'string') return d.actionIdentifier;
  return null;
}

try {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(POMODORO_ACTION_TASK, async ({ data, error }) => {
    if (error) return;
    const action = actionFromPayload(data);
    if (!isTimerAction(action)) return;
    try {
      const services = await getAppServices();
      await services.pomodoro.handleNotificationAction(action);
    } catch (e) {
      consoleLogger.error('Falha ao executar ação do Pomodoro em segundo plano', e);
    }
  });
  Notifications.registerTaskAsync(POMODORO_ACTION_TASK).catch((e: unknown) =>
    consoleLogger.warn('Ações em segundo plano indisponíveis (ex.: Expo Go)', { error: String(e) }),
  );
} catch (e) {
  consoleLogger.warn('Tarefas em segundo plano indisponíveis', { error: String(e) });
}
