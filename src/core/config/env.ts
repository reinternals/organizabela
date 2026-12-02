import type { RawEnv } from './appConfig';

/**
 * Leitura das variáveis públicas do Expo.
 * IMPORTANTE: o Expo só substitui `process.env.EXPO_PUBLIC_*` acessado com notação de ponto.
 * Não use desestruturação nem colchetes aqui. Nada sensível deve ir em EXPO_PUBLIC_*.
 */
export function readExpoPublicEnv(): RawEnv {
  return {
    APP_MODE: process.env.EXPO_PUBLIC_APP_MODE,
    ENABLE_SUPABASE: process.env.EXPO_PUBLIC_ENABLE_SUPABASE,
    ENABLE_EXTERNAL_AI: process.env.EXPO_PUBLIC_ENABLE_EXTERNAL_AI,
    ENABLE_TELEGRAM: process.env.EXPO_PUBLIC_ENABLE_TELEGRAM,
    ENABLE_WHATSAPP: process.env.EXPO_PUBLIC_ENABLE_WHATSAPP,
    SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    AI_PROXY_URL: process.env.EXPO_PUBLIC_AI_PROXY_URL,
    TELEGRAM_PROXY_URL: process.env.EXPO_PUBLIC_TELEGRAM_PROXY_URL,
  };
}
