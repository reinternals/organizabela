import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, View } from 'react-native';

import { createServices, type Services } from '@/bootstrap/services';
import { selectProviders } from '@/bootstrap/providerFactory';
import { systemClock } from '@/core/clock';
import { loadConfig } from '@/core/config/appConfig';
import { readExpoPublicEnv } from '@/core/config/env';
import { consoleLogger } from '@/core/logger';
import { openExpoDatabase } from '@/infrastructure/database/expoSqliteDriver';
import { runMigrations } from '@/infrastructure/database/migrations';
import type { FileTransferProvider, NotificationProvider } from '@/domain/providers';
import { NoopNotificationProvider } from '@/infrastructure/notifications/noopNotificationProvider';

import { AppText } from './components/ui/AppText';
import { Button, Sparkle } from './components/ui/primitives';
import { LoadingState } from './components/ui/states';
import { useDataVersion } from './state/dataVersion';
import { colors, spacing } from './theme/tokens';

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

function createNotificationProvider(): NotificationProvider {
  if (Platform.OS === 'web') return new NoopNotificationProvider();
  try {
    // Carregado sob demanda: se o módulo nativo faltar, o app segue sem notificações.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ExpoNotificationProvider } = require('@/infrastructure/notifications/expoNotificationProvider');
    return new ExpoNotificationProvider();
  } catch (error) {
    consoleLogger.warn('Notificações locais indisponíveis', { error: String(error) });
    return new NoopNotificationProvider();
  }
}

async function bootstrap(): Promise<Services> {
  const config = loadConfig(readExpoPublicEnv());
  for (const warning of config.warnings) consoleLogger.warn(warning);
  const db = await openExpoDatabase();
  await runMigrations(db);
  const providers = selectProviders(config);
  return createServices({
    db,
    config,
    clock: systemClock,
    ids: () => Crypto.randomUUID(),
    logger: consoleLogger,
    notificationProvider: createNotificationProvider(),
    externalAI: providers.externalAI,
    messaging: providers.messaging,
    sync: providers.sync,
    files: createFileTransferProvider(),
  });
}

function createFileTransferProvider(): FileTransferProvider | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ExpoFileTransferProvider } = require('@/infrastructure/files/expoFileTransferProvider');
    return new ExpoFileTransferProvider();
  } catch (error) {
    consoleLogger.warn('Exportação de arquivos indisponível', { error: String(error) });
    return null;
  }
}

/**
 * Inicializa o app 100% local: abre o SQLite, aplica migrations e monta os serviços.
 * Nenhuma credencial ou rede é necessária (spec §3).
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'ready'; services: Services } | { status: 'error'; error: unknown }>({
    status: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  const bump = useDataVersion((s) => s.bump);
  const appState = useRef(AppState.currentState);

  useEffect(() => {
    let alive = true;
    bootstrap()
      .then((services) => {
        if (!alive) return;
        setState({ status: 'ready', services });
        services.notifications.syncReviews().catch(() => undefined);
      })
      .catch((error) => {
        consoleLogger.error('Falha ao iniciar o banco local', error);
        if (alive) setState({ status: 'error', error });
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  // Ao voltar para o primeiro plano, recalcula tudo a partir dos timestamps salvos.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (appState.current?.match(/inactive|background/) && next === 'active') bump();
      appState.current = next;
    });
    return () => sub.remove();
  }, [bump]);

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
