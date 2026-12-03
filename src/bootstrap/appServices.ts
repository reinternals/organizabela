import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { systemClock } from '@/core/clock';
import { loadConfig } from '@/core/config/appConfig';
import { readExpoPublicEnv } from '@/core/config/env';
import { consoleLogger } from '@/core/logger';
import type { FileTransferProvider, NotificationProvider } from '@/domain/providers';
import { openExpoDatabase } from '@/infrastructure/database/expoSqliteDriver';
import { runMigrations } from '@/infrastructure/database/migrations';
import { NoopNotificationProvider } from '@/infrastructure/notifications/noopNotificationProvider';

import { selectProviders } from './providerFactory';
import { createServices, type Services } from './services';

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

let instance: Promise<Services> | null = null;

/**
 * Serviços do app (uma única instância por processo JS): compartilhada pela interface e pelas
 * tarefas em segundo plano (ações da notificação do Pomodoro), para usarem o mesmo banco e a
 * mesma fila de transações. Se a inicialização falhar, a próxima chamada tenta de novo.
 */
export function getAppServices(): Promise<Services> {
  instance ??= bootstrap().catch((error) => {
    instance = null;
    throw error;
  });
  return instance;
}
