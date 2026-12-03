import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';

import { getAppServices } from '@/bootstrap/appServices';
import type { Services } from '@/bootstrap/services';
import { consoleLogger } from '@/core/logger';

import { AppText } from './components/ui/AppText';
import { Button, Sparkle } from './components/ui/primitives';
import { LoadingState } from './components/ui/states';
import { useDataVersion } from './state/dataVersion';
import { useColors, useThemeStore } from './theme/theme';
import { spacing } from './theme/tokens';

const ServicesContext = createContext<Services | null>(null);

/** Fornece serviços já construídos (usado em testes de interface). */
export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices fora do AppProvider');
  return services;
}

/** A virada do dia é verificada a cada minuto (o arquivamento depende do fim do dia da usuária). */
const MAINTENANCE_CHECK_MS = 60_000;

/**
 * Manutenção das regras de tarefas: arquiva o que venceu, gera as próximas ocorrências
 * e completa a janela de lembretes. Roda ao abrir, ao voltar ao app e periodicamente.
 */
export async function runAppMaintenance(services: Services): Promise<boolean> {
  try {
    const result = await services.tasks.runMaintenance();
    await services.notifications.topUp();
    return result.archived > 0 || result.created > 0;
  } catch (error) {
    consoleLogger.warn('Falha na manutenção diária', { error: String(error) });
    return false;
  }
}

/** Aplica as cores salvas nas preferências (tema ativo). */
export async function loadSavedTheme(services: Services) {
  try {
    const user = await services.profile.getProfile();
    useThemeStore.getState().apply(user?.preferences.appearance.colors ?? {});
  } catch (error) {
    consoleLogger.warn('Não foi possível carregar a aparência salva', { error: String(error) });
  }
}

/**
 * Inicializa o app 100% local: abre o SQLite, aplica migrations e monta os serviços.
 * Nenhuma credencial ou rede é necessária (spec §3).
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const colors = useColors();
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; services: Services } | { status: 'error'; error: unknown }>({
    status: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  const bump = useDataVersion((s) => s.bump);
  const appState = useRef(AppState.currentState);

  useEffect(() => {
    let alive = true;
    getAppServices()
      .then(async (services) => {
        await loadSavedTheme(services);
        if (!alive) return;
        setState({ status: 'ready', services });
        services.notifications.syncReviews().catch(() => undefined);
        if (await runAppMaintenance(services)) bump();
        // Pomodoro iniciado antes de o app ser fechado: a notificação volta a refletir o estado salvo.
        services.pomodoro.refreshNotification().catch(() => undefined);
      })
      .catch((error) => {
        consoleLogger.error('Falha ao iniciar o banco local', error);
        if (alive) setState({ status: 'error', error });
      });
    return () => {
      alive = false;
    };
  }, [attempt, bump]);

  const services = state.status === 'ready' ? state.services : null;

  // Ao voltar para o primeiro plano, recalcula tudo a partir dos timestamps salvos.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (appState.current?.match(/inactive|background/) && next === 'active') {
        bump();
        if (services) void runAppMaintenance(services).then((changed) => changed && bump());
      }
      appState.current = next;
    });
    return () => sub.remove();
  }, [bump, services]);

  // Virada do dia com o app aberto (ex.: 01:30 para quem encerra o dia de madrugada).
  useEffect(() => {
    if (!services) return;
    const id = setInterval(() => {
      void runAppMaintenance(services).then((changed) => changed && bump());
    }, MAINTENANCE_CHECK_MS);
    return () => clearInterval(id);
  }, [services, bump]);

  // Botões da notificação do Pomodoro tocados com o app aberto.
  useEffect(() => {
    if (!services?.notificationProvider.onTimerAction) return;
    return services.notificationProvider.onTimerAction((action) => {
      services.pomodoro
        .handleNotificationAction(action)
        .catch((error) => consoleLogger.warn('Falha ao executar ação do Pomodoro', { error: String(error) }))
        .finally(bump);
    });
  }, [services, bump]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((a) => a + 1);
  }, []);

  if (state.status === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}>
        <LoadingState label="Preparando seu cantinho…" />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', padding: spacing.xl, gap: spacing.md, alignItems: 'center' }}>
        <Sparkle kind="heart" size={28} />
        <AppText variant="title" center>
          Não consegui abrir seus dados
        </AppText>
        <AppText muted center>
          O banco local do aparelho não respondeu. Seus dados não foram apagados. Tente novamente.
        </AppText>
        <Button label="Tentar de novo" onPress={retry} />
      </View>
    );
  }
  return <ServicesContext.Provider value={state.services}>{children}</ServicesContext.Provider>;
}
