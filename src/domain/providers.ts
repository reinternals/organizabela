import type { DateKey } from '@/core/dates';

import type { Iso, Suggestion } from './types';

/*
 * Contratos de serviços externos (spec §3.4). Toda integração tem uma implementação local
 * ou "noop" que funciona sem credenciais e sem internet.
 */

export type ProviderStatus =
  | { state: 'available' }
  | { state: 'disabled'; reason: string }
  | { state: 'unavailable'; reason: string };

// ------------------------------------------------------------ Notificações locais

export type NotificationPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export type NotificationTrigger =
  | { type: 'date'; date: Date }
  | { type: 'daily'; hour: number; minute: number }
  | { type: 'weekly'; weekday: number; hour: number; minute: number };

export interface LocalNotificationRequest {
  title: string;
  body: string;
  trigger: NotificationTrigger;
  data?: Record<string, string>;
}

export interface NotificationProvider {
  readonly id: string;
  getPermission(): Promise<NotificationPermission>;
  requestPermission(): Promise<NotificationPermission>;
  /** Agenda e devolve o identificador externo. Lança erro se não for possível. */
  schedule(request: LocalNotificationRequest): Promise<string>;
  cancel(externalId: string): Promise<void>;
  cancelAll(): Promise<void>;
}

// ------------------------------------------------------------ IA

/** Contexto mínimo enviado à IA (spec §9: nunca a base inteira). */
export interface PlanningContext {
  today: DateKey;
  now: Iso;
  dayWindow: { wakeTime: string; dayEndTime: string };
  tasks: {
    id: string;
    title: string;
    priority: string;
    status: string;
    plannedDate: DateKey | null;
    start: Iso | null;
    end: Iso | null;
    estimatedMinutes: number | null;
    deadline: DateKey | null;
    isFixed: boolean;
  }[];
  busyBlocks: { date: DateKey; start: Iso; end: Iso; label: string; fixed: boolean }[];
  freeSlots: { date: DateKey; start: Iso; end: Iso }[];
}

/** Sugestão crua vinda de um provider; ainda precisa passar pelo validador determinístico. */
export type SuggestionDraft = Omit<
  Suggestion,
  'id' | 'userId' | 'status' | 'createdAt' | 'decidedAt' | 'appliedAt' | 'snoozedUntil'
>;

export interface AIProvider {
  readonly id: 'local' | 'external';
  status(): ProviderStatus;
  suggest(context: PlanningContext): Promise<SuggestionDraft[]>;
}

// ------------------------------------------------------------ Mensageria (Telegram/WhatsApp)

export interface MessagingProvider {
  readonly id: 'telegram' | 'whatsapp' | 'mock';
  status(): ProviderStatus;
  send(message: { text: string; kind: 'reminder' | 'daily_summary' | 'task_alert' }): Promise<void>;
}

// ------------------------------------------------------------ Backup e arquivos

export interface BackupPort {
  export(nowIso: string): Promise<unknown>;
  restore(raw: unknown): Promise<{ rows: number }>;
  deleteAll(): Promise<void>;
}

/** Compartilhar/escolher arquivos no aparelho (exportação e importação de backup). */
export interface FileTransferProvider {
  isAvailable(): Promise<boolean>;
  /** Grava o conteúdo em um arquivo temporário e abre o menu de compartilhamento. */
  shareText(fileName: string, content: string, mimeType: string): Promise<void>;
  /** Abre o seletor de arquivos; devolve o texto do arquivo ou null se cancelado. */
  pickText(mimeTypes: string[]): Promise<string | null>;
}

// ------------------------------------------------------------ Sincronização

export interface SyncResult {
  pushed: number;
  failed: number;
  state: 'synced' | 'pending' | 'disabled' | 'offline' | 'error';
  message: string;
}

export interface SyncProvider {
  readonly id: 'noop' | 'supabase';
  status(): ProviderStatus;
  sync(): Promise<SyncResult>;
}
