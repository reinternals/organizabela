import { z } from 'zod';

/**
 * Configuração centralizada e validada (spec §3.2 e §3.3).
 *
 * Regras:
 * - Sem nenhuma variável definida, o app roda em modo `local`, com todas as integrações desligadas.
 * - Uma configuração inválida NUNCA derruba o app: ela cai para o modo local e gera avisos.
 * - Uma integração só fica ativa se (a) o modo não é `local`, (b) a flag está ligada e
 *   (c) os parâmetros públicos necessários existem.
 * - Segredos (chave de IA, token do Telegram etc.) nunca ficam aqui: eles vivem no backend
 *   (Supabase Edge Functions). O app conhece apenas URLs de proxy e a chave pública (anon) do Supabase.
 */
export type AppMode = 'local' | 'hybrid' | 'production';

export type IntegrationId = 'supabase' | 'externalAI' | 'telegram' | 'whatsapp';

export interface IntegrationConfig {
  /** A integração foi pedida pela configuração (flag ligada). */
  requested: boolean;
  /** A integração pode ser usada (pedida + modo permite + parâmetros válidos). */
  enabled: boolean;
  /** Motivo, em pt-BR, quando não está habilitada. */
  reason?: string;
}

export interface AppConfig {
  mode: AppMode;
  supabase: IntegrationConfig & { url?: string; anonKey?: string };
  externalAI: IntegrationConfig & { proxyUrl?: string };
  telegram: IntegrationConfig & { proxyUrl?: string };
  whatsapp: IntegrationConfig;
  /** Avisos de configuração (exibidos em Configurações > Integrações). */
  warnings: string[];
}

export interface RawEnv {
  APP_MODE?: string;
  ENABLE_SUPABASE?: string;
  ENABLE_EXTERNAL_AI?: string;
  ENABLE_TELEGRAM?: string;
  ENABLE_WHATSAPP?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  AI_PROXY_URL?: string;
  TELEGRAM_PROXY_URL?: string;
}

const modeSchema = z.enum(['local', 'hybrid', 'production']);
const urlSchema = z.url({ protocol: /^https?$/ });

function flag(value: string | undefined): boolean {
  return value !== undefined && ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function validUrl(value: string | undefined): string | undefined {
  if (!value || !value.trim()) return undefined;
  return urlSchema.safeParse(value.trim()).success ? value.trim() : undefined;
}

export function loadConfig(env: RawEnv): AppConfig {
  const warnings: string[] = [];

  let mode: AppMode = 'local';
  if (env.APP_MODE && env.APP_MODE.trim()) {
    const parsed = modeSchema.safeParse(env.APP_MODE.trim().toLowerCase());
    if (parsed.success) mode = parsed.data;
    else warnings.push(`APP_MODE "${env.APP_MODE}" é inválido; usando o modo local.`);
  }

  const localReason = 'Desativada no modo local.';

  function resolve(
    name: string,
    requested: boolean,
    requirements: { label: string; value: string | undefined }[],
  ): IntegrationConfig {
    if (!requested) return { requested, enabled: false, reason: 'Integração não configurada.' };
    if (mode === 'local') {
      warnings.push(`${name} está ligada, mas o app está em modo local; a integração ficará desativada.`);
      return { requested, enabled: false, reason: localReason };
    }
    const missing = requirements.filter((r) => !r.value).map((r) => r.label);
    if (missing.length > 0) {
      warnings.push(`${name} está ligada, mas faltam parâmetros válidos: ${missing.join(', ')}.`);
      return { requested, enabled: false, reason: `Configuração incompleta (${missing.join(', ')}).` };
    }
    return { requested, enabled: true };
  }

  const supabaseUrl = validUrl(env.SUPABASE_URL);
  const supabaseAnonKey = env.SUPABASE_ANON_KEY?.trim() || undefined;
  const aiProxyUrl = validUrl(env.AI_PROXY_URL);
  const telegramProxyUrl = validUrl(env.TELEGRAM_PROXY_URL);

  const supabase = resolve('Supabase', flag(env.ENABLE_SUPABASE), [
    { label: 'SUPABASE_URL', value: supabaseUrl },
    { label: 'SUPABASE_ANON_KEY', value: supabaseAnonKey },
  ]);
  const externalAI = resolve('IA externa', flag(env.ENABLE_EXTERNAL_AI), [
    { label: 'AI_PROXY_URL', value: aiProxyUrl },
  ]);
  const telegram = resolve('Telegram', flag(env.ENABLE_TELEGRAM), [
    { label: 'TELEGRAM_PROXY_URL', value: telegramProxyUrl },
  ]);

  // WhatsApp: arquitetura preparada, sem implementação de conexão (spec §6.12).
  const whatsappRequested = flag(env.ENABLE_WHATSAPP);
  if (whatsappRequested) {
    warnings.push('WhatsApp ainda não está disponível; a flag ENABLE_WHATSAPP foi ignorada.');
  }
  const whatsapp: IntegrationConfig = {
    requested: whatsappRequested,
    enabled: false,
    reason: 'Integração com WhatsApp Business Cloud API ainda não implementada.',
  };

  return {
    mode,
    supabase: { ...supabase, url: supabaseUrl, anonKey: supabaseAnonKey },
    externalAI: { ...externalAI, proxyUrl: aiProxyUrl },
    telegram: { ...telegram, proxyUrl: telegramProxyUrl },
    whatsapp,
    warnings,
  };
}

export const MODE_LABEL: Record<AppMode, string> = {
  local: 'Local (sem integrações)',
  hybrid: 'Híbrido',
  production: 'Conectado',
};
